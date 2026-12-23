package com.doctorcoach.mobile

import kotlinx.coroutines.CancellationException

/** Permission-only, bounded SDK metadata checks. No samples or account grants.
 * A foreground read grant is required before offering additional background
 * access. Never infer availability from an old result or from denial. */
internal object StepsBackgroundPermissionProbe {
    enum class Status { UNAVAILABLE, PROVIDER_REQUIRED, UNSUPPORTED, STEPS_REQUIRED, BACKGROUND_REQUIRED, READY, STALE, ERROR }
    suspend fun check(current: () -> Boolean, availability: () -> String,
                      feature: () -> Boolean, permissions: suspend () -> Set<String>,
                      steps: Set<String>, background: String): Status {
        try {
            if (!current()) return Status.STALE
            when (StepsBoundedRead.call { availability() }) {
                "available" -> Unit
                "provider-required" -> return if (current()) Status.PROVIDER_REQUIRED else Status.STALE
                else -> return if (current()) Status.UNAVAILABLE else Status.STALE
            }
            if (!current()) return Status.STALE
            val supported = StepsBoundedRead.call { feature() }
            if (!current()) return Status.STALE
            if (!supported) return Status.UNSUPPORTED
            val granted = StepsBoundedRead.call { permissions() }
            if (!current()) return Status.STALE
            val stillAvailable = StepsBoundedRead.call { availability() } == "available"
            if (!current()) return Status.STALE
            if (!stillAvailable) return Status.UNAVAILABLE
            val stillSupported = StepsBoundedRead.call { feature() }
            if (!current()) return Status.STALE
            if (!stillSupported) return Status.UNSUPPORTED
            return when {
                !granted.containsAll(steps) -> Status.STEPS_REQUIRED
                background !in granted -> Status.BACKGROUND_REQUIRED
                else -> Status.READY
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            return if (current()) Status.ERROR else Status.STALE
        }
    }
}
