package com.doctorcoach.mobile

import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import java.util.concurrent.TimeUnit

/** Cooperative per-SDK-call timeout; never confuse an observed null with timeout.
 * External parent cancellation propagates and never becomes a provider status. */
internal object StepsBoundedRead {
    class TimedOut : Exception()
    private class Completed<T>(val value: T)
    suspend fun <T> call(milliseconds: Long = 10_000L, block: suspend () -> T): T {
        require(milliseconds > 0)
        val start = System.nanoTime()
        val result = withTimeoutOrNull(milliseconds) { Completed(block()) }
        currentCoroutineContext().ensureActive()
        // A non-cooperative synchronous provider call may return after the
        // timer deadline. Discard its result even if timeout dispatch was late.
        if (result == null || System.nanoTime() - start >= TimeUnit.MILLISECONDS.toNanos(milliseconds)) throw TimedOut()
        return result.value
    }
}
