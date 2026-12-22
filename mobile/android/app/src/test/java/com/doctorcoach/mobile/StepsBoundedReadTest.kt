package com.doctorcoach.mobile

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

/** Pure synthetic host JVM coroutine behavior; no Health Connect device claim. */
class StepsBoundedReadTest {
    @Test fun boundedProviderCalls() = runBlocking {
        assertNull(StepsBoundedRead.call<Long?> { null })
        assertEquals(0L, StepsBoundedRead.call { 0L })
        try {
            StepsBoundedRead.call<Unit> { throw SecurityException("synthetic") }
            fail("provider error swallowed")
        } catch (_: SecurityException) {}
        var retired = false
        try {
            StepsBoundedRead.call<Unit>(30) {
                try { awaitCancellation() } finally { retired = true }
            }
            fail("stalled operation completed")
        } catch (_: StepsBoundedRead.TimedOut) {}
        assertTrue(retired)
        try {
            StepsBoundedRead.call(5) { Thread.sleep(40); 123L }
            fail("noncooperative late result accepted")
        } catch (_: StepsBoundedRead.TimedOut) {}
        val started = CompletableDeferred<Unit>()
        val task = async {
            StepsBoundedRead.call(5_000) {
                started.complete(Unit)
                delay(4_000)
                123L
            }
        }
        started.await()
        task.cancel()
        try { task.await(); fail("cancelled operation completed") }
        catch (_: CancellationException) {}
        assertTrue(task.isCancelled)
    }

    @Test fun backgroundEligibilityDoesNotInheritForegroundPermission() = runBlocking {
        var live = true
        var feature = false
        var backgroundGranted = true
        var featureCalls = 0
        var permissionCalls = 0
        suspend fun check() = StepsBackgroundReadGate.allowed(
            current = { live },
            feature = { featureCalls++; feature },
            permission = { permissionCalls++; backgroundGranted })
        // Unsupported provider/version: do not touch its permission API.
        assertFalse(check())
        assertEquals(1, featureCalls)
        assertEquals(0, permissionCalls)
        feature = true; backgroundGranted = false
        assertFalse(check())
        assertEquals(1, permissionCalls)
        backgroundGranted = true
        assertTrue(check())
        // Fresh eligibility is required, never cached across windows.
        backgroundGranted = false
        assertFalse(check())
        featureCalls = 0; permissionCalls = 0; live = false
        assertFalse(check())
        assertEquals(0, featureCalls)
        assertEquals(0, permissionCalls)
        live = true; backgroundGranted = true
        assertFalse(StepsBackgroundReadGate.allowed(
            current = { live },
            feature = { true },
            permission = { live = false; true }))
        // Feature downgrade during a permission lookup must discard even a
        // positive permission answer. No cached success survives the probe.
        live = true; feature = true
        assertFalse(StepsBackgroundReadGate.allowed(
            current = { live },
            feature = { feature },
            permission = { feature = false; true }))
        assertFalse(StepsBackgroundReadGate.allowed(
            current = { true }, feature = { throw SecurityException("synthetic provider") },
            permission = { error("must not query permission") }))
        assertFalse(StepsBackgroundReadGate.allowed(
            current = { true }, feature = { true },
            permission = { throw SecurityException("synthetic permission") }))
    }

    @Test fun backgroundEligibilityPropagatesCancellation() = runBlocking {
        val entered = CompletableDeferred<Unit>()
        val work = async {
            StepsBackgroundReadGate.allowed(
                current = { true }, feature = { true },
                permission = { entered.complete(Unit); awaitCancellation() })
        }
        entered.await()
        work.cancel()
        try { work.await(); fail("cancelled eligibility accepted") }
        catch (_: CancellationException) {}
        assertTrue(work.isCancelled)
    }
}
