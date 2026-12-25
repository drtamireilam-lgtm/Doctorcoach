plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "com.doctorcoach.mobile"
    compileSdk = 36
    defaultConfig { applicationId = "com.doctorcoach.mobile"; minSdk = 28; targetSdk = 35; versionCode = 1; versionName = "0.1" }
    buildFeatures { buildConfig = true }
    defaultConfig { buildConfigField("String", "APP_ORIGIN", "\"https://configure-before-build.invalid\"") }
    // Enable only for a separately reviewed, isolated LAB build; not runtime/JS configurable.
    defaultConfig { buildConfigField("boolean", "STEPS_ENROLLMENT_REVIEW_ENABLED", "false") }
    defaultConfig { buildConfigField("boolean", "STEPS_ACTIVATION_ENABLED", "false") }
    // Separate future background execution opt-in; grant testing cannot enable it.
    defaultConfig { buildConfigField("boolean", "STEPS_BACKGROUND_ACTIVATION_ENABLED", "false") }
    // This debug-only build tests the *OS permission prompt*, not a grant or
    // background delivery. Release and ordinary debug manifests never declare
    // the additional permission. No server or activation flag is changed.
    defaultConfig { buildConfigField("boolean", "STEPS_BACKGROUND_PERMISSION_TEST_ENABLED", "false") }
    val stepsPermissionLab = providers.gradleProperty("dcStepsBackgroundPermissionLab").orNull == "true"
    val stepsLab = providers.gradleProperty("dcStepsLab").orNull == "true"
    require(!(stepsPermissionLab && stepsLab)) { "Select only one isolated Steps LAB debug variant" }
    val foregroundPilot = providers.gradleProperty("dcForegroundPilot").orNull == "true"
    if (foregroundPilot) {
        require(!stepsPermissionLab && !stepsLab) { "Do not combine a pilot with background LAB" }
        buildTypes.getByName("release").applicationIdSuffix = ".foregroundpilot"
        buildTypes.getByName("release").buildConfigField("String","APP_ORIGIN","\"https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev\"")
        sourceSets.getByName("release").manifest.srcFile("src/foregroundPilot/AndroidManifest.xml")
    }
    if (stepsPermissionLab) {
        // Separate package-scoped Health Connect permission, app data, cookies
        // and Keystore from ordinary installs. Never replace their APK.
        buildTypes.getByName("debug").applicationIdSuffix = ".stepspermissionlab"
        sourceSets.getByName("debug").manifest.srcFile("src/backgroundPermissionLab/AndroidManifest.xml")
        buildTypes.getByName("debug").buildConfigField("boolean", "STEPS_BACKGROUND_PERMISSION_TEST_ENABLED", "true")
    }
    if (stepsLab) {
        // Separate, future full Steps LAB installation. Even with this property,
        // enrollment/grant/background activation remain OFF; the only opt-in
        // is the native OS permission check, still gated by the reviewed origin.
        // Do not copy the permission-only package's data/permission grants.
        buildTypes.getByName("debug").applicationIdSuffix = ".stepslab"
        sourceSets.getByName("debug").manifest.srcFile("src/stepsLab/AndroidManifest.xml")
        buildTypes.getByName("debug").buildConfigField("boolean", "STEPS_BACKGROUND_PERMISSION_TEST_ENABLED", "true")
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0") // dedicated no-cookie, no-redirect native steps context client
    testImplementation("junit:junit:4.13.2")
    // Host JVM only: Android's SDK JSON classes are stubs in local unit tests.
    testImplementation("org.json:json:20240303")
}


// Trust fixture CA only inside the disposable JVM test process. Never set a
// custom trust manager on the real HTTP implementation or on an app build.
tasks.withType<org.gradle.api.tasks.testing.Test>().configureEach {
    val fixture = System.getenv("DC_STEPS_TEST_TRUSTSTORE")
    if (fixture != null) {
        systemProperty("javax.net.ssl.trustStore", fixture)
        systemProperty("javax.net.ssl.trustStoreType", "PKCS12")
        systemProperty("javax.net.ssl.trustStorePassword", "changeit")
    }
}
