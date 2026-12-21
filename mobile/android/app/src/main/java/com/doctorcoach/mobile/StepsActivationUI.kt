package com.doctorcoach.mobile

import android.app.AlertDialog
import android.os.SystemClock
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

/** Native-only explicit consent after independent LAB review; holds the
 * exact cancellation root after issuance. No background upload or scheduling. */
internal class StepsActivationUI(
    private val host: ComponentActivity,
    private val resolve: suspend () -> StepsContextPolicy.Context,
    private val current: () -> Boolean,
    private val cancelContext: () -> Unit,
    private val beforeStart: () -> Boolean,
    private val activate: suspend (StepsContextPolicy.Context, StepsContextCancellation, () -> Boolean) -> Unit,
) {
    private var operation: StepsContextCancellation? = null
    private var pending: StepsActivationConsent? = null
    private var dialog: AlertDialog? = null
    private var expiry: Job? = null
    val busy: Boolean get() = operation != null
    private fun he() = Locale.getDefault().language in setOf("he","iw")
    private fun t(en:String,hebrew:String) = if (he()) hebrew else en
    private val button=Button(host).apply {
        text=t("LAB • Authorize step sync test","LAB • אישור בדיקת סנכרון צעדים")
        setOnClickListener { start() }
    }
    private val status=TextView(host).apply {
        visibility=View.GONE
        accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
        layoutDirection=if (he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
    }
    val view=LinearLayout(host).apply {
        orientation=LinearLayout.VERTICAL
        addView(button,LinearLayout.LayoutParams(-1,-2))
        addView(status,LinearLayout.LayoutParams(-1,-2))
    }
    private fun result(message:String) { status.text=message; status.visibility=View.VISIBLE }
    private fun live(root:StepsContextCancellation,started:Long) =
        operation === root && !root.isCancelled() && current() && SystemClock.elapsedRealtime()-started in 0L..90000L
    fun cancel(forRecovery:Boolean=false) {
        val root=operation ?: return
        operation=null
        root.cancel(); pending?.cancel(); pending=null
        expiry?.cancel(); expiry=null
        cancelContext()
        val old=dialog; dialog=null; old?.dismiss()
        button.isEnabled=true
        result(if(forRecovery) t("Activation stopped. See the separate release result below.",
                                 "הפעלת הבדיקה הופסקה. יש לעיין בתוצאת הביטול הנפרדת להלן.")
               else t("Activation stopped. Release is not confirmed; use Stop / verify release before trying again.",
                      "הפעלת הבדיקה הופסקה. ביטול ההרשאה טרם אושר; יש להשתמש בעצירה ואימות ביטול לפני ניסיון נוסף."))
    }
    private fun start() {
        if(!StepsActivationTransport.enabled || busy || !current() || !beforeStart()) return
        val root=StepsContextCancellation(); operation=root; button.isEnabled=false
        val started=SystemClock.elapsedRealtime()
        result(t("Checking current LAB session…","בודק את סשן ה-LAB הנוכחי…"))
        expiry=host.lifecycleScope.launch { delay(90000); if(operation === root) cancel() }
        host.lifecycleScope.launch {
            try {
                val first=resolve()
                if(!live(root,started)) { if(operation === root) cancel(); return@launch }
                val consent=StepsActivationConsent(first,started,root); pending=consent
                dialog=AlertDialog.Builder(host)
                    .setTitle(t("Authorize a step-sync test","אישור בדיקת סנכרון צעדים"))
                    .setMessage(t(
                        "Continue only after an independent LAB operator has reviewed this device and account. Authorize a short-lived, steps-only grant for the current account. DoctorCoach will check existing Health Connect step access and request a protected device signature. No health writes, raw samples or heart rate. No background delivery is enabled by this test, and the test does not upload steps. Existing foreground sync is unchanged. Use Stop / verify release to request and confirm release of this device grant; OS permission is managed separately.",
                        "יש להמשיך רק לאחר שבודק LAB בלתי תלוי בדק מכשיר וחשבון אלה. הפעולה מאשרת הרשאה מוגבלת בזמן לצעדים בלבד בחשבון הנוכחי. תיבדק הרשאת הצעדים הקיימת ב-Health Connect ותתבקש חתימה מוגנת של המכשיר. ללא כתיבה, דגימות גולמיות או דופק. בדיקה זו אינה מעלה צעדים או מפעילה סנכרון ברקע. הסנכרון הקיים בעת פתיחת האפליקציה אינו משתנה. יש להשתמש בעצירה ואימות ביטול כדי לבקש ולאמת את ביטול הרשאת המכשיר; הרשאת מערכת ההפעלה מנוהלת בנפרד."
                    ))
                    .setNegativeButton(t("Cancel","ביטול")) { _,_-> if(operation === root) cancel() }
                    .setOnCancelListener { if(operation === root) cancel() }
                    .setPositiveButton(t("Authorize test","אישור הבדיקה")) { _,_->
                        if(live(root,started)){ dialog=null; confirm(root,consent,started) }
                        else if(operation === root) cancel()
                    }.show().also { it.window?.decorView?.layoutDirection=if(he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR }
            } catch (_:Exception) { if(operation === root) cancel() }
        }
    }
    private fun confirm(root:StepsContextCancellation,consent:StepsActivationConsent,started:Long) {
        host.lifecycleScope.launch {
            try {
                if(!live(root,started)) throw StepsContextPolicy.invalid()
                val fresh = resolve()
                val approved=consent.accept(fresh,SystemClock.elapsedRealtime(),live(root,started),true)
                // Transport independently verifies again, including exact cookie.
                activate(approved,root) { live(root,started) }
                if(!live(root,started)) throw StepsContextPolicy.invalid()
                // Keep root owned until scope/lifecycle/manual stop. Never
                // present this limited receipt as active background delivery.
                pending=null; expiry?.cancel(); expiry=null
                result(t("LAB grant issued for this device. No background delivery is enabled. Use Stop / verify release before another test.",
                         "הונפקה הרשאת LAB למכשיר זה. סנכרון ברקע אינו מופעל. לפני בדיקה נוספת יש לבצע עצירה ואימות ביטול."))
            } catch (e:CancellationException) {
                if(operation === root) cancel()
                throw e
            } catch (_:Exception) { if(operation === root) cancel() }
        }
    }
}
