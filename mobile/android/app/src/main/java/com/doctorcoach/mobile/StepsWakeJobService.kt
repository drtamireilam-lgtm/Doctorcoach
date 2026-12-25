package com.doctorcoach.mobile

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Looper
import android.os.Handler
import android.os.PersistableBundle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** One shot, best-effort Android OS scheduling. Only the separately gated native control invokes this.
 * Only the trusted native background-consent owner can retain/cancel its
 * ticket. No credentials, account IDs or counts in the OS job parameters.
 * A cold process or force-stopped application does not recover authority. */
internal object StepsJobScheduler {
    private const val JOB_ID=0x44435354
    internal const val NONCE="steps_wake_nonce"
    internal class Payload(
        val vault:StepsGrantVault, val owner:StepsGrantVault.ExecutionOwner,
        val identity:StepsExecutionIdentity, val consentCurrent:()->Boolean, val onOutcome:(StepsExecutionRunner.Outcome)->Unit
    ) {
        // Main-looper-owned. A late retirement notification cannot stop a
        // successor because the registry requires the exact ticket.
        var retirementWatch:StepsContextCancellation.Observation?=null
        fun detachRetirement() {
            retirementWatch?.let { owner.retirement.removeObserver(it) }
            retirementWatch=null
        }
    }
    internal val registry=StepsWakeRegistry<Payload>()

    // The caller chooses a bounded delay for a future OS wake, not a promise
    // of execution time. No implicit periodic registration or retry.
    fun schedule(context:Context, vault:StepsGrantVault, owner:StepsGrantVault.ExecutionOwner,
                 delayMs:Long, identity:StepsExecutionIdentity, consentCurrent:()->Boolean,
                 onOutcome:(StepsExecutionRunner.Outcome)->Unit):StepsWakeRegistry.Ticket<Payload>? {
        check(Looper.myLooper()==Looper.getMainLooper())
        if(!StepsActivationTransport.backgroundEnabled || delayMs !in 1_000L..300_000L ||
            !consentCurrent() || !identity.belongsTo(vault,owner) || !vault.executionOwnerCurrent(owner)) return null
        val ticket=registry.reserve(Payload(vault,owner,identity,consentCurrent,onOutcome)) ?: return null
        val app=context.applicationContext
        val payload=ticket.payload
        payload.retirementWatch=owner.retirement.observe {
            // Called under the vault lock: only enqueue an exact callback.
            Handler(Looper.getMainLooper()).post {
                if (cancelExact(app,ticket)) runCatching {payload.onOutcome(StepsExecutionRunner.Outcome.RELEASE_REQUIRED)}
            }
        }
        if(payload.retirementWatch==null || !consentCurrent() || !vault.executionOwnerCurrent(owner)) {
            cancelExact(app,ticket)
            return null
        }
        val scheduled=try {
            val extras=PersistableBundle().apply { putString(NONCE,ticket.nonce) }
            val job=JobInfo.Builder(JOB_ID,ComponentName(context,StepsWakeJobService::class.java))
                .setPersisted(false).setMinimumLatency(delayMs).setExtras(extras).build()
            context.getSystemService(JobScheduler::class.java)?.schedule(job)==JobScheduler.RESULT_SUCCESS
        } catch (_:Exception) { false }
        if(!scheduled) {
            cancelExact(app,ticket)
            return null // caller must reconcile/release unarmed authority
        }
        return ticket
    }

    fun cancel(context:Context,ticket:StepsWakeRegistry.Ticket<Payload>) {
        check(Looper.myLooper()==Looper.getMainLooper())
        cancelExact(context,ticket)
    }
    private fun cancelExact(context:Context,ticket:StepsWakeRegistry.Ticket<Payload>):Boolean {
        if(!registry.stop(ticket)) return false // stale caller cannot cancel newer OS job
        ticket.payload.detachRetirement()
        ticket.payload.vault.stopExecutionOwner(ticket.payload.owner)
        // Local authority is already gone even if OS cancellation fails.
        runCatching {context.getSystemService(JobScheduler::class.java)?.cancel(JOB_ID)}
        return true
    }
}

/** Only Android's scheduler may bind this service. A nonce without the
 * process-local reservation is inert, including after process death.
 * No task is launched from page code, an Intent extra or a durable journal. */
class StepsWakeJobService:JobService() {
    private val jobs=CoroutineScope(SupervisorJob()+Dispatchers.Main)
    private class Running(val nonce:String,val claim:StepsWakeRegistry.Claim<StepsJobScheduler.Payload>,val job:Job)
    private var running:Running?=null
    private val registry get()=StepsJobScheduler.registry

    override fun onStartJob(params:JobParameters):Boolean {
        if(!StepsActivationTransport.backgroundEnabled) return false
        val nonce=params.extras.getString(StepsJobScheduler.NONCE) ?: return false
        running?.let { exact ->
            if(exact.nonce==nonce) return true // no second launch
            if(registry.current(exact.claim)) return false
            // A stopped old coroutine may still be unwinding. It must not
            // block or clear the exact new claim.
            running=null
        }
        var task:Job?=null
        val claim=registry.claim(nonce) { task?.cancel() } ?: return false
        // Launch lazily; both synchronous OS cancellation and exact ownership
        // can be observed before the coroutine enters the read/send runner.
        val payload=claim.ticket.payload
        val work=jobs.launch(start=CoroutineStart.LAZY) {
            var outcome=StepsExecutionRunner.Outcome.RELEASE_REQUIRED
            try {
                fun live():Boolean=registry.current(claim) && payload.consentCurrent() &&
                    payload.vault.executionOwnerCurrent(payload.owner)
                if(live()) {
                    outcome=StepsExecutionRunner().run(payload.vault,payload.owner,
                        StepsReader(applicationContext),payload.identity,claim.root,::live)
                } else payload.vault.stopExecutionOwner(payload.owner)
            } catch (e:CancellationException) {
                payload.vault.stopExecutionOwner(payload.owner); throw e
            } catch (_:Exception) {
                payload.vault.stopExecutionOwner(payload.owner)
            } finally {
                // OS stop or explicit cancellation detached the exact claim;
                // do not call jobFinished for it or report a stale outcome.
                if(registry.finish(claim)) {
                    payload.detachRetirement()
                    running=null
                    jobFinished(params,false)
                    runCatching { payload.onOutcome(outcome) }
                } else if(running?.claim===claim) running=null
            }
        }
        task=work
        running=Running(nonce,claim,work)
        work.start()
        return true
    }

    override fun onStopJob(params:JobParameters):Boolean {
        val exact=running ?: return false
        if(params.extras.getString(StepsJobScheduler.NONCE)!=exact.nonce) return false
        running=null
        if(registry.stopClaim(exact.claim)) {
            val payload=exact.claim.ticket.payload
            payload.detachRetirement()
            payload.vault.stopExecutionOwner(payload.owner)
            runCatching {payload.onOutcome(StepsExecutionRunner.Outcome.RELEASE_REQUIRED)}
        }
        exact.job.cancel()
        // No scheduler-owned retry with expired/stopped local authority.
        return false
    }

    override fun onDestroy() {
        running?.let { exact ->
            running=null
            if(registry.stopClaim(exact.claim)) {
                val payload=exact.claim.ticket.payload
                payload.detachRetirement()
                payload.vault.stopExecutionOwner(payload.owner)
                runCatching {payload.onOutcome(StepsExecutionRunner.Outcome.RELEASE_REQUIRED)}
            }
        }
        jobs.cancel()
        super.onDestroy()
    }
}
