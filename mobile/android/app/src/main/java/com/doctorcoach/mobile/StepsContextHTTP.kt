package com.doctorcoach.mobile

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import java.io.IOException
import org.json.JSONObject
import org.json.JSONTokener

// No cached Boolean or default permission. Only a native caller can provide
// a fresh probe; the exact-attempt current callback is safe around suspension.
internal typealias StepsDispatchEligibility = suspend (current: suspend () -> Boolean, includesCounts: Boolean) -> Boolean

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

    // Dormant, fixed-path snapshot transport. No caller JSON, cookie, origin
    // override or scheduler. A native execution/permission probe is mandatory
    // for each dispatch (including retries) and before accepting network
    // results. The independent one-shot execution lease can cancel the exact
    // socket on lifecycle stop; neither shell invokes this API today.
    enum class SnapshotResult { ACKNOWLEDGED, RETRY_PENDING }
    private suspend fun requireDispatchEligibility(
        vault: StepsGrantVault, scope: StepsGrantVault.Scope, pipeline: StepsSnapshotRetry,
        attempt: StepsSnapshotRetry.Attempt, execution: StepsContextCancellation.ExecutionLease,
        eligibility: StepsDispatchEligibility
    ) {
        suspend fun current(): Boolean {
            currentCoroutineContext().ensureActive()
            return !execution.isCancelled() && !attempt.cancellation.isCancelled() &&
                vault.checkSnapshotDispatch(scope, pipeline, attempt, System.currentTimeMillis(), snapshotMono())
        }
        // The probe may suspend. Never accept its result for a different
        // scope/attempt; never call a platform probe for an already stale one.
        if (!current() || !eligibility({ current() }, !attempt.isStatus) || !current())
            throw StepsContextPolicy.invalid()
    }
    private class SnapshotTransient : Exception("Transient steps transport")
    companion object {
        internal fun snapshotMono(): Long = System.nanoTime() / 1_000_000
    }
    suspend fun sendSnapshot(vault: StepsGrantVault, scope: StepsGrantVault.Scope,
                             pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt,
                             execution: StepsContextCancellation.ExecutionLease,
                             eligibility: StepsDispatchEligibility): SnapshotResult {
        var owned = false
        var bound = false
        return try { withContext(Dispatchers.IO) {
            try {
                currentCoroutineContext().ensureActive()
                if (attempt.isStatus) throw StepsContextPolicy.invalid()
                val dispatch = vault.authorizeSnapshotDispatch(scope, pipeline, attempt, origin,
                    System.currentTimeMillis(), snapshotMono())
                owned = true // Only the successful reservation owns cleanup/cancellation.
                // Verify exact grant/attempt before binding external lifecycle cancellation.
                if (!execution.bind(attempt.cancellation)) throw StepsContextPolicy.invalid()
                bound = true
                requireDispatchEligibility(vault, scope, pipeline, attempt, execution, eligibility)
                val bearer = dispatch.authorizationFor(origin, System.currentTimeMillis(), snapshotMono())
                val bytes = dispatch.body()
                if (execution.isCancelled() || !vault.checkSnapshotDispatch(scope, pipeline, attempt, System.currentTimeMillis(), snapshotMono()))
                    throw StepsContextPolicy.invalid()
                val ack = postBytes("/api/native-steps/snapshot", null, bearer, bytes, attempt.cancellation)
                requireDispatchEligibility(vault, scope, pipeline, attempt, execution, eligibility)
                vault.acknowledgeSnapshot(scope, pipeline, attempt, ack, System.currentTimeMillis(), snapshotMono())
                SnapshotResult.ACKNOWLEDGED
            } catch (_: SnapshotTransient) {
                // 503 without Retry-After and narrow connection failures only.
                // Rate limits, security failures and ambiguity on exhaustion
                // require release/reconciliation, not a new revision.
                try {
                    requireDispatchEligibility(vault, scope, pipeline, attempt, execution, eligibility)
                    vault.retrySnapshot(scope, pipeline, attempt, System.currentTimeMillis(), snapshotMono())
                    SnapshotResult.RETRY_PENDING
                } catch (cancelled: CancellationException) {
                    if (owned) vault.failSnapshotAttempt(scope, pipeline, attempt)
                    throw cancelled
                } catch (_: Exception) {
                    if (owned) vault.failSnapshotAttempt(scope, pipeline, attempt)
                    throw StepsContextPolicy.invalid()
                }
            } catch (cancelled: CancellationException) {
                if (owned) vault.failSnapshotAttempt(scope, pipeline, attempt)
                throw cancelled
            } catch (_: Exception) {
                if (owned) vault.failSnapshotAttempt(scope, pipeline, attempt)
                throw StepsContextPolicy.invalid()
            }
        } } catch (cancelled: CancellationException) {
            // A cancelled duplicate (or a caller that never acquired the
            // dispatch) must not retire the actual sender.
            if (owned) vault.failSnapshotAttempt(scope, pipeline, attempt)
            throw cancelled
        } finally { if (bound) execution.cancel() }
    }

    // Status is a terminal operation: no rebase, retry, cookie, or alternate
    // path. Exact ACK means server status+revocation, not journal cleanup.
    // Regardless of outcome the exact activation is locally release-only.
    suspend fun sendStatus(vault: StepsGrantVault, scope: StepsGrantVault.Scope,
                           pipeline: StepsSnapshotRetry, attempt: StepsSnapshotRetry.Attempt,
                           execution: StepsContextCancellation.ExecutionLease,
                           eligibility: StepsDispatchEligibility) {
        if (!pipeline.ownsStatus(attempt)) throw StepsContextPolicy.invalid()
        var owned = false
        var bound = false
        try {
            withContext(Dispatchers.IO) {
                currentCoroutineContext().ensureActive()
                val dispatch = vault.authorizeSnapshotDispatch(scope, pipeline, attempt, origin,
                    System.currentTimeMillis(), snapshotMono())
                owned = true // Only the successful reservation owns cleanup/cancellation.
                // Verify exact grant/attempt before binding external lifecycle cancellation.
                if (!execution.bind(attempt.cancellation)) throw StepsContextPolicy.invalid()
                bound = true
                requireDispatchEligibility(vault, scope, pipeline, attempt, execution, eligibility)
                val bearer = dispatch.authorizationFor(origin, System.currentTimeMillis(), snapshotMono())
                if (execution.isCancelled() || !vault.checkSnapshotDispatch(scope, pipeline, attempt, System.currentTimeMillis(), snapshotMono()))
                    throw StepsContextPolicy.invalid()
                val ack = postBytes("/api/native-steps/status", null, bearer, dispatch.body(), attempt.cancellation)
                requireDispatchEligibility(vault, scope, pipeline, attempt, execution, eligibility)
                vault.acknowledgeSnapshot(scope, pipeline, attempt, ack, System.currentTimeMillis(), snapshotMono())
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            throw StepsContextPolicy.invalid()
        } finally {
            if (bound) execution.cancel()
            if (owned) vault.failSnapshotAttempt(scope, pipeline, attempt)
        }
    }

    private fun transientNetwork(e: Exception): Boolean =
        e is java.net.SocketTimeoutException || e is java.net.ConnectException ||
        e is java.net.UnknownHostException || e is java.net.NoRouteToHostException ||
        e is java.net.SocketException || e is java.io.EOFException

    private suspend fun post(path: String, cookie: String?, bearer: String?, body: String,
                             cancellation: StepsContextCancellation): ByteArray =
        postBytes(path, cookie, bearer, body.toByteArray(Charsets.UTF_8), cancellation)

    private suspend fun postBytes(path: String, cookie: String?, bearer: String?, body: ByteArray,
                                  cancellation: StepsContextCancellation): ByteArray =
        suspendCancellableCoroutine { continuation ->
            // Cancellation of the caller must reach the active socket, not
            // wait for a blocking execute() call to exhaust its timeout.
            continuation.invokeOnCancellation { cancellation.cancel() }
            val snapshot = path == "/api/native-steps/snapshot"
            val status = path == "/api/native-steps/status"
            val endpoint = origin + path
            val call = try {
                if ((cookie == null) == (bearer == null) || body.size > (if (snapshot) 32768 else StepsContextPolicy.MAX_BYTES) ||
                    ((snapshot || status) && (cookie != null || bearer == null)))
                    throw StepsContextPolicy.invalid()
                val request = Request.Builder().url(endpoint)
                    .apply {
                        if (cookie != null) header("Cookie", StepsContextPolicy.COOKIE + "=" + cookie)
                        if (bearer != null) header("Authorization", bearer)
                    }
                    .header("Accept", "application/json")
                    .header("Accept-Encoding", "identity")
                    .header("Cache-Control", "no-store")
                    .post(if (snapshot || status) object : RequestBody() {
                        override fun contentType() = "application/json".toMediaType()
                        override fun contentLength() = body.size.toLong()
                        // Disallow OkHttp follow-up/replay on its own, including
                        // 503 Retry-After: 0. The vault owns all retries.
                        override fun isOneShot() = true
                        override fun writeTo(sink: BufferedSink) {
                            if (cancellation.isCancelled()) throw IOException("Cancelled")
                            sink.write(body)
                        }
                    } else body.toRequestBody("application/json".toMediaType()))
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
                    continuation.resumeWith(Result.failure(
                        if (snapshot && !cancellation.isCancelled() && transientNetwork(e)) SnapshotTransient()
                        else StepsContextPolicy.invalid()))
                }
                override fun onResponse(call: Call, response: Response) {
                    val result = try {
                        response.use {
                            val bytes = parse(it, endpoint, snapshot)
                            if (cancellation.isCancelled()) throw StepsContextPolicy.invalid()
                            Result.success(bytes)
                        }
                    } catch (e: Exception) {
                        Result.failure(if (snapshot && !cancellation.isCancelled() &&
                            (e is SnapshotTransient || transientNetwork(e))) SnapshotTransient()
                            else StepsContextPolicy.invalid())
                    }
                    continuation.resumeWith(result)
                }
            })
        }

    private fun parse(response: Response, endpoint: String, snapshot: Boolean): ByteArray {
        if (response.request.url.toString() != endpoint ||
            response.headers("Set-Cookie").isNotEmpty() ||
            response.header("Content-Encoding")?.let { !it.equals("identity", true) } == true ||
            response.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase() != "application/json")
            throw StepsContextPolicy.invalid()
        val transient = snapshot && response.code == 503 && response.header("Retry-After") == null
        if (response.code != 200 && !transient) throw StepsContextPolicy.invalid()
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
        if (transient) throw SnapshotTransient()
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
