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
}
