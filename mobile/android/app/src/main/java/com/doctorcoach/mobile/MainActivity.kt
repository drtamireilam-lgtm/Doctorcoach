package com.doctorcoach.mobile

import android.os.Bundle
import android.content.Intent
import android.content.ActivityNotFoundException
import android.net.Uri
import android.webkit.WebView
import android.widget.Button
import android.widget.LinearLayout
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.SslErrorHandler
import android.net.http.SslError
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.launch
import kotlinx.coroutines.Job
import kotlinx.coroutines.CancellationException
import org.json.JSONObject

class MainActivity: ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var reader: StepsReader
    private var scope: String? = null
    private var epoch = 0
    private var contextCancellation: StepsContextCancellation? = null
    private var enrollmentReviewUI: StepsEnrollmentReviewUI? = null
    private var grantRecoveryUI: StepsGrantRecoveryUI? = null
    private var activationUI: StepsActivationUI? = null
    private var backgroundConsentUI: StepsBackgroundConsentUI? = null
    private var backgroundPermissionUI: StepsBackgroundPermissionUI? = null
    private val permissionGate = StepsPermissionGate()
    private var foregroundJob: Job? = null
    private var foregroundRequestId: String? = null
    private val permissionLauncher = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) {
        permissionGate.finish()?.run()
    }
    private fun invalidate() {
        epoch++; scope = null; foregroundRequestId = null; permissionGate.invalidate()
        foregroundJob?.cancel()
        activationUI?.cancel()
        backgroundConsentUI?.cancel()
        backgroundPermissionUI?.cancel()
        enrollmentReviewUI?.cancel()
        contextCancellation?.cancel()
        contextCancellation = null
    }
    private fun trusted(url: Uri): Boolean {
        val pin = Uri.parse(BuildConfig.APP_ORIGIN)
        return url.scheme == "https" && url.host == pin.host && (if (url.port == -1) 443 else url.port) == (if (pin.port == -1) 443 else pin.port)
    }
    private fun entryUrl(launch: Intent?): String = when (launch?.action) {
        "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE", "android.intent.action.VIEW_PERMISSION_USAGE" ->
            Uri.parse(BuildConfig.APP_ORIGIN).buildUpon().appendPath("privacy-policy").build().toString()
        else -> BuildConfig.APP_ORIGIN
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent); setIntent(intent); invalidate()
        web.loadUrl(entryUrl(intent))
    }
    private fun openProvider() {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata")))
        } catch (_: ActivityNotFoundException) {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata")))
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        permissionGate.restore(savedInstanceState?.getBoolean("steps.permission.outstanding") == true)
        reader = StepsReader(this); web = WebView(this)
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        if (BuildConfig.STEPS_ENROLLMENT_REVIEW_ENABLED) {
            val reviewUI = StepsEnrollmentReviewUI(this, { resolveNativeStepsContext() },
                { scope != null && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
                    StepsContextPolicy.trusted(BuildConfig.APP_ORIGIN, web.url) },
                { contextCancellation?.cancel(); contextCancellation = null },
                { activationUI?.busy != true && grantRecoveryUI?.busy != true && backgroundPermissionUI?.busy != true && backgroundConsentUI?.busy != true })
            enrollmentReviewUI = reviewUI
            val button = Button(this).apply {
                text = reviewUI.buttonTitle()
                setOnClickListener { reviewUI.start() } // native control only
            }
            val recoveryUI = StepsGrantRecoveryUI(this) {
                activationUI?.cancel(forRecovery=true); enrollmentReviewUI?.cancel(); backgroundConsentUI?.cancel()
                backgroundPermissionUI?.cancel()
            }
            grantRecoveryUI = recoveryUI
            layout.addView(button, LinearLayout.LayoutParams(-1, -2))
            if (StepsActivationTransport.enabled) {
                val ui=StepsActivationUI(this, { resolveNativeStepsContext() },
                    { scope != null && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
                        StepsContextPolicy.trusted(BuildConfig.APP_ORIGIN, web.url) },
                    { contextCancellation?.cancel(); contextCancellation=null },
                    { if (recoveryUI.busy || backgroundPermissionUI?.busy == true || backgroundConsentUI?.busy == true) false else { reviewUI.cancel(); true } },
                    { approved,root,live ->
                        val account=scope ?: throw StepsContextPolicy.invalid()
                        val ticket=epoch
                        StepsActivationTransport(applicationContext).activate(web,lifecycle,reader,approved,true,root) {
                            live() && epoch==ticket && scope==account
                        }
                    })
                activationUI=ui
                layout.addView(ui.view, LinearLayout.LayoutParams(-1,-2))
            }
            if (StepsActivationTransport.backgroundEnabled) {
                val ui=StepsBackgroundConsentUI(this,web,reader,{resolveNativeStepsContext()},
                    {scope != null && lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
                        StepsContextPolicy.trusted(BuildConfig.APP_ORIGIN,web.url)},
                    {
                        if (activationUI?.busy == true || recoveryUI.busy || backgroundPermissionUI?.busy == true ||
                            permissionGate.outstanding() || foregroundJob?.isCompleted == false) false
                        else {reviewUI.cancel(); true}
                    },{contextCancellation?.cancel(); contextCancellation=null})
                backgroundConsentUI=ui
                lifecycle.addObserver(LifecycleEventObserver { _,event ->
                    if(event == Lifecycle.Event.ON_RESUME) ui.onResume()
                })
                layout.addView(ui.view,LinearLayout.LayoutParams(-1,-2))
            }
            layout.addView(recoveryUI.view, LinearLayout.LayoutParams(-1, -2))
        }
        if (BuildConfig.STEPS_BACKGROUND_PERMISSION_TEST_ENABLED) {
            val ui = StepsBackgroundPermissionUI(this, reader,
                binding = {
                    scope?.let { account ->
                        val ticket = epoch
                        val bound: () -> Boolean = {
                            epoch == ticket && scope == account && StepsContextPolicy.trusted(BuildConfig.APP_ORIGIN, web.url)
                        }
                        bound
                    }
                },
                canStart = {
                    !permissionGate.outstanding() && foregroundJob?.isCompleted != false &&
                        activationUI?.busy != true && grantRecoveryUI?.busy != true &&
                        enrollmentReviewUI?.busy != true && backgroundConsentUI?.busy != true
                },
                launchPermission = { complete ->
                    // The app has a single permission controller/slot.
                    // Additional access cannot be invoked from a page message.
                    if (!BuildConfig.STEPS_BACKGROUND_PERMISSION_TEST_ENABLED ||
                        !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) ||
                        foregroundJob?.isCompleted == false ||
                        !permissionGate.begin(Runnable { complete() })) false
                    else try {
                        permissionLauncher.launch(setOf(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND))
                        true
                    } catch (_: Exception) {
                        permissionGate.finish()
                        false
                    }
                })
            backgroundPermissionUI = ui
            layout.addView(ui.view, LinearLayout.LayoutParams(-1, -2))
        }
        if (layout.childCount > 0) {
            layout.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
            setContentView(layout)
        } else setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false; web.settings.allowContentAccess = false
        web.webViewClient = object: WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!trusted(request.url)) { invalidate(); return true }; return false
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) { invalidate() }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) { invalidate(); handler.cancel() }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "doctorcoach", setOf(BuildConfig.APP_ORIGIN)) { _, message, origin, main, _ ->
                if (main && trusted(origin) && trusted(Uri.parse(web.url ?: ""))) {
                    runCatching { JSONObject(message.data ?: "") }.getOrNull()?.let { receive(it) }
                }
            }
        }
        web.loadUrl(entryUrl(intent))
    }
    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("steps.permission.outstanding", permissionGate.outstanding())
        super.onSaveInstanceState(outState)
    }
    private fun receive(body: JSONObject) {
        val command = body.optString("command"); val id = body.optString("requestId"); val account = body.optString("accountScope")
        if (id.length !in 1..128 || account.length !in 1..128 || command !in setOf("bind", "invalidate", "connect", "sync", "disconnect", "cancel")) return
        if (command == "bind") { invalidate(); scope = account }
        if (scope != account) return
        if (command == "invalidate" || command == "disconnect") { invalidate(); return }
        // Cancel only an exact pending read of this binding. Keep the OS
        // prompt and coroutine slots fenced until their original completion.
        if (command == "cancel") {
            if (foregroundRequestId == id) {
                foregroundRequestId = null
                permissionGate.invalidate()
                foregroundJob?.cancel()
            }
            return
        }
        val ticket = epoch
        fun emitStatus(status: String) {
            if (epoch != ticket || scope != account || !trusted(Uri.parse(web.url ?: ""))) return
            val result = JSONObject().put("requestId", id).put("accountScope", account)
                .put("platform", "health_connect").put("status", status)
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:$result}))", null)
        }
        // Binding does not start a health read or inherit a previous prompt.
        if (command == "bind") { emitStatus(runCatching { reader.availability() }.getOrDefault("error")); return }
        if (permissionGate.outstanding() || foregroundJob?.isCompleted == false) { emitStatus("error"); return }
        foregroundRequestId = id
        val perform: () -> Unit = {
            foregroundJob = lifecycleScope.launch {
                try {
                    if (epoch != ticket || scope != account || foregroundRequestId != id) return@launch
                    val result = JSONObject().put("requestId", id).put("accountScope", account).put("platform", "health_connect")
                    try {
                        when {
                            !reader.available() -> result.put("status", reader.availability())
                            !reader.authorized() -> result.put("status", "permission-required")
                            else -> {
                                val days = reader.readDays(); result.put("days", days)
                                result.put("status", if ((0 until days.length()).any { !days.getJSONObject(it).isNull("steps") }) "ok" else "no-readable-data")
                            }
                        }
                    } catch (cancelled: CancellationException) { throw cancelled }
                    catch (_: StepsReader.PermissionLost) { result.put("status", "permission-required") }
                    catch (_: Exception) { result.put("status", "error") }
                    if (epoch == ticket && scope == account && foregroundRequestId == id && trusted(Uri.parse(web.url ?: "")))
                        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:$result}))", null)
                } finally {
                    if (epoch == ticket && foregroundRequestId == id) foregroundRequestId = null
                }
            }
        }
        if (command == "connect" && reader.availability() == "provider-required") {
            // A user-initiated connect opens installation/update; it never grants permission itself.
            try { openProvider() } catch (_: ActivityNotFoundException) { /* Report provider-required below. */ }
            perform()
        } else if (command == "connect" && reader.available()) {
            // The gate stays busy until the original OS result, even after
            // invalidation. A new account cannot replace its callback.
            if (!permissionGate.begin(Runnable { perform() })) { foregroundRequestId = null; emitStatus("error"); return }
            try { permissionLauncher.launch(reader.permissions) }
            catch (_: Exception) { permissionGate.finish(); foregroundRequestId = null; emitStatus("error") }
        } else perform()
    }
    // Used only by the separately gated, explicit native review UI. Never call
    // this from receive(), health reads, or background work.
    private suspend fun resolveNativeStepsContext(): StepsContextPolicy.Context {
        val account = scope ?: throw StepsContextPolicy.invalid()
        val ticket = epoch
        contextCancellation?.cancel()
        val cancellation = StepsContextCancellation()
        contextCancellation = cancellation
        try {
            return StepsContextTransport().resolve(web, lifecycle, cancellation) { epoch == ticket && scope == account }
        } finally {
            cancellation.cancel()
            if (contextCancellation === cancellation) contextCancellation = null
        }
    }
    override fun onPause() { enrollmentReviewUI?.cancel(); activationUI?.cancel(); grantRecoveryUI?.cancel(); backgroundPermissionUI?.onPause(); backgroundConsentUI?.onPause(); super.onPause() }
    override fun onDestroy() { grantRecoveryUI?.cancel(); invalidate(); web.destroy(); super.onDestroy() }
}
