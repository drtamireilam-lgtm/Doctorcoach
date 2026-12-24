package com.doctorcoach.mobile

import android.app.AlertDialog
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.Locale

/** Native permission-only test. OS access is app-wide and is NOT DoctorCoach
 * account consent. No sample read, activation, scheduler, or server request.
 * The shared ActivityResult fence owns the single OS prompt until completion. */
internal class StepsBackgroundPermissionUI(
    private val host: ComponentActivity,
    private val reader: StepsReader,
    private val binding: () -> (() -> Boolean)?,
    private val canStart: () -> Boolean,
    private val launchPermission: (() -> Unit) -> Boolean
) {
    companion object {
        val enabled: Boolean get() =
            BuildConfig.STEPS_BACKGROUND_PERMISSION_TEST_ENABLED &&
            StepsContextPolicy.dedicatedLabOrigin(BuildConfig.APP_ORIGIN) &&
            StepsContextPolicy.dedicatedPermissionInstallation(BuildConfig.APPLICATION_ID, BuildConfig.DEBUG)
    }
    private class Operation(val bindingCurrent: () -> Boolean) {
        var awaiting = false
    }
    private var operation: Operation? = null
    private var job: Job? = null
    private var dialog: AlertDialog? = null
    val busy: Boolean get() = operation != null
    private fun he() = Locale.getDefault().language in setOf("he", "iw")
    private fun t(en: String, hebrew: String) = if (he()) hebrew else en
    private val button = Button(host).apply {
        text = t("LAB • Check background step access", "LAB • בדיקת הרשאת צעדים ברקע")
        setOnClickListener { start() }
    }
    private val status = TextView(host).apply {
        visibility = View.GONE
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    val view = LinearLayout(host).apply {
        orientation = LinearLayout.VERTICAL
        layoutDirection = if (he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        addView(button, LinearLayout.LayoutParams(-1, -2))
        addView(status, LinearLayout.LayoutParams(-1, -2))
    }

    private fun resumed() = host.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
    private fun current(exact: Operation) =
        operation === exact && exact.bindingCurrent() && resumed() && canStart()
    private fun message(text: String) {
        status.text = text
        status.visibility = View.VISIBLE
    }
    private fun finish(exact: Operation, text: String) {
        if (operation !== exact) return
        operation = null; job = null
        val old = dialog; dialog = null; old?.dismiss()
        button.isEnabled = true
        message(text)
    }

    fun cancel() {
        operation = null
        job?.cancel(); job = null
        val old = dialog; dialog = null; old?.dismiss()
        button.isEnabled = true
        status.text = ""; status.visibility = View.GONE
    }

    fun onPause() {
        // The permission controller itself may pause this Activity. Keep
        // only the original OS-result slot (no reads/activation). Navigation
        // or account changes independently invalidate that slot.
        if (operation?.awaiting != true) cancel()
    }

    private fun start() {
        if (!enabled || busy || !resumed()) return
        if (!canStart()) {
            message(t("Finish the other steps operation and try again.", "יש להשלים את פעולת הצעדים האחרת ולנסות שוב."))
            return
        }
        val bound = binding()
        if (bound == null || !bound()) {
            message(t("Open the signed-in activity page first.", "תחילה יש לפתוח את עמוד הפעילות בחשבון המחובר."))
            return
        }
        val exact = Operation(bound)
        operation = exact; button.isEnabled = false
        probe(exact, false)
    }

    private fun probe(exact: Operation, confirmed: Boolean) {
        if (!current(exact)) { if (operation === exact) cancel(); return }
        message(t("Checking current Health Connect access…", "בודק הרשאות Health Connect הנוכחיות…"))
        job = host.lifecycleScope.launch {
            try {
                val result = reader.backgroundPermissionStatus { current(exact) }
                if (!current(exact)) { if (operation === exact) cancel(); return@launch }
                when (result) {
                    StepsBackgroundPermissionProbe.Status.BACKGROUND_REQUIRED -> {
                        if (confirmed) {
                            exact.awaiting = true
                            // This is a single request for the extra OS read
                            // permission. The shared gate cannot be reopened
                            // before the actual result, even after logout.
                            val launched = launchPermission {
                                if (operation === exact) {
                                    if (!exact.bindingCurrent()) cancel()
                                    else finish(exact, t(
                                        "Permission dialog closed. Tap to check current access again. This check does not enable background sync.",
                                        "חלון ההרשאות נסגר. יש ללחוץ לבדיקה חוזרת. בדיקה זו אינה מפעילה סנכרון ברקע."))
                                }
                            }
                            if (!launched) finish(exact, t(
                                "Could not open the permission dialog. Try again while the app is open.",
                                "לא ניתן לפתוח את חלון ההרשאה. יש לנסות שוב כשהאפליקציה פתוחה."))
                        } else confirm(exact)
                    }
                    StepsBackgroundPermissionProbe.Status.READY -> finish(exact, t(
                        "Health Connect currently reports step and background read access. This OS permission is not account consent. This check does not enable background sync.",
                        "Health Connect מדווח כעת על הרשאות קריאת צעדים וברקע. הרשאות מערכת אלו אינן הסכמה לחשבון. בדיקה זו אינה מפעילה סנכרון ברקע."))
                    StepsBackgroundPermissionProbe.Status.STEPS_REQUIRED -> finish(exact, t(
                        "First connect steps in the activity page. No background permission was requested.",
                        "תחילה יש לחבר צעדים בעמוד הפעילות. לא התבקשה הרשאת רקע."))
                    StepsBackgroundPermissionProbe.Status.PROVIDER_REQUIRED -> finish(exact, t(
                        "Health Connect needs installation or an update. Use the activity page to connect; saved history and goals remain available; no new totals are available until the provider works.",
                        "נדרשת התקנה או עדכון של Health Connect. יש להשתמש בעמוד הפעילות לחיבור; היסטוריה ויעדים שמורים נשארים זמינים; סכומים חדשים יתקבלו רק לאחר שהספק יפעל."))
                    StepsBackgroundPermissionProbe.Status.UNSUPPORTED, StepsBackgroundPermissionProbe.Status.UNAVAILABLE -> finish(exact, t(
                        "Background reads are unavailable on this device/provider. If step reads are supported, sync in the foreground; otherwise keep using saved history and goals.",
                        "קריאה ברקע אינה זמינה במכשיר או בספק זה. אם קריאת צעדים נתמכת, ניתן לסנכרן כשהאפליקציה פתוחה; אחרת ניתן להשתמש בהיסטוריה וביעדים השמורים."))
                    StepsBackgroundPermissionProbe.Status.ERROR -> finish(exact, t(
                        "Could not verify OS access. No permission was requested; try again.",
                        "לא ניתן לאמת גישה במערכת ההפעלה. לא התבקשה הרשאה; יש לנסות שוב."))
                    StepsBackgroundPermissionProbe.Status.STALE -> cancel()
                }
            } catch (cancelled: CancellationException) {
                if (operation === exact) cancel()
                throw cancelled
            } catch (_: Exception) {
                if (operation === exact) finish(exact, t("Could not verify access.", "לא ניתן לאמת הרשאה."))
            }
        }
    }

    private fun confirm(exact: Operation) {
        if (!current(exact)) { if (operation === exact) cancel(); return }
        dialog = AlertDialog.Builder(host)
            .setTitle(t("Allow background step reads?", "לאפשר קריאת צעדים ברקע?"))
            .setMessage(t(
                "This requests additional device-level Health Connect read access for steps outside the app. It does not authorize a DoctorCoach account, read step totals, upload data, or enable scheduling. You can change access in Health Connect settings. This check does not enable background sync.",
                "פעולה זו מבקשת הרשאת קריאה נוספת במערכת Health Connect לצעדים מחוץ לאפליקציה. היא אינה מאשרת חשבון DoctorCoach, אינה קוראת סכומי צעדים, אינה מעלה נתונים ואינה מפעילה תזמון. ניתן לשנות גישה בהגדרות Health Connect. בדיקה זו אינה מפעילה סנכרון ברקע."))
            .setNegativeButton(t("Cancel", "ביטול")) { _, _ -> if (operation === exact) cancel() }
            .setOnCancelListener { if (operation === exact) cancel() }
            .setPositiveButton(t("Continue to system permission", "המשך להרשאת מערכת")) { _, _ ->
                if (current(exact)) { dialog = null; probe(exact, true) }
                else if (operation === exact) cancel()
            }.show().also {
                it.window?.decorView?.layoutDirection = if (he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
            }
    }
}
