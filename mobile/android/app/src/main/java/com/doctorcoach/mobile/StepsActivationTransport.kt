package com.doctorcoach.mobile

import android.content.Context
import android.os.Looper
import android.os.SystemClock
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

/**
 * Native foreground activation transaction, not a bridge or scheduler.
 * Independent operator enrollment is required on the server before issue.
 * The separately confirmed native UI owns the root cancellation
 * and invalidates on page/account/lifecycle changes and stop; real OS permission changes still need device validation.
 */
internal class StepsActivationTransport(private val context: Context) {
    companion object {
        val enabled: Boolean get() =
            BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED && BuildConfig.STEPS_ACTIVATION_ENABLED
        val backgroundEnabled: Boolean get() = enabled && BuildConfig.STEPS_BACKGROUND_ACTIVATION_ENABLED
    }

    data class BackgroundHandoff(val owner:StepsGrantVault.ExecutionOwner,val identity:StepsExecutionIdentity)

    suspend fun activate(web: WebView, lifecycle: Lifecycle, reader: StepsReader,
                         reviewed: StepsContextPolicy.Context, confirmed: Boolean,
                         root: StepsContextCancellation, currentEpoch: () -> Boolean) {
        transaction(web,lifecycle,reader,reviewed,confirmed,root,null,currentEpoch)
    }

    // Gated handoff for the distinct trusted native consent UI. A grant-test
    // confirmation cannot enter this path. The review is created BEFORE its
    // distinct dialog, with elapsedRealtime; the caller owns review + root,
    // must cancel both on refusal/account/consent loss, and must separately
    // establish real OS execution lifetime. No scheduler is started here.
    suspend fun activateBackground(web: WebView, lifecycle: Lifecycle, reader: StepsReader,
                                   reviewed: StepsContextPolicy.Context, review: StepsGrantVault.BackgroundReview,
                                   confirmed: Boolean, root: StepsContextCancellation,
                                   currentEpoch: () -> Boolean): BackgroundHandoff =
        transaction(web,lifecycle,reader,reviewed,confirmed,root,review,currentEpoch)
            ?: throw StepsContextPolicy.invalid()

