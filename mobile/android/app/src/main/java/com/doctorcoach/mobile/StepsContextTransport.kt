package com.doctorcoach.mobile

import android.os.Looper
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import java.io.IOException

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
        fun cookie(): String = StepsContextPolicy.soleCookie(CookieManager.getInstance().getCookie(endpoint))
        if (!live()) throw StepsContextPolicy.invalid()
        lifecycle.addObserver(observer)
        try {
            if (!live()) throw StepsContextPolicy.invalid()
            val captured = cookie()
            val ticket = StepsContextPolicy.Ticket(origin, captured, SystemClock.elapsedRealtime(), live())
            val body = fetch(captured, cancellation)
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
            cancellation.cancel()
            lifecycle.removeObserver(observer)
        }
    }

    private suspend fun fetch(cookie: String, cancellation: StepsContextCancellation): JSONObject =
        suspendCancellableCoroutine { continuation ->
            // Cancellation of the caller must reach the active socket, not
            // wait for a blocking execute() call to exhaust its timeout.
            continuation.invokeOnCancellation { cancellation.cancel() }
            val call = try {
                val request = Request.Builder().url(endpoint)
                    .header("Cookie", StepsContextPolicy.COOKIE + "=" + cookie)
                    .header("Accept", "application/json")
                    .header("Accept-Encoding", "identity")
                    .header("Cache-Control", "no-store")
                    .post("""{"platform":"health_connect"}""".toRequestBody("application/json".toMediaType()))
                    .build()
                client.newCall(request)
            } catch (_: Exception) {
                continuation.resumeWith(Result.failure(StepsContextPolicy.invalid()))
                return@suspendCancellableCoroutine
            }
            if (!cancellation.attach { call.cancel() } || cancellation.isCancelled()) {
                continuation.resumeWith(Result.failure(StepsContextPolicy.invalid()))
                return@suspendCancellableCoroutine
            }
            // A cancel racing with enqueue has already cancelled this Call;
            // neither that call nor its result can be used by a new scope.
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    continuation.resumeWith(Result.failure(StepsContextPolicy.invalid()))
                }
                override fun onResponse(call: Call, response: Response) {
                    val result = try {
                        response.use { Result.success(parse(it)) }
                    } catch (_: Exception) {
                        Result.failure(StepsContextPolicy.invalid())
                    }
                    continuation.resumeWith(result)
                }
            })
        }

    private fun parse(response: Response): JSONObject {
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
}
