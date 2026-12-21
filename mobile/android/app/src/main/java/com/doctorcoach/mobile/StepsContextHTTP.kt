package com.doctorcoach.mobile

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import java.io.IOException
import org.json.JSONObject
import org.json.JSONTokener

/** Real foreground HTTP implementation shared with the isolated TLS tests.
 * No test-only trust override, credential persistence or web bridge. */
internal class StepsContextHTTP(private val origin: String) {
    init { StepsClaimCodec.requireOrigin(origin) }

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

    suspend fun fetch(cookie: String, cancellation: StepsContextCancellation): ByteArray =
        post(StepsContextPolicy.PATH, cookie, null, """{"platform":"health_connect"}""", cancellation)

    // Dormant native-only control transport. Still requires separate explicit
    // confirmation and fresh native session/source checks before and after use.
    suspend fun issueGrant(cookie: String, context: StepsContextPolicy.Context, vault: StepsGrantVault,
                           signed: StepsGrantVault.SignedClaim, cancellation: StepsContextCancellation): StepsGrantControl.Receipt {
        try {
            if (cancellation.isCancelled()) throw StepsContextPolicy.invalid()
            val dispatch = vault.authorizeDispatch(signed, origin, cookie, context, System.currentTimeMillis())
            val data = post("/api/native-steps/grant", cookie, null, dispatch.body, cancellation)
            if (cancellation.isCancelled()) throw StepsContextPolicy.invalid()
            return StepsGrantControl.issuedReceipt(data, dispatch.version, System.currentTimeMillis(), origin, dispatch.tokenHash)
        } catch (failure: Exception) {
            vault.invalidateClaim(signed)
            throw failure
        }
    }

    // No cookie, only the exact scoped capability. An error is not proof of revocation.
    suspend fun releaseGrant(release: StepsGrantVault.Release, cancellation: StepsContextCancellation): StepsGrantControl.ReleaseReceipt {
        val token = release.tokenFor(origin)
        val bearer = StepsGrantControl.releaseAuthorization(token)
        val data = post("/api/native-steps/release", null, bearer, "{}", cancellation)
        return StepsGrantControl.releasedReceipt(data, origin, token)
    }

    enum class RecoveryResult { NO_LOCAL_JOURNAL, CONFIRMED }
    // Only an explicitly requested native recovery. No current identity or
    // cookie, health read, grant issuance or automatic retry. Disk/keystore
    // work is off the UI thread; the exclusive lease survives until finally.
    suspend fun recoverGrant(vault: StepsGrantVault, confirmed: Boolean,
                             cancellation: StepsContextCancellation): RecoveryResult = withContext(Dispatchers.IO) {
        try {
            if (cancellation.isCancelled()) throw StepsContextPolicy.invalid()
            val attempt = vault.beginRecovery(origin, confirmed) ?: return@withContext RecoveryResult.NO_LOCAL_JOURNAL
            try {
                val receipt = releaseGrant(attempt.release, cancellation)
                if (cancellation.isCancelled()) throw StepsContextPolicy.invalid()
                vault.finishRecovery(attempt, receipt)
                RecoveryResult.CONFIRMED
            } finally {
                vault.abandonRecovery(attempt)
            }
        } catch (cancelled: CancellationException) {
            // Preserve structured coroutine cancellation.
            throw cancelled
        } catch (_: Exception) {
            // Do not expose vault/storage-specific errors through transport.
            throw StepsContextPolicy.invalid()
        }
    }

    private suspend fun post(path: String, cookie: String?, bearer: String?, body: String,
                             cancellation: StepsContextCancellation): ByteArray =
        suspendCancellableCoroutine { continuation ->
            // Cancellation of the caller must reach the active socket, not
            // wait for a blocking execute() call to exhaust its timeout.
            continuation.invokeOnCancellation { cancellation.cancel() }
            val endpoint = origin + path
            val call = try {
                if ((cookie == null) == (bearer == null) || body.toByteArray(Charsets.UTF_8).size > StepsContextPolicy.MAX_BYTES)
                    throw StepsContextPolicy.invalid()
                val request = Request.Builder().url(endpoint)
                    .apply {
                        if (cookie != null) header("Cookie", StepsContextPolicy.COOKIE + "=" + cookie)
                        if (bearer != null) header("Authorization", bearer)
                    }
                    .header("Accept", "application/json")
                    .header("Accept-Encoding", "identity")
                    .header("Cache-Control", "no-store")
                    .post(body.toRequestBody("application/json".toMediaType()))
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
                        response.use {
                            val bytes = parse(it, endpoint)
                            if (cancellation.isCancelled()) throw StepsContextPolicy.invalid()
                            Result.success(bytes)
                        }
                    } catch (_: Exception) {
                        Result.failure(StepsContextPolicy.invalid())
                    }
                    continuation.resumeWith(result)
                }
            })
        }

    private fun parse(response: Response, endpoint: String): ByteArray {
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
        return bytes.toByteArray()
    }
}

// Shared by the wrapper and its JVM integration test; raw bytes are bounded
// by the transport. Never accept malformed UTF-8 or a trailing second value.
internal fun parseContextBody(bytes: ByteArray): JSONObject {
    try {
        if (bytes.isEmpty() || bytes.size > StepsContextPolicy.MAX_BYTES) throw StepsContextPolicy.invalid()
        val text = Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString()
        if ('\u0000' in text) throw StepsContextPolicy.invalid()
        val tokener = JSONTokener(text)
        val body = tokener.nextValue() as? JSONObject ?: throw StepsContextPolicy.invalid()
        if (tokener.nextClean() != '\u0000') throw StepsContextPolicy.invalid()
        return body
    } catch (_: Exception) {
        throw StepsContextPolicy.invalid()
    }
}

internal fun acceptContext(body: JSONObject, ticket: StepsContextPolicy.Ticket, latest: String,
                           monotonicMs: Long, live: Boolean): StepsContextPolicy.Context {
    val keys = setOf("ownerId","platform","connectionId","generation","version","revision","consentRevision")
    if (body.keys().asSequence().toSet() != keys) throw StepsContextPolicy.invalid()
    fun str(key: String): String = body.get(key) as? String ?: throw StepsContextPolicy.invalid()
    fun integer(key: String): Long = when(val value=body.get(key)) {
        is Int -> value.toLong()
        is Long -> value
        else -> throw StepsContextPolicy.invalid()
    }
    return ticket.accept(latest, monotonicMs, live, str("ownerId"), str("platform"),
        str("connectionId"), str("generation"), integer("version"), integer("revision"), str("consentRevision"))
}
