package com.doctorcoach.mobile

import android.os.Looper
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

/**
 * Native-only foreground metadata transport. No web command, credential
 * issuance, automatic invocation, health reads, persistence or background work.
 * The caller must provide the exact native page/scope epoch predicate (not JS
 * supplied identity) and invalidate it on navigation/logout/switch/disconnect.
 */
internal class StepsContextTransport {
    private val origin = BuildConfig.APP_ORIGIN
    private val endpoint = origin + StepsContextPolicy.PATH

    private val http = StepsContextHTTP(origin)

    // Call on main thread only, from a future native user-controlled flow.
    // No cookie is returned or persisted; Android CookieManager does not
    // expose HttpOnly/host/path attributes. Require the server's __Host- name
    // and exact HTTPS endpoint; on devices validate actual WebView behavior.
    suspend fun resolve(web: WebView, lifecycle: Lifecycle, cancellation: StepsContextCancellation, currentEpoch: () -> Boolean): StepsContextPolicy.Context {
        check(Looper.myLooper() == Looper.getMainLooper())
        StepsClaimCodec.requireOrigin(origin)
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE || event == Lifecycle.Event.ON_STOP ||
                event == Lifecycle.Event.ON_DESTROY) {
                cancellation.cancel()
            }
        }
        fun live() = !cancellation.isCancelled() && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
            currentEpoch() && StepsContextPolicy.trusted(origin, web.url)
        fun cookie(): String = currentCookie()
        if (!live()) throw StepsContextPolicy.invalid()
        lifecycle.addObserver(observer)
        try {
            if (!live()) throw StepsContextPolicy.invalid()
            val captured = cookie()
            val ticket = StepsContextPolicy.Ticket(origin, captured, SystemClock.elapsedRealtime(), live())
            val body = parseContextBody(http.fetch(captured, cancellation))
            if (!live()) throw StepsContextPolicy.invalid()
            val latest = cookie()
            return acceptContext(body, ticket, latest, SystemClock.elapsedRealtime(), live())
        } finally {
            cancellation.cancel()
            lifecycle.removeObserver(observer)
        }
    }

    // Native-only. Exact page/lifecycle/scope checks remain the caller's
    // obligation immediately before and after this read.
    fun currentCookie(): String = StepsContextPolicy.soleCookie(CookieManager.getInstance().getCookie(endpoint))

}
