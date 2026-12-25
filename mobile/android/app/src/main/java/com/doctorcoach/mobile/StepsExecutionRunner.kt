package com.doctorcoach.mobile

import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/** Native-only one-wake driver, not a registered OS job.
 * The trusted scheduler supplies a unique stop root and must cancel it AND
 * the actual coroutine on stop/expiration; consent must be thread-safe,
 * independent of the page, and current for this exact activation. */
internal class StepsExecutionRunner {
    enum class Outcome { ACKNOWLEDGED, RETRY_PENDING, DEFERRED, STATUS_REVOKED, RELEASE_REQUIRED }
    suspend fun run(vault: StepsGrantVault, owner: StepsGrantVault.ExecutionOwner, reader: StepsReader,
                    identity: StepsExecutionIdentity,
                    osStop: StepsContextCancellation, consentCurrent: () -> Boolean): Outcome {
        currentCoroutineContext().ensureActive()
        if (!StepsActivationTransport.backgroundEnabled || osStop.isCancelled() || !consentCurrent() || !identity.belongsTo(vault,owner)) return Outcome.DEFERRED
        val http=try { StepsContextHTTP(BuildConfig.APP_ORIGIN) } catch (_:Exception) { return Outcome.DEFERRED }
        fun wall()=System.currentTimeMillis()
        fun mono()=StepsContextHTTP.snapshotMono()
        // Acquire synchronously so a cancelled coroutine cannot lose ownership
        // of a task returned from an asynchronous worker.
        val task=try { vault.beginExecutionTask(owner,osStop,wall(),mono()) ?: return if (vault.executionOwnerCurrent(owner)) Outcome.DEFERRED else Outcome.RELEASE_REQUIRED }
                 catch (_:Exception) { return Outcome.RELEASE_REQUIRED }
        fun live() = !osStop.isCancelled() && vault.executionTaskCurrent(task) &&
            consentCurrent() && !osStop.isCancelled() && vault.executionTaskCurrent(task)
        val eligibility:StepsDispatchEligibility={ current,includesCounts ->
            live() && current() && identity.current() && live() && current() &&
                reader.backgroundDispatchEligible(vault,owner,task.lease,::live,current,includesCounts) &&
                live() && current() && identity.current() && live() && current()
        }
        try {
            currentCoroutineContext().ensureActive()
            if (!live() || !identity.current() || !live()) throw StepsContextPolicy.invalid()
            val work=vault.takeExecutionWork(task,ZoneId.systemDefault(),wall(),mono())
            val attempt=if (work.read != null) {
                when (val read=reader.readCaptured(vault,owner,task.lease,::live,identityCurrent={identity.current()},ticket=work.read)) {
                    StepsReader.CapturedResult.Abandoned -> throw StepsContextPolicy.invalid()
                    StepsReader.CapturedResult.Staged -> {
                        currentCoroutineContext().ensureActive()
                        if (!live()) throw StepsContextPolicy.invalid()
                        vault.takeExecutionSend(task,wall(),mono())
                    }
                    is StepsReader.CapturedResult.Status -> {
                        currentCoroutineContext().ensureActive()
                        if (!live()) throw StepsContextPolicy.invalid()
                        http.sendStatus(vault,owner.scope,owner.pipeline,read.attempt,task.lease,eligibility)
                        return Outcome.STATUS_REVOKED // exact ACK, not journal cleanup
                    }
                }
            } else work.attempt ?: kotlin.run {
                currentCoroutineContext().ensureActive()
                if (!live() || !vault.finishExecutionTask(task)) throw StepsContextPolicy.invalid()
                return Outcome.DEFERRED
            }
            currentCoroutineContext().ensureActive()
            if (!live()) throw StepsContextPolicy.invalid()
            val result=http.sendSnapshot(vault,owner.scope,owner.pipeline,attempt,task.lease,eligibility)
            currentCoroutineContext().ensureActive()
            if (!consentCurrent() || !identity.current() || !consentCurrent() || !vault.finishExecutionTask(task)) throw StepsContextPolicy.invalid()
            return if (result==StepsContextHTTP.SnapshotResult.ACKNOWLEDGED) Outcome.ACKNOWLEDGED else Outcome.RETRY_PENDING
        } catch (e:CancellationException) {
            vault.stopExecutionTask(task); throw e
        } catch (_:Exception) {
            vault.stopExecutionTask(task); return Outcome.RELEASE_REQUIRED
        } finally {
            osStop.cancel() // exact completed slot is inert
        }
    }
}
