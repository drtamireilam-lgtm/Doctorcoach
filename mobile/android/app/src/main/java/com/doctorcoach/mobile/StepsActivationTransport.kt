package com.doctorcoach.mobile

import android.content.Context
import android.os.Looper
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
    }

    suspend fun activate(web: WebView, lifecycle: Lifecycle, reader: StepsReader,
                         reviewed: StepsContextPolicy.Context, confirmed: Boolean,
                         root: StepsContextCancellation, currentEpoch: () -> Boolean) {
        check(Looper.myLooper() == Looper.getMainLooper())
        val origin=BuildConfig.APP_ORIGIN
        if (!enabled || !confirmed || origin != reviewed.origin) throw StepsContextPolicy.invalid()
        val resolver=StepsContextTransport()
        val http=StepsContextHTTP(origin)
        val vault=StepsProtectedGrantStorage.shared(context)
        val sequence=StepsContextCancellation.Sequence(root)
        val observer=LifecycleEventObserver { _,event ->
            if (event == Lifecycle.Event.ON_PAUSE || event == Lifecycle.Event.ON_STOP ||
                event == Lifecycle.Event.ON_DESTROY) root.cancel()
        }
        val coroutine=currentCoroutineContext()
        fun live() = sequence.isActive() && !root.isCancelled() && coroutine.isActive &&
            lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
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
                val created=vault.beginIssue(first,System.currentTimeMillis(),confirmed)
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
            accepted=true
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