    private suspend fun transaction(web: WebView, lifecycle: Lifecycle, reader: StepsReader,
                         reviewed: StepsContextPolicy.Context, confirmed: Boolean,
                         root: StepsContextCancellation, review: StepsGrantVault.BackgroundReview?,
                         currentEpoch: () -> Boolean): BackgroundHandoff? {
        check(Looper.myLooper() == Looper.getMainLooper())
        val origin=BuildConfig.APP_ORIGIN
        if (!enabled || !confirmed || origin != reviewed.origin ||
            (review != null && (!backgroundEnabled || review.isCancelled()))) throw StepsContextPolicy.invalid()
        val resolver=StepsContextTransport()
        val http=StepsContextHTTP(origin)
        val vault=StepsProtectedGrantStorage.shared(context)
        val sequence=StepsContextCancellation.Sequence(root)
        // A reused/retired root did not grant this transaction ownership.
        // Do not enter the finally block that would cancel the real claimant.
        if (!sequence.isActive()) throw StepsContextPolicy.invalid()
        val observer=LifecycleEventObserver { _,event ->
            if (event == Lifecycle.Event.ON_PAUSE || event == Lifecycle.Event.ON_STOP ||
                event == Lifecycle.Event.ON_DESTROY) root.cancel()
        }
        val coroutine=currentCoroutineContext()
        fun live() = sequence.isActive() && !root.isCancelled() && coroutine.isActive &&
            lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
            (review == null || !review.isCancelled()) &&
            currentEpoch() && StepsContextPolicy.trusted(origin,web.url)
        fun requireLive() { if (!live()) throw StepsContextPolicy.invalid() }
        suspend fun resolve(): StepsContextPolicy.Context {
            requireLive()
            val stage=sequence.next()
            try { return resolver.resolve(web,lifecycle,stage) { live() } }
            finally { sequence.finish(stage) }
        }
        suspend fun requireReadable() {
            requireLive()
            // No prompt, no other health permission, and no data substitute.
            if (!reader.available() || !reader.authorized()) throw StepsContextPolicy.invalid()
            if (review != null && !reader.backgroundActivationReadable { live() }) throw StepsContextPolicy.invalid()
            requireLive()
        }
        var accepted=false
        lifecycle.addObserver(observer)
        try {
            requireReadable()
            val first=resolve()
            if (!matches(reviewed,first,0)) throw StepsContextPolicy.invalid()
            requireLive()
            // Arm exact issue cancellation inside the worker, so even a
            // cancelled coroutine losing the worker result cannot orphan it.
            val issue=withContext(Dispatchers.IO) {
                if (root.isCancelled()) throw StepsContextPolicy.invalid()
                val created=if (review == null) vault.beginIssue(first,System.currentTimeMillis(),confirmed)
                else vault.beginBackgroundIssue(review,first,System.currentTimeMillis(),SystemClock.elapsedRealtime(),
                    !root.isCancelled() && coroutine.isActive,confirmed) { root.cancel() }
                if (!sequence.arm { vault.invalidateIssue(created) }) throw StepsContextPolicy.invalid()
                created
            }
            requireLive()
            val signed=withContext(Dispatchers.IO) {
                if (root.isCancelled()) throw StepsContextPolicy.invalid()
                val key=StepsEnrollmentKey(origin,first.ownerId)
                val proof=key.prepareIssue(vault,issue,first,true)
                if (root.isCancelled()) throw StepsContextPolicy.invalid()
                proof
            }
            requireReadable()
            val preflight=resolve()
            if (!matches(first,preflight,0)) throw StepsContextPolicy.invalid()
            // Read the native CookieManager again immediately before sending.
            // Android does not expose cookie attributes or a change observer.
            val cookie=resolver.currentCookie()
            requireLive()
            if (StepsClaimCodec.sha256(cookie)!=preflight.sessionHash) throw StepsContextPolicy.invalid()
            val stage=sequence.next()
            val receipt=try { http.issueGrant(cookie,preflight,vault,signed,stage) }
                        finally { sequence.finish(stage) }
            requireReadable()
            val finalContext=resolve()
            val latest=resolver.currentCookie()
            requireLive()
            if (!matches(first,finalContext,1) || StepsClaimCodec.sha256(latest)!=finalContext.sessionHash)
                throw StepsContextPolicy.invalid()
            withContext(Dispatchers.IO) {
                if (root.isCancelled()) throw StepsContextPolicy.invalid()
                vault.commitIssue(issue,finalContext,receipt,System.currentTimeMillis())
            }
            val committedCookie=resolver.currentCookie()
            requireLive()
            if (StepsClaimCodec.sha256(committedCookie)!=finalContext.sessionHash) throw StepsContextPolicy.invalid()
            val handoff=if (review == null) null else {
                requireReadable()
                val ownerContext=resolve()
                val ownerCookie=resolver.currentCookie()
                requireLive()
                if (!matches(finalContext,ownerContext,0) ||
                    StepsClaimCodec.sha256(ownerCookie)!=ownerContext.sessionHash) throw StepsContextPolicy.invalid()
                val claimed=withContext(Dispatchers.IO) {
                    if (root.isCancelled() || review.isCancelled()) throw StepsContextPolicy.invalid()
                    vault.claimExecutionOwner(issue,System.currentTimeMillis(),StepsContextHTTP.snapshotMono())
                        ?: throw StepsContextPolicy.invalid()
                }
                // Losing the coroutine result cannot orphan authority: the
                // exact issue invalidator has been armed since creation.
                val handoffCookie=resolver.currentCookie()
                requireLive()
                if (StepsClaimCodec.sha256(handoffCookie)!=ownerContext.sessionHash ||
                    !vault.executionOwnerCurrent(claimed)) throw StepsContextPolicy.invalid()
                val identity=StepsExecutionIdentity(vault,claimed)
                if(!identity.current()) throw StepsContextPolicy.invalid()
                requireLive()
                BackgroundHandoff(claimed,identity)
            }
            accepted=true
            return handoff
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            throw StepsContextPolicy.invalid()
        } finally {
            lifecycle.removeObserver(observer)
            if (!accepted) root.cancel()
        }
    }
    private fun matches(first:StepsContextPolicy.Context,fresh:StepsContextPolicy.Context,delta:Int) =
        first.origin==fresh.origin && first.ownerId==fresh.ownerId && first.sessionHash==fresh.sessionHash &&
        first.connectionId==fresh.connectionId && first.generation==fresh.generation &&
        fresh.version==first.version+delta && fresh.revision==first.revision
}
