package com.doctorcoach.mobile

import kotlinx.coroutines.CancellationException

/**
 * Native execution prerequisite, not a permission request or a grant.
 * A provider downgrade, absent additional permission, timeout or stale
 * identity must not be interpreted as an ordinary READ_STEPS denial.
 * Repeat at every read/acceptance boundary; OS state may change between checks.
 */
internal object StepsBackgroundReadGate {
    suspend fun allowed(
        current: suspend () -> Boolean,
        feature: () -> Boolean,
        permission: suspend () -> Boolean
    ): Boolean = try {
        current() &&
            StepsBoundedRead.call { feature() } &&
            current() &&
            StepsBoundedRead.call { permission() } &&
            current() &&
            StepsBoundedRead.call { feature() } &&
            current()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        false
    }
}
