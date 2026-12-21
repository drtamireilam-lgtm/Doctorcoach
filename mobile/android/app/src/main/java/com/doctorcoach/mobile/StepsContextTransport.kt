package com.doctorcoach.mobile

import android.os.Looper
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Native-only foreground metadata transport. No web command, credential
 * issuance, automatic invocation, health reads, persistence or background work.
 * The caller must provide the exact native page/scope epoch predicate (not JS
 * supplied identity) and invalidate it on navigation/logout/switch/disconnect.
 */
internal class StepsContextTransport {
    private val origin = BuildConfig.APP_ORIGIN
    private val endpoint = origin + StepsContextPolicy.PATH

    // Dedicated client, not WebView or an app-wide HTTP stack. No ambient
    // cookies, credentials, cache, redirect or retry; standard TLS verification.
    private val client = OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .authenticator(Authenticator.NONE)
        .proxyAuthenticator(Authenticator.NONE)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .cache(null)
        .callTimeout(15, TimeUnit.SECONDS)
        .build()

    // Call on main thread only, from a future native user-controlled flow.
    // No cookie is returned or persisted; Android CookieManager does not
    // expose HttpOnly/host/path attributes. Require the server's __Host- name
    // and exact HTTPS endpoint; on devices validate actual WebView behavior.
    suspend fun resolve(web: WebView, lifecycle: Lifecycle, currentEpoch: () -> Boolean): StepsContextPolicy.Context {
        check(Looper.myLooper() == Looper.getMainLooper())
        StepsClaimCodec.requireOrigin(origin)
        val interrupted = AtomicBoolean(false)
        val inFlight = AtomicReference<Call?>(null)
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE || event == Lifecycle.Event.ON_STOP ||
                event == Lifecycle.Event.ON_DESTROY) {
                interrupted.set(true)
                inFlight.get()?.cancel()
            }
        }
        fun live() = !interrupted.get() && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
            currentEpoch() && StepsContextPolicy.trusted(origin, web.url)
        fun cookie(): String = StepsContextPolicy.soleCookie(CookieManager.getInstance().getCookie(endpoint))
        if (!live()) throw StepsContextPolicy.invalid()
        lifecycle.addObserver(observer)
        try {
            if (!live()) throw StepsContextPolicy.invalid()
            val captured = cookie()
            val ticket = StepsContextPolicy.Ticket(origin, captured, SystemClock.elapsedRealtime(), live())
            val body = withContext(Dispatchers.IO) { fetch(captured, interrupted, inFlight) }
            if (!live()) throw StepsContextPolicy.invalid()
            val latest = cookie()
            val keys = setOf("ownerId","platform","connectionId","generation","version","revision","consentRevision")
            if (body.keys().asSequence().toSet() != keys) throw StepsContextPolicy.invalid()
            fun str(key: String): String = body.get(key) as? String ?: throw StepsContextPolicy.invalid()
            fun integer(key: String): Long = when(val value=body.get(key)) {
                is Int -> value.toLong()
                is Long -> value
                else -> throw StepsContextPolicy.invalid()
            }
            return ticket.accept(latest, SystemClock.elapsedRealtime(), live(), str("ownerId"), str("platform"),
                str("connectionId"), str("generation"), integer("version"), integer("revision"), str("consentRevision"))
        } finally {
            interrupted.set(true)
            inFlight.getAndSet(null)?.cancel()
            lifecycle.removeObserver(observer)
        }
    }

    private fun fetch(cookie: String, interrupted: AtomicBoolean, inFlight: AtomicReference<Call?>): JSONObject {
        try {
            val request = Request.Builder().url(endpoint)
                .header("Cookie", StepsContextPolicy.COOKIE + "=" + cookie)
                .header("Accept", "application/json")
                .header("Accept-Encoding", "identity")
                .header("Cache-Control", "no-store")
                .post("""{"platform":"health_connect"}""".toRequestBody("application/json".toMediaType()))
                .build()
            val call = client.newCall(request)
            inFlight.set(call)
            if (interrupted.get()) call.cancel()
            call.execute().use { response ->
                if (response.code != 200 || response.request.url.toString() != endpoint ||
                    response.headers("Set-Cookie").isNotEmpty() ||
                    response.header("Content-Encoding")?.let { !it.equals("identity", true) } == true ||
                    response.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase() != "application/json")
                    throw StepsContextPolicy.invalid()
                val body = response.body ?: throw StepsContextPolicy.invalid()
                if (body.contentLength() > StepsContextPolicy.MAX_BYTES) throw StepsContextPolicy.invalid()
                val bytes = ByteArrayOutputStream()
                body.byteStream().use { stream ->
                    val chunk = ByteArray(512)
                    while (true) {
                        val n = stream.read(chunk)
                        if (n == -1) break
                        if (bytes.size()+n > StepsContextPolicy.MAX_BYTES) throw StepsContextPolicy.invalid()
                        bytes.write(chunk,0,n)
                    }
                }
                // Server JSON is UTF-8; reject malformed bytes instead of replacement.
                val text = Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString()
                return JSONObject(text)
            }
        } catch (_: Exception) {
            // Do not propagate a URL/HTTP/JSON exception containing credentials or response details.
            throw StepsContextPolicy.invalid()
        }
    }
}
