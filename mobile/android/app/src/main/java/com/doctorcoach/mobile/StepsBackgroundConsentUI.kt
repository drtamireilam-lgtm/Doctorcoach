package com.doctorcoach.mobile

import android.app.AlertDialog
import android.os.SystemClock
import android.view.View
import android.webkit.WebView
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Locale

/** Separate native-only opt-in; never upgrades the grant/permission tests.
 * Exact review + root own the process-local OS reservation. No restart recovery. */
internal class StepsBackgroundConsentUI(
    private val host:ComponentActivity,
    private val web:WebView,
    private val reader:StepsReader,
    private val resolve:suspend ()->StepsContextPolicy.Context,
    private val current:()->Boolean,
    private val beforeStart:()->Boolean,
    private val cancelContext:()->Unit,
) {
    private class Operation {
        val root=StepsContextCancellation()
        val started=SystemClock.elapsedRealtime()
        var review:StepsGrantVault.BackgroundReview?=null
        var handoff:StepsActivationTransport.BackgroundHandoff?=null
        var ticket:StepsWakeRegistry.Ticket<StepsJobScheduler.Payload>?=null
    }
    private var operation:Operation?=null
    private var expiry:Job?=null
    private var resumeProbe:Job?=null
    private var dialog:AlertDialog?=null
    val busy:Boolean get()=operation!=null
    private fun he()=Locale.getDefault().language in setOf("he","iw")
    private fun t(en:String,hebrew:String)=if(he()) hebrew else en
    private val button=Button(host).apply {
        text=t("LAB • Background steps","LAB • צעדים ברקע")
        setOnClickListener {if(busy) cancel() else start()}
    }
    private val status=TextView(host).apply {
        visibility=View.GONE
        accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    val view=LinearLayout(host).apply {
        orientation=LinearLayout.VERTICAL
        layoutDirection=if(he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
        addView(button,LinearLayout.LayoutParams(-1,-2)); addView(status,LinearLayout.LayoutParams(-1,-2))
    }
    private fun message(text:String){status.text=text;status.visibility=View.VISIBLE}
    private fun live(exact:Operation)=operation === exact && !exact.root.isCancelled() && current() &&
        SystemClock.elapsedRealtime()-exact.started in 0L..90_000L
    fun cancel(){
        val exact=operation ?: return
        operation=null
        exact.root.cancel(); exact.review?.cancel()
        if(exact.handoff == null) cancelContext()
        exact.ticket?.let {StepsJobScheduler.cancel(host,it)}
        resumeProbe?.cancel(); resumeProbe=null
        expiry?.cancel(); expiry=null
        val old=dialog; dialog=null; old?.dismiss()
        button.text=t("LAB • Background steps","LAB • צעדים ברקע")
        message(t("Background step sync stopped locally. Release is not confirmed. Use Stop / verify release.",
                  "סנכרון הצעדים ברקע נעצר במכשיר. ביטול הרשאת השרת טרם אושר. יש לבצע עצירה ואימות ביטול."))
    }
    fun onPause(){
        resumeProbe?.cancel(); resumeProbe=null
        // Pending confirmation must not outlive the foreground account.
        if(operation?.handoff == null) cancel()
    }
    fun onResume(){
        resumeProbe?.cancel(); resumeProbe=null
        val exact=operation ?: return
        val handoff=exact.handoff ?: return
        // Invoked only from the lifecycle's actual ON_RESUME event, not
        // Activity.onResume before Lifecycle.State.RESUMED is published.
        if(!current() || remaining(exact)<=0) {cancel();return}
        resumeProbe=host.lifecycleScope.launch {
            val coroutine=currentCoroutineContext()
            fun live()=coroutine.isActive && operation === exact && current() && remaining(exact)>0
            val readable=try {
                live() && handoff.identity.current() && live() &&
                    reader.backgroundActivationReadable {live()} && live() &&
                    handoff.identity.current() && live()
            } catch(e:CancellationException){throw e}
            catch(_:Exception){false}
            // A late result from a previous foreground visit cannot stop a
            // valid registration that has since returned to background.
            if(coroutine.isActive && operation === exact &&
                host.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) && (!readable || !live())) cancel()
        }
    }
    // The scheduler may never deliver a requested job. Keep a separate
    // best-effort expiry task and check elapsed time again after deep sleep.
    private fun remaining(exact:Operation):Long {
        val handoff=exact.handoff ?: return 0
        val elapsed=SystemClock.elapsedRealtime()-exact.started
        if(exact.root.isCancelled() || elapsed !in 0L until 3_600_000L) return 0
        return minOf(3_600_000L-elapsed,StepsProtectedGrantStorage.shared(host).executionOwnerRemainingMillis(
            handoff.owner,System.currentTimeMillis(),StepsContextHTTP.snapshotMono()))
    }
    private fun armCommittedExpiry(exact:Operation):Boolean {
        expiry?.cancel(); expiry=null
        val millis=remaining(exact)
        if(millis<=0) return false
        expiry=host.lifecycleScope.launch {
            delay(millis)
            if(operation === exact) cancel()
        }
        return true
    }
    private fun start(){
        if(!StepsActivationTransport.backgroundEnabled || busy || !current() || !beforeStart()) return
        val exact=Operation(); operation=exact
        button.text=t("Stop background step sync","עצירת סנכרון ברקע")
        expiry=host.lifecycleScope.launch {delay(90_000); if(operation === exact && exact.handoff == null) cancel()}
        message(t("Checking current LAB session…","בודק את סשן ה-LAB הנוכחי…"))
        host.lifecycleScope.launch {
            try {
                if(!reader.backgroundActivationReadable {live(exact)}) {
                    if(operation === exact) {
                        cancel()
                        message(t("Background access is unavailable or not granted. Foreground sync remains available.",
                                  "הרשאת צעדים ברקע אינה זמינה או לא ניתנה. סנכרון בעת פתיחה נשאר זמין."))
                    }
                    return@launch
                }
                val context=resolve()
                if(!live(exact)) throw StepsContextPolicy.invalid()
                exact.review=StepsProtectedGrantStorage.shared(host).reviewBackground(context,exact.started)
                dialog=AlertDialog.Builder(host)
                    .setTitle(t("Authorize background step sync","אישור סנכרון צעדים ברקע"))
                    .setMessage(t(
                        "After independent LAB operator approval, allow DoctorCoach to read daily step totals and send them for this signed-in account, including when the app is in the background. No raw samples, health writes, or other health data. Delivery is best effort and limited to this short-lived device grant; it may stop when locked, after app termination or if permission changes. Stop at any time, then verify server release separately. Health Connect permissions are managed separately.",
                        "לאחר אישור בודק LAB בלתי תלוי, לאפשר ל-DoctorCoach לקרוא סך צעדים יומי ולסנכרן אותו עבור החשבון המחובר, גם כשהאפליקציה ברקע. ללא דגימות גולמיות, כתיבה או מידע בריאותי נוסף. הסנכרון מוגבל להרשאת מכשיר קצרת טווח ותלוי במערכת; הוא עשוי להיעצר בנעילה, בסגירת האפליקציה או בשינוי הרשאה. ניתן לעצור בכל עת ולאמת ביטול בשרת בנפרד. הרשאות Health Connect מנוהלות בנפרד."
                    ))
                    .setNegativeButton(t("Cancel","ביטול")){_,_->if(operation === exact) cancel()}
                    .setOnCancelListener {if(operation === exact) cancel()}
                    .setPositiveButton(t("Allow background sync","אישור סנכרון ברקע")){_,_->
                        if(operation === exact){dialog=null;confirm(exact,context)}
                    }.show().also {it.window?.decorView?.layoutDirection=if(he()) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR}
            } catch(e:CancellationException){if(operation === exact) cancel();throw e}
            catch(_:Exception){if(operation === exact) cancel()}
        }
    }
    private fun confirm(exact:Operation,context:StepsContextPolicy.Context){
        host.lifecycleScope.launch {
            try {
                if(!live(exact)) throw StepsContextPolicy.invalid()
                val review=exact.review ?: throw StepsContextPolicy.invalid()
                val handoff=StepsActivationTransport(host.applicationContext).activateBackground(web,host.lifecycle,reader,
                    context,review,true,exact.root){live(exact)}
                if(!live(exact)) throw StepsContextPolicy.invalid()
                exact.handoff=handoff
                if(!armCommittedExpiry(exact)) throw StepsContextPolicy.invalid()
                if(!schedule(exact,1_000)) throw StepsContextPolicy.invalid()
                message(t("Background job requested. No sync is confirmed yet.","התבקשה הפעלה ברקע. טרם אושר סנכרון."))
            } catch(e:CancellationException){if(operation === exact) cancel();throw e}
            catch(_:Exception){if(operation === exact) cancel()}
        }
    }
    private fun schedule(exact:Operation,delayMs:Long):Boolean {
        val handoff=exact.handoff ?: return false
        if(operation !== exact || exact.root.isCancelled() || exact.ticket!=null || remaining(exact)<=0) return false
        val vault=StepsProtectedGrantStorage.shared(host)
        val root=exact.root
        val started=exact.started
        exact.ticket=StepsJobScheduler.schedule(host.applicationContext,vault,handoff.owner,delayMs,handoff.identity,
            {!root.isCancelled() && SystemClock.elapsedRealtime()-started in 0L until 3_600_000L &&
                vault.executionOwnerRemainingMillis(handoff.owner,System.currentTimeMillis(),StepsContextHTTP.snapshotMono())>0}) {outcome->
            if(operation === exact){
                exact.ticket=null
                if(remaining(exact)<=0) cancel()
                else when(outcome){
                    StepsExecutionRunner.Outcome.ACKNOWLEDGED -> {
                        message(t("Last background snapshot acknowledged.","סנכרון הרקע האחרון אושר."))
                        if(!schedule(exact,300_000)) cancel()
                    }
                    StepsExecutionRunner.Outcome.RETRY_PENDING,StepsExecutionRunner.Outcome.DEFERRED -> {
                        message(t("Waiting for another system wake; delivery is not guaranteed.","ממתין להפעלה נוספת ממערכת ההפעלה; הסנכרון אינו מובטח."))
                        if(!schedule(exact,30_000)) cancel()
                    }
                    StepsExecutionRunner.Outcome.STATUS_REVOKED,StepsExecutionRunner.Outcome.RELEASE_REQUIRED -> cancel()
                }
            }
        }
        return exact.ticket!=null
    }
}
