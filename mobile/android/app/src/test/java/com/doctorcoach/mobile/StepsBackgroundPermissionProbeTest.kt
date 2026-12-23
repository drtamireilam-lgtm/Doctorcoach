package com.doctorcoach.mobile

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import com.doctorcoach.mobile.StepsBackgroundPermissionProbe.Status

/** Synthetic OS metadata only; no Health Connect client or real grant. */
class StepsBackgroundPermissionProbeTest {
    @Test fun distinguishPermissionAndProviderState() = runBlocking {
        var current = true
        var available = "available"
        var feature = true
        var granted = emptySet<String>()
        var queries = 0
        suspend fun check() = StepsBackgroundPermissionProbe.check(
            { current }, { available }, { feature }, { queries++; granted }, setOf("steps"), "background")
        available = "provider-required"
        assertEquals(Status.PROVIDER_REQUIRED, check())
        available = "unavailable"
        assertEquals(Status.UNAVAILABLE, check())
        available = "available"; feature = false
        assertEquals(Status.UNSUPPORTED, check()); assertEquals(0, queries)
        feature = true
        assertEquals(Status.STEPS_REQUIRED, check())
        granted = setOf("background")
        assertEquals(Status.STEPS_REQUIRED, check())
        granted = setOf("steps")
        assertEquals(Status.BACKGROUND_REQUIRED, check())
        granted = setOf("steps", "background")
        assertEquals(Status.READY, check())
        // A later revocation is not masked by the previous positive probe.
        granted = setOf("steps")
        assertEquals(Status.BACKGROUND_REQUIRED, check())
        val prior = queries
        current = false
        assertEquals(Status.STALE, check()); assertEquals(prior, queries)
    }

    @Test fun discardStaleOrDowngradedPermissionAnswerAndErrors() = runBlocking {
        var current = true
        var feature = true
        var availability = "available"
        suspend fun check(granted: suspend () -> Set<String>) =
            StepsBackgroundPermissionProbe.check({ current }, { availability }, { feature },
                granted, setOf("steps"), "background")
        assertEquals(Status.STALE, check { current = false; setOf("steps", "background") })
        current = true
        assertEquals(Status.UNSUPPORTED, check { feature = false; setOf("steps", "background") })
        feature = true
        assertEquals(Status.UNAVAILABLE, check { availability = "unavailable"; setOf("steps", "background") })
        availability = "available"
        assertEquals(Status.ERROR, check { throw SecurityException("synthetic") })
    }

    @Test fun cancellationDuringProviderLookupPropagates() = runBlocking {
        val entered = CompletableDeferred<Unit>()
        val work = async {
            StepsBackgroundPermissionProbe.check({ true }, { "available" }, { true },
                { entered.complete(Unit); awaitCancellation() }, setOf("steps"), "background")
        }
        entered.await(); work.cancel()
        try { work.await(); fail("cancelled probe returned an answer") }
        catch (_: CancellationException) {}
        assertTrue(work.isCancelled)
    }
}
