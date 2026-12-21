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
        println("JVM actual OkHttp synthetic TLS context cases passed")
    }
}
