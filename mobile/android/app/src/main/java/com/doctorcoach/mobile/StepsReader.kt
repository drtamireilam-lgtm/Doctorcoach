package com.doctorcoach.mobile

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.ZoneId
import java.time.Instant
import java.time.format.DateTimeFormatterBuilder
import org.json.JSONObject
import org.json.JSONArray
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

class StepsReader(private val context: Context) {
    val permissions = setOf(HealthPermission.getReadPermission(StepsRecord::class))
    fun availability(): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "provider-required"
        else -> "unavailable"
    }
    fun available() = availability() == "available"
    private val client by lazy { HealthConnectClient.getOrCreate(context) }
    suspend fun authorized() = StepsBoundedRead.call {
        client.permissionController.getGrantedPermissions().containsAll(permissions)
    }
    internal class PermissionLost : Exception()
    private suspend fun requirePermission() {
        currentCoroutineContext().ensureActive()
        if (!authorized()) throw PermissionLost()
    }
    suspend fun readDays(): JSONArray = StepsBoundedRead.call(45_000L) {
        requirePermission()
        // One observation instant determines both date and query bounds, even across midnight.
        val zone = ZoneId.systemDefault(); val now = Instant.now(); val today = now.atZone(zone).toLocalDate()
        val timestamp = DateTimeFormatterBuilder().appendInstant(3).toFormatter()
        val days = JSONArray()
        for (offset in -6L..0L) {
            val day = today.plusDays(offset)
            val window = StepsDayWindow.forDate(day, zone) ?: continue
            val start = window.start; val end = window.end
            // Unfiltered platform aggregate applies Health Connect's source priority/deduplication.
            val queryEnd = minOf(end, now)
            // At exact local midnight no interval has elapsed: there is no observation, not zero steps.
            requirePermission()
            val count = if (start < queryEnd) {
                val aggregate = StepsBoundedRead.call {
                    client.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, queryEnd)))
                }
                requirePermission()
                StepsSnapshotRetry.validatedCount(aggregate[StepsRecord.COUNT_TOTAL])
            } else null
            days.put(JSONObject().put("date", day.toString()).put("timezone", zone.id)
                .put("startAt", timestamp.format(start)).put("endAt", timestamp.format(end))
                .put("steps", count ?: JSONObject.NULL).put("observedAt", timestamp.format(now)).put("partial", end > now)
                .put("method", "health_connect_aggregate")
                .put("provenance", JSONArray().put("health-connect:platform-aggregate")))
        }
        requirePermission()
        days
    }

    // Dormant native-only adapter: no prompt, scheduler, persistence or
    // transport. A future caller must independently verify background
    // execution eligibility/lifecycle, current account and consent.
    internal sealed class CapturedResult {
        object Staged : CapturedResult()
        class Status(val attempt: StepsSnapshotRetry.Attempt) : CapturedResult()
        object Abandoned : CapturedResult()
    }

    // Permission-only LAB UI. This observes OS metadata, never reads health
    // records. A missing feature leaves the existing foreground flow intact.
    internal suspend fun backgroundPermissionStatus(current: () -> Boolean): StepsBackgroundPermissionProbe.Status =
        StepsBackgroundPermissionProbe.check(
            current = current,
            availability = { availability() },
            feature = { client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                HealthConnectFeatures.FEATURE_STATUS_AVAILABLE },
            permissions = { client.permissionController.getGrantedPermissions() },
            steps = permissions,
            background = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND)

    // No prompt: the separate background activation must already have both
    // OS permissions and a supporting provider. Foreground remains unchanged.
    internal suspend fun backgroundActivationReadable(current: () -> Boolean): Boolean =
        StepsBackgroundReadGate.allowed(
            current = { current() },
            feature = { available() &&
                client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                    HealthConnectFeatures.FEATURE_STATUS_AVAILABLE },
            permission = {
                val granted = client.permissionController.getGrantedPermissions()
                HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted &&
                    granted.containsAll(permissions)
            })

    // Native platform half of the dispatch gate. A scheduler must also
    // fence its live execution lease and current app consent at every call.
    // A status-only request can report STEP permission loss, but must still
    // have the background feature and separate permission. No prompt.
    internal suspend fun backgroundDispatchEligible(
        vault: StepsGrantVault, owner: StepsGrantVault.ExecutionOwner,
        execution: StepsContextCancellation.ExecutionLease,
        consentCurrent: () -> Boolean,
        current: suspend () -> Boolean, includesCounts: Boolean
    ): Boolean {
        fun ownerLive(): Boolean = !execution.isCancelled() && vault.executionOwnerCurrent(owner) &&
            consentCurrent() && !execution.isCancelled() && vault.executionOwnerCurrent(owner)
        return StepsBackgroundReadGate.allowed(
            current = { ownerLive() && current() && ownerLive() },
            feature = { available() &&
                client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                    HealthConnectFeatures.FEATURE_STATUS_AVAILABLE },
            permission = {
                val granted = client.permissionController.getGrantedPermissions()
                HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted &&
                    (!includesCounts || granted.containsAll(permissions))
            })
    }

    internal suspend fun readCaptured(vault: StepsGrantVault, owner: StepsGrantVault.ExecutionOwner,
                                      execution: StepsContextCancellation.ExecutionLease,
                                      consentCurrent: () -> Boolean,
                                      identityCurrent: suspend () -> Boolean,
                                      ticket: StepsSnapshotRetry.Read): CapturedResult {
        val scope = owner.scope
        val pipeline = owner.pipeline
        // The independent native owner must publish thread-safe current
        // consent/account state; task stop must cancel the lease and coroutine.
        // Never read a WebView/account identifier or infer consent here.
        fun ownerLive(): Boolean = !execution.isCancelled() && vault.executionOwnerCurrent(owner) &&
            runCatching { consentCurrent() }.getOrDefault(false) &&
            !execution.isCancelled() && vault.executionOwnerCurrent(owner)
        suspend fun current(claim: Boolean = false): Boolean {
            return try {
                currentCoroutineContext().ensureActive()
                if (!ownerLive()) return false
                val acquired = vault.checkSnapshotRead(scope, pipeline, ticket, claim,
                    System.currentTimeMillis(), StepsContextHTTP.snapshotMono())
                if (!acquired) return false
                if (!ownerLive()) {
                    // Only after winning the exact claim may this invocation
                    // abandon it. A losing duplicate cannot affect the reader.
                    vault.failSnapshotRead(scope, pipeline, ticket)
                    return false
                }
                true
            } catch (cancelled: CancellationException) {
                if (!claim) vault.failSnapshotRead(scope, pipeline, ticket)
                throw cancelled
            } catch (_: Exception) { false }
        }
        // Do not close the existing reader if this is a duplicate invocation.
        if (!current(true)) return CapturedResult.Abandoned
        fun abandon(): CapturedResult {
            vault.failSnapshotRead(scope, pipeline, ticket)
            return CapturedResult.Abandoned
        }
        // This adapter is reserved for background reads. Foreground syncing
        // continues through readDays even on devices without this feature.
        // A missing/revoked background permission is not STEP read denial.
        suspend fun eligible(): Boolean = try {
            StepsBackgroundReadGate.allowed(
                current = { current() && identityCurrent() && current() },
                feature = { available() &&
                    client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                        HealthConnectFeatures.FEATURE_STATUS_AVAILABLE },
                permission = { HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in
                    client.permissionController.getGrantedPermissions() })
        } catch (cancelled: CancellationException) {
            abandon()
            throw cancelled
        }
        suspend fun status(value: StepsSnapshotRetry.Status): CapturedResult {
            if (!eligible() || !current()) return abandon()
            return try {
                currentCoroutineContext().ensureActive()
                CapturedResult.Status(vault.prepareSnapshotStatus(scope, pipeline, ticket, value,
                    System.currentTimeMillis(), StepsContextHTTP.snapshotMono()))
            } catch (cancelled: CancellationException) {
                abandon()
                throw cancelled
            } catch (_: Exception) { abandon() }
        }
        suspend fun permissionStatus(): StepsSnapshotRetry.Status? = when (availability()) {
            "provider-required" -> StepsSnapshotRetry.Status.PROVIDER_REQUIRED
            "unavailable" -> StepsSnapshotRetry.Status.UNAVAILABLE
            else -> if (StepsBoundedRead.call { authorized() }) null else StepsSnapshotRetry.Status.PERMISSION_REQUIRED
        }
        try {
            val counts = mutableListOf<Long?>()
            for (window in ticket.windows) {
                if (!eligible()) return abandon()
                permissionStatus()?.let { return status(it) }
                if (!eligible()) return abandon()
                val end = ticket.queryEnd(window)
                if (window.start >= end) { counts.add(null); continue }
                val aggregate = StepsBoundedRead.call {
                    if (!current()) throw CancellationException("Inactive captured read")
                    client.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL),
                        TimeRangeFilter.between(window.start, end)))
                }
                if (!eligible()) return abandon()
                permissionStatus()?.let { return status(it) }
                if (!eligible()) return abandon()
                counts.add(StepsSnapshotRetry.validatedCount(aggregate[StepsRecord.COUNT_TOTAL]))
            }
            // Reject a partial stale snapshot after observed permission change.
            if (!eligible()) return abandon()
            permissionStatus()?.let { return status(it) }
            if (!eligible()) return abandon()
            if (counts.none { it != null }) return status(StepsSnapshotRetry.Status.NO_READABLE_DATA)
            vault.completeSnapshotRead(scope, pipeline, ticket, counts, System.currentTimeMillis(), StepsContextHTTP.snapshotMono())
            return CapturedResult.Staged
        } catch (_: StepsBoundedRead.TimedOut) {
            return abandon()
        } catch (cancelled: CancellationException) {
            abandon()
            throw cancelled
        } catch (_: SecurityException) {
            // Only explicit current permission evidence may be labelled denial.
            // Background execution restriction is not necessarily read denial.
            if (!eligible()) return abandon()
            return try {
                status(permissionStatus() ?: StepsSnapshotRetry.Status.ERROR)
            } catch (cancelled: CancellationException) {
                abandon(); throw cancelled
            } catch (_: Exception) { abandon() }
        } catch (_: Exception) {
            return status(StepsSnapshotRetry.Status.ERROR)
        }
    }
}
