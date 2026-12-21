package com.doctorcoach.mobile

import android.app.AlertDialog
import android.os.SystemClock
import android.view.View
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

/**
 * Native-only, opt-in LAB consent and local key preparation, NOT enrollment.
 * The page cannot invoke this or access its result. All state except the
 * owner/origin-scoped hardware key is transient and is invalidated on pause,
 * scope invalidation, navigation, destruction or supersession.
 */
internal class StepsEnrollmentReviewUI(
    private val host: ComponentActivity,
    private val resolve: suspend () -> StepsContextPolicy.Context,
    private val current: () -> Boolean,
    private val cancelContext: () -> Unit,
) {
    private var operation: StepsContextCancellation? = null
    private var review: StepsEnrollmentReview? = null
    private var dialog: AlertDialog? = null
    private var expiry: Job? = null
    private fun he() = Locale.getDefault().language in setOf("he", "iw")
    private fun t(en: String, hebrew: String) = if (he()) hebrew else en
    fun buttonTitle() = t("LAB • Prepare step sync", "LAB • הכנת סנכרון צעדים")
    fun cancel() {
        expiry?.cancel(); expiry = null
        operation?.cancel()
        operation = null
        review?.cancel()
        review = null
        cancelContext()
        val old = dialog; dialog = null
        old?.dismiss()
    }
    private fun active(op: StepsContextCancellation, started: Long): Boolean =
        operation === op && !op.isCancelled && current() &&
            SystemClock.elapsedRealtime() - started in 0L..120000L

    fun start() {
        if (!BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED || !current()) return
        cancel()
        val op = StepsContextCancellation()
        operation = op
        val started = SystemClock.elapsedRealtime()
        expiry = host.lifecycleScope.launch {
            delay(120000)
            if (operation === op) cancel()
        }
        host.lifecycleScope.launch {
            try {
                if (!active(op, started)) return@launch
                val first = resolve()
                if (!active(op, started)) { if (operation === op) cancel(); return@launch }
                val pending = StepsEnrollmentReview(first, started, true)
                review = pending
                dialog = AlertDialog.Builder(host)
                    .setTitle(t("Prepare background steps (LAB)", "הכנת צעדים ברקע (LAB)"))
                    .setMessage(t(
                        "If later activated after independent review, DoctorCoach may read only daily step totals from Health Connect (phone and watch) and send them to your signed-in account, including best-effort background updates for a limited session. No health writes, heart rate or raw samples. You can disconnect or revoke access in system settings. This action only prepares a protected device key; it will not activate, send steps, or change permissions. A separate confirmation is required to activate.",
                        "אם יופעל בהמשך לאחר בדיקה נפרדת, DoctorCoach יוכל לקרוא רק סיכומי צעדים יומיים מ-Health Connect (טלפון ושעון) ולסנכרן לחשבון המחובר, גם ברקע בהתאם למגבלות המערכת ולמשך סשן מוגבל. ללא כתיבה למאגר הבריאות, דופק או דגימות גולמיות. ניתן לנתק או לבטל הרשאה בהגדרות. פעולה זו מכינה מפתח מוגן במכשיר בלבד, ואינה מפעילה סנכרון, שולחת צעדים או משנה הרשאות. להפעלה יידרש אישור נוסף."
                    ))
                    .setNegativeButton(t("Cancel", "ביטול")) { _, _ -> if (operation === op) cancel() }
                    .setOnCancelListener { if (operation === op) cancel() }
                    .setPositiveButton(t("Agree — prepare key", "מסכים/ה — הכנת מפתח")) { _, _ ->
                        if (active(op, started)) {
                            dialog = null
                            confirm(op, pending, started)
                        } else if (operation === op) cancel()
                    }
                    .show().also { orient(it) }
            } catch (e: CancellationException) {
                if (operation === op) cancel()
            } catch (_: Exception) { fail(op, started) }
        }
    }
    private fun confirm(op: StepsContextCancellation, pending: StepsEnrollmentReview, started: Long) {
        host.lifecycleScope.launch {
            try {
                if (!active(op, started)) return@launch
                // Live cookie/session and exact source version are independently
                // rechecked AFTER the explicit native positive button.
                val fresh = resolve()
                val accepted = pending.accept(fresh, SystemClock.elapsedRealtime(), active(op, started), true)
                val fingerprint = withContext(Dispatchers.IO) {
                    if (op.isCancelled || SystemClock.elapsedRealtime() - started !in 0L..120000L) throw StepsContextPolicy.invalid()
                    val key = StepsEnrollmentKey(BuildConfig.APP_ORIGIN, accepted.ownerId)
                    // Reuse only an existing protected pin; create() fails
                    // closed if any existing alias is present. Never rotate.
                    val pin = try { key.publicPin() } catch (_: Exception) {
                        if (op.isCancelled || SystemClock.elapsedRealtime() - started !in 0L..120000L) throw StepsContextPolicy.invalid()
                        key.create(true)
                    }
                    if (op.isCancelled || SystemClock.elapsedRealtime() - started !in 0L..120000L) throw StepsContextPolicy.invalid()
                    StepsEnrollmentReview.fingerprint(pin.getString("x"), pin.getString("y"))
                }
                if (!active(op, started)) { if (operation === op) cancel(); return@launch }
                val latest = resolve()
                if (!active(op, started)) {
                    if (operation === op) cancel()
                    return@launch
                }
                if (!StepsEnrollmentReview.matches(accepted, latest)) { fail(op, started); return@launch }
                // No grant, key coordinates, owner/session identifier or
                // consent proof leaves the native activity. Fingerprint only.
                showResult(op, t("Device key prepared", "מפתח המכשיר הוכן"),
                    t("Public key fingerprint for independent LAB review (not activated):", "טביעת אצבע של המפתח הציבורי לבדיקה נפרדת ב-LAB (לא הופעל):") +
                    "\n\n\u2066" + fingerprint + "\u2069")
            } catch (e: CancellationException) {
                if (operation === op) cancel()
            } catch (_: Exception) { fail(op, started) }
        }
    }
    private fun fail(op: StepsContextCancellation, started: Long) {
        if (!active(op, started)) { if (operation === op) cancel(); return }
        showResult(op, t("Preparation stopped", "ההכנה הופסקה"),
            t("Review could not be completed. Check your signed-in account, connected steps source and device security, then try again. Background sync was not activated.",
                "לא ניתן להשלים את הבדיקה. יש לבדוק את החשבון המחובר, מקור הצעדים והגדרות אבטחת המכשיר ולנסות שוב. הסנכרון ברקע לא הופעל."))
    }
    private fun showResult(op: StepsContextCancellation, title: String, message: String) {
        if (operation !== op) return
        review?.cancel(); review = null
        dialog = AlertDialog.Builder(host).setTitle(title).setMessage(message)
            .setPositiveButton(t("Close", "סגור")) { _, _ -> if (operation === op) cancel() }
            .setOnCancelListener { if (operation === op) cancel() }
            .show().also { orient(it) }
    }
    private fun orient(alert: AlertDialog) {
        alert.window?.decorView?.layoutDirection = if (he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
    }
}
