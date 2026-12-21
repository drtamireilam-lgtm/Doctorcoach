package com.doctorcoach.mobile

import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Explicit native release-only recovery. Available even after logout or page
 * navigation in the isolated LAB review build. No WebView access or identity,
 * OS permission changes, health reading, activation, or automatic retry.
 */
internal class StepsGrantRecoveryUI(private val host: ComponentActivity, private val beforeStart: () -> Unit) {
    private var operation: StepsContextCancellation? = null
    val busy: Boolean get() = operation != null
    private fun he() = Locale.getDefault().language in setOf("he", "iw")
    private fun t(en: String, hebrew: String) = if (he()) hebrew else en
    private val button = Button(host).apply {
        text = t("LAB • Stop / verify step sync release", "LAB • עצירה ואימות ביטול הרשאת צעדים")
        setOnClickListener { start() }
    }
    private val status = TextView(host).apply {
        visibility = View.GONE
        layoutDirection = if (he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    val view = LinearLayout(host).apply {
        orientation = LinearLayout.VERTICAL
        addView(button, LinearLayout.LayoutParams(-1, -2))
        addView(status, LinearLayout.LayoutParams(-1, -2))
    }
    private fun result(text: String) {
        status.text = text
        status.visibility = View.VISIBLE
    }
    private fun unconfirmed() = result(t(
        "Release is not confirmed. Try again when connected and the device is unlocked. This does not revoke OS health permission.",
        "ביטול ההרשאה לשרת טרם אושר. יש לנסות שוב כשהמכשיר פתוח ומחובר. פעולה זו אינה מבטלת הרשאת בריאות במערכת ההפעלה."
    ))
    private fun start() {
        if (!BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED || operation != null ||
            !host.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        beforeStart()
        val op = StepsContextCancellation()
        operation = op
        button.isEnabled = false
        result(t("Checking local recovery record…", "בודק רשומת שחזור מקומית…"))
        host.lifecycleScope.launch {
            try {
                val outcome = StepsContextHTTP(BuildConfig.APP_ORIGIN).recoverGrant(
                    StepsProtectedGrantStorage.shared(host.applicationContext), true, op)
                if (operation !== op || op.isCancelled) return@launch
                when (outcome) {
                    StepsContextHTTP.RecoveryResult.NO_LOCAL_JOURNAL -> result(t(
                        "No local recovery record found on this device. This is not confirmation of server-wide revocation.",
                        "לא נמצאה רשומת שחזור מקומית במכשיר זה. אין בכך אישור לביטול הרשאות בשרת כולו."
                    ))
                    StepsContextHTTP.RecoveryResult.CONFIRMED -> result(t(
                        "Server confirmed release of this device's exact saved grant; local recovery record cleared. OS health permission is unchanged.",
                        "השרת אישר את ביטול ההרשאה השמורה המדויקת של מכשיר זה ורשומת השחזור נמחקה. הרשאת הבריאות במערכת לא השתנתה."
                    ))
                }
            } catch (_: Exception) {
                if (operation === op) unconfirmed()
            } finally {
                op.cancel()
                if (operation === op) {
                    operation = null
                    button.isEnabled = true
                }
            }
        }
    }
    fun cancel() {
        val active = operation ?: return
        operation = null
        active.cancel()
        button.isEnabled = true
        unconfirmed()
    }
}
