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
    private val beforeStart: () -> Boolean,
) {
    companion object {
        val enabled: Boolean get() =
            BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED &&
            StepsContextPolicy.dedicatedLabOrigin(BuildConfig.APP_ORIGIN) &&
            StepsContextPolicy.dedicatedLabInstallation(BuildConfig.APPLICATION_ID, BuildConfig.DEBUG)
    }
    private var operation: StepsContextCancellation? = null
    private var review: StepsEnrollmentReview? = null
    private var dialog: AlertDialog? = null
    private var expiry: Job? = null
    val busy: Boolean get() = operation != null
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
        if (!enabled || !current() || !beforeStart()) return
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
                        "If later activated after independent review, DoctorCoach may read only daily step totals from Health Connect (phone and watch) and send them to your signed-in account, including best-effort background updates for a limited session. No health writes, heart rate or raw samples. You can disconnect or revoke access in system settings. This action only prepares a protected device key and displays its public handoff for an approved LAB operator; it will not activate, send steps, or change permissions. A separate confirmation is required to activate.",
                        "אם יופעל בהמשך לאחר בדיקה נפרדת, DoctorCoach יוכל לקרוא רק סיכומי צעדים יומיים מ-Health Connect (טלפון ושעון) ולסנכרן לחשבון המחובר, גם ברקע בהתאם למגבלות המערכת ולמשך סשן מוגבל. ללא כתיבה למאגר הבריאות, דופק או דגימות גולמיות. ניתן לנתק או לבטל הרשאה בהגדרות. פעולה זו מכינה מפתח מוגן במכשיר ומציגה פרטי מסירה ציבוריים שלו לבודק LAB מאושר בלבד, ואינה מפעילה סנכרון, שולחת צעדים או משנה הרשאות. להפעלה יידרש אישור נוסף."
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
                val publicPin = withContext(Dispatchers.IO) {
                    if (op.isCancelled || SystemClock.elapsedRealtime() - started !in 0L..120000L) throw StepsContextPolicy.invalid()
                    val key = StepsEnrollmentKey(BuildConfig.APP_ORIGIN, accepted.ownerId)
                    // Reuse only an existing protected pin; create() fails
                    // closed if any existing alias is present. Never rotate.
                    val pin = try { key.publicPin() } catch (_: Exception) {
                        if (op.isCancelled || SystemClock.elapsedRealtime() - started !in 0L..120000L) throw StepsContextPolicy.invalid()
                        key.create(true)
                    }
                    if (op.isCancelled || SystemClock.elapsedRealtime() - started !in 0L..120000L) throw StepsContextPolicy.invalid()
                    Pair(pin.getString("x"), pin.getString("y"))
                }
                if (!active(op, started)) { if (operation === op) cancel(); return@launch }
                val latest = resolve()
                if (!active(op, started)) {
                    if (operation === op) cancel()
                    return@launch
                }
                if (!StepsEnrollmentReview.matches(accepted, latest)) { fail(op, started); return@launch }
                // Display public coordinates and an opaque context binding only.
                // No clipboard, browser bridge, grant, owner or session ID.
                val fingerprint = StepsEnrollmentReview.fingerprint(publicPin.first, publicPin.second)
                val packet = StepsEnrollmentReview.handoff(BuildConfig.APP_ORIGIN, latest, publicPin.first, publicPin.second)
                showResult(op, t("Device key prepared", "מפתח המכשיר הוכן"),
                    t("Show only to an approved LAB operator while this screen is open. Compare this fingerprint independently; the code is not activation or proof of consent.",
                        "יש להציג רק לבודק LAB מאושר בזמן שהמסך פתוח. יש להשוות את טביעת האצבע באופן בלתי תלוי. הקוד אינו הפעלה או הוכחת הסכמה.") +
                    "\n\n\u2066" + fingerprint + "\u2069\n\n" +
                    t("Public key handoff", "מסירת מפתח ציבורי") + "\n\u2066" + packet + "\u2069")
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
