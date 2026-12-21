package com.doctorcoach.mobile

import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.Assume.assumeNotNull
import java.io.File

/** Exact OkHttp transport and ticket validation on host JVM; no OS/device claims. */
class StepsContextHTTPTest {
    private class Memory(private var bytes: ByteArray?) : StepsGrantVault.Storage {
        override fun read(): ByteArray? = bytes?.clone()
        override fun write(value: ByteArray) { bytes = value.clone() }
        override fun clear() { bytes = null }
    }
    private val cookie = "11111111-1111-4111-8111-111111111111".repeat(2)
    private val other = "22222222-2222-4222-8222-222222222222".repeat(2)

    private suspend fun denied(name: String, operation: suspend () -> Unit) {
        try { operation() }
        catch (e: IllegalStateException) {
            assertEquals(name, "Invalid native steps context", e.message)
            return
        }
        fail("$name unexpectedly accepted")
    }

    @Test fun realTLS() = runBlocking {
        assumeNotNull(System.getenv("DC_STEPS_TLS_ORIGINS"))
        val origins = File(requireNotNull(System.getenv("DC_STEPS_TLS_ORIGINS")))
            .readLines().associate { it.substringBefore('=') to it.substringAfter('=') }
        val marker = File(requireNotNull(System.getenv("DC_STEPS_TLS_CANCEL_MARKER")))
        fun http(name: String) = StepsContextHTTP(origins.getValue(name))
        val clockStart = System.nanoTime()
        fun monotonic() = (System.nanoTime() - clockStart) / 1_000_000
        suspend fun receipt(name: String, network: StepsContextHTTP, latest: String = cookie) {
            val ticket = StepsContextPolicy.Ticket(origins.getValue(name), cookie, monotonic(), true)
            val body = parseContextBody(network.fetch(cookie, StepsContextCancellation()))
            val result = acceptContext(body, ticket, latest, monotonic(), true)
            assertEquals(name, "synthetic-owner", result.ownerId)
            assertEquals(name, 1, result.version)
            assertEquals(name, 0, result.revision)
        }
        for (name in listOf("ok", "max_exact")) receipt(name, http(name))
        for (name in listOf("redirect_same", "redirect_cross", "unauthorized", "conflict", "wrong_type",
                "encoding", "oversize_length", "oversize_chunked", "hostname_mismatch")) {
            val network = http(name)
            denied(name) { network.fetch(cookie, StepsContextCancellation()) }
        }
        val reused = http("set_cookie")
        denied("set_cookie") { reused.fetch(cookie, StepsContextCancellation()) }
        receipt("set_cookie", reused)
        for (name in listOf("malformed", "bad_utf8", "trailing", "nul_trailing", "wrong_platform", "stale_cookie")) {
            denied(name) { receipt(name, http(name), if (name == "stale_cookie") other else cookie) }
        }
        val early = StepsContextCancellation().apply { cancel() }
        denied("cancel_early") { http("cancel_early").fetch(cookie, early) }

        val active = StepsContextCancellation()
        // Capture expected failure inside the child so it cannot cancel runBlocking.
        val task = async { denied("cancel_active") { http("cancel_active").fetch(cookie, active) } }
        try {
            val waitUntil = monotonic() + 8_000
            while (!marker.exists()) {
                assertTrue("cancel_active: server never received request", monotonic() < waitUntil)
                delay(50)
            }
            val cancelledAt = monotonic()
            active.cancel()
            task.await()
            assertTrue("cancel_active: did not interrupt pending TLS response", monotonic() - cancelledAt < 8_000)
        } finally {
            active.cancel()
            task.cancel()
        }
        // Synthetic request signature/digest; fixture validates only transport.
        fun grantContext(name: String): StepsContextPolicy.Context {
            val started = monotonic()
            val ticket = StepsContextPolicy.Ticket(origins.getValue(name), cookie, started, true)
            val uuid = "11111111-1111-4111-8111-111111111111"
            return ticket.accept(cookie, started, true, "synthetic-owner", "health_connect", uuid, uuid, 1, 0, "steps-background-v1")
        }
        suspend fun issue(name: String, contextName: String = name, latest: String = cookie, expired: Boolean = false): StepsGrantControl.Receipt {
            val now = System.currentTimeMillis()
            return http(name).issueGrant(latest, grantContext(contextName), "a".repeat(64),
                if (expired) now-1 else now+30000, "b".repeat(128), StepsContextCancellation())
        }
        val grant = issue("grant_ok")
        assertEquals(2, grant.version)
        assertTrue(grant.expiresAt > System.currentTimeMillis())
        assertTrue(grant.matches(StepsClaimCodec.sha256(origins.getValue("grant_ok")), "a".repeat(64)))
        assertTrue(!grant.matches(StepsClaimCodec.sha256(origins.getValue("ok")), "a".repeat(64)))
        for (name in listOf("grant_bad_receipt", "grant_redirect", "grant_set_cookie", "grant_conflict"))
            denied(name) { issue(name) }
        denied("grant_cookie_mismatch") { issue("grant_cookie_mismatch", latest = other) }
        denied("grant_wrong_origin") { issue("grant_wrong_origin", contextName = "ok") }
        denied("grant_expired") { issue("grant_expired", expired = true) }
        val token = "dcsteps_" + "c".repeat(64)
        fun releaseVault(name: String, secret: String = token): StepsGrantVault {
            val record = listOf("steps-release-journal-v2", StepsClaimCodec.sha256(origins.getValue(name)), "d".repeat(64), secret).joinToString("\n")
            return StepsGrantVault(Memory(record.toByteArray(Charsets.UTF_8)))
        }
        fun releaseTicket(name: String): StepsGrantVault.Release = releaseVault(name).prepareRelease(origins.getValue(name))
        val releasing = releaseVault("release_ok")
        val release = releasing.prepareRelease(origins.getValue("release_ok"))
        val acknowledgement = http("release_ok").releaseGrant(release, StepsContextCancellation())
        assertTrue(acknowledgement.matches(StepsClaimCodec.sha256(origins.getValue("release_ok")), StepsClaimCodec.sha256(token)))
        releasing.confirmRelease(release, acknowledgement)
        assertTrue(releasing.prepareRelease(origins.getValue("release_ok")) == null)
        for (name in listOf("release_bad_receipt", "release_redirect", "release_set_cookie", "release_unauthorized")) {
            val recovering = releaseVault(name)
            val ticket = recovering.prepareRelease(origins.getValue(name))
            denied(name) { http(name).releaseGrant(ticket, StepsContextCancellation()) }
            assertTrue(recovering.prepareRelease(origins.getValue(name)) === ticket)
        }
        try {
            releaseVault("release_invalid_token", "invalid").prepareRelease(origins.getValue("release_invalid_token"))
            fail("invalid release journal accepted")
        } catch (_: IllegalStateException) {}
        denied("release_wrong_origin") { http("release_wrong_origin").releaseGrant(releaseTicket("release_ok"), StepsContextCancellation()) }
        val retryVault = releaseVault("release_retry")
        val retryTicket = retryVault.prepareRelease(origins.getValue("release_retry"))
        val retryHTTP = http("release_retry")
        denied("release_retry") { retryHTTP.releaseGrant(retryTicket, StepsContextCancellation()) }
        assertTrue(retryVault.prepareRelease(origins.getValue("release_retry")) === retryTicket)
        retryVault.confirmRelease(retryTicket, retryHTTP.releaseGrant(retryTicket, StepsContextCancellation()))
        assertTrue(retryVault.prepareRelease(origins.getValue("release_retry")) == null)
        val sequence = http("control_sequence")
        denied("control_sequence") {
            sequence.issueGrant(cookie, grantContext("control_sequence"), "a".repeat(64),
                System.currentTimeMillis()+30000, "b".repeat(128), StepsContextCancellation())
        }
        sequence.releaseGrant(releaseTicket("control_sequence"), StepsContextCancellation())
        println("JVM actual OkHttp synthetic TLS grant/release cases passed")
        println("JVM actual OkHttp synthetic TLS context cases passed")
    }
}
