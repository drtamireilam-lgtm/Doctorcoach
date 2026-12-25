"""Verify generated *unsigned* CI artifacts, not just intended source flags.

No app is launched and no health data, account, credentials or network are used.
This gate is for ordinary and isolated LAB test builds, not signed LAB activation.
"""
import argparse
import plistlib
import re
import unittest
from pathlib import Path

PLACEHOLDER = "https://configure-before-build.invalid"
IOS_FLAGS = (
    "DoctorCoachStepsEnrollmentReview",
    "DoctorCoachStepsActivation",
    "DoctorCoachStepsBackgroundActivation",
)
ANDROID_FLAGS = (
    "STEPS_ENROLLMENT_REVIEW_ENABLED",
    "STEPS_ACTIVATION_ENABLED",
    "STEPS_BACKGROUND_ACTIVATION_ENABLED",
    "STEPS_BACKGROUND_PERMISSION_TEST_ENABLED",
)
STEPS = "android.permission.health.READ_STEPS"
BACKGROUND = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"
IOS_BUNDLE = "com.doctorcoach.mobile"
IOS_LAB_BUNDLE = IOS_BUNDLE + ".stepslab"
IOS_DISPLAY_NAME = "DoctorCoach"
IOS_LAB_DISPLAY_NAME = "DoctorCoach (Steps LAB)"
ANDROID_PACKAGE = "com.doctorcoach.mobile"
PERMISSION_LAB_PACKAGE = ANDROID_PACKAGE + ".stepspermissionlab"
ANDROID_LAB_PACKAGE = ANDROID_PACKAGE + ".stepslab"
SENSOR_PERMISSIONS = {
    "android.permission.ACTIVITY_RECOGNITION",
    "com.google.android.gms.permission.ACTIVITY_RECOGNITION",
    "android.permission.BODY_SENSORS",
    "android.permission.BODY_SENSORS_BACKGROUND",
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def verify_ios(info, entitlements, steps_lab=False):
    expected_bundle = IOS_LAB_BUNDLE if steps_lab else IOS_BUNDLE
    expected_name = IOS_LAB_DISPLAY_NAME if steps_lab else IOS_DISPLAY_NAME
    require(info.get("CFBundleIdentifier") == expected_bundle, "Unexpected iOS bundle ID")
    require(info.get("CFBundleDisplayName") == expected_name, "Unexpected iOS display name")
    # Disallow explicit shared containers or custom keychain access groups in
    # the generated entitlement source. Signed device entitlements still need
    # separate verification against independent provisioning.
    require("keychain-access-groups" not in entitlements, "Custom keychain access group")
    require("com.apple.security.application-groups" not in entitlements, "Shared application group")
    for key in IOS_FLAGS:
        require(info.get(key) == "NO", f"{key} must be exactly the disabled string NO")
    require(info.get("DoctorCoachOrigin") == PLACEHOLDER, "Unexpected CI application origin")
    require(isinstance(info.get("NSHealthShareUsageDescription"), str)
            and info["NSHealthShareUsageDescription"].strip(), "Read permission explanation absent")
    require("NSHealthUpdateUsageDescription" not in info, "Unexpected HealthKit write usage description")
    require(entitlements.get("com.apple.developer.healthkit") is True, "HealthKit entitlement absent")
    require(entitlements.get("com.apple.developer.healthkit.background-delivery") is True,
            "HealthKit background-delivery entitlement absent")
    require(not any(k.startswith("com.apple.developer.healthkit") and k not in {
        "com.apple.developer.healthkit", "com.apple.developer.healthkit.background-delivery"
    } for k in entitlements), "Unexpected HealthKit entitlement")


def verify_android(permissions, build_config, permission_only, application_id, steps_lab=False):
    require(not (permission_only and steps_lab), "Conflicting Android LAB profiles")
    expected_package = ANDROID_LAB_PACKAGE if steps_lab else PERMISSION_LAB_PACKAGE if permission_only else ANDROID_PACKAGE
    isolated = permission_only or steps_lab
    require(application_id.strip() == expected_package, "Unexpected APK application ID")
    ids = re.findall(r'\bString\s+APPLICATION_ID\s*=\s*"([^"\n]+)"\s*;', build_config)
    require(ids == [expected_package], "Unexpected generated BuildConfig application ID")
    expected = {STEPS, BACKGROUND} if isolated else {STEPS}
    granted = {line.strip() for line in permissions.splitlines()}
    require(not granted & SENSOR_PERMISSIONS, "Unexpected sensor permission")
    health = {permission for permission in granted if permission.startswith("android.permission.health.")}
    require(health == expected, "Unexpected or missing Android health permission")
    for key in ANDROID_FLAGS:
        values = re.findall(r"\bboolean\s+" + key + r"\s*=\s*(true|false)\s*;", build_config)
        expected_value = "true" if isolated and key == ANDROID_FLAGS[-1] else "false"
        require(values == [expected_value], f"{key} must be exactly {expected_value}")
    values = re.findall(r'\bString\s+APP_ORIGIN\s*=\s*"([^"\n]+)"\s*;', build_config)
    require(values == [PLACEHOLDER], "Unexpected CI application origin")


class SyntheticArtifactTests(unittest.TestCase):
    def setUp(self):
        self.plist = dict.fromkeys(IOS_FLAGS, "NO")
        self.plist.update(DoctorCoachOrigin=PLACEHOLDER, NSHealthShareUsageDescription="Synthetic",
                          CFBundleIdentifier=IOS_BUNDLE, CFBundleDisplayName=IOS_DISPLAY_NAME)
        self.entitlements = {"com.apple.developer.healthkit": True,
                             "com.apple.developer.healthkit.background-delivery": True}

    def test_ios_generated_flags(self):
        # Use real plist serialization (including binary output from Xcode).
        verify_ios(plistlib.loads(plistlib.dumps(self.plist, fmt=plistlib.FMT_BINARY)), self.entitlements)
        for key in IOS_FLAGS:
            for bad in ("YES", False, "$(UNEXPANDED)", None):
                with self.subTest(key=key, value=bad), self.assertRaises(ValueError):
                    verify_ios({**self.plist, key: bad}, self.entitlements)
            missing = {k: v for k, v in self.plist.items() if k != key}
            with self.assertRaises(ValueError):
                verify_ios(missing, self.entitlements)

    def test_ios_privacy_and_origin(self):
        for changes in ({"NSHealthUpdateUsageDescription": "Synthetic write"},
                        {"NSHealthShareUsageDescription": ""},
                        {"DoctorCoachOrigin": "https://unexpected.example.invalid"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                verify_ios({**self.plist, **changes}, self.entitlements)
        with self.assertRaises(ValueError):
            verify_ios(self.plist, {**self.entitlements, "com.apple.developer.healthkit.access": ["health-records"]})

    def test_ios_lab_has_distinct_bundle_and_label_without_shared_storage(self):
        for lab in (False, True):
            expected_bundle = IOS_LAB_BUNDLE if lab else IOS_BUNDLE
            expected_name = IOS_LAB_DISPLAY_NAME if lab else IOS_DISPLAY_NAME
            info = {**self.plist, "CFBundleIdentifier": expected_bundle, "CFBundleDisplayName": expected_name}
            verify_ios(info, self.entitlements, lab)
            for key, invalid in (("CFBundleIdentifier", (None, "", IOS_BUNDLE if lab else IOS_LAB_BUNDLE,
                                                           expected_bundle + ".debug")),
                                 ("CFBundleDisplayName", (None, "", IOS_DISPLAY_NAME if lab else IOS_LAB_DISPLAY_NAME))):
                for value in invalid:
                    with self.subTest(lab=lab, key=key, value=value), self.assertRaises(ValueError):
                        verify_ios({**info, key: value}, self.entitlements, lab)
            for key in IOS_FLAGS:
                with self.subTest(lab=lab, key=key), self.assertRaises(ValueError):
                    verify_ios({**info, key: "YES"}, self.entitlements, lab)
            for shared in ("keychain-access-groups", "com.apple.security.application-groups"):
                with self.subTest(lab=lab, shared=shared), self.assertRaises(ValueError):
                    verify_ios(info, {**self.entitlements, shared: ["synthetic.shared"]}, lab)

    @staticmethod
    def config(permission_only):
        values = ["false", "false", "false", str(permission_only).lower()]
        return '\n'.join(f"public static final boolean {k} = {v};" for k, v in zip(ANDROID_FLAGS, values)) + \
            f'\npublic static final String APP_ORIGIN = "{PLACEHOLDER}";' + \
            f'\npublic static final String APPLICATION_ID = "{PERMISSION_LAB_PACKAGE if permission_only else ANDROID_PACKAGE}";'

    def test_android_exact_permission_sets_and_flags(self):
        for lab in (False, True):
            perms = "\n".join(["android.permission.INTERNET", STEPS] + ([BACKGROUND] if lab else []))
            config = self.config(lab)
            package = PERMISSION_LAB_PACKAGE if lab else ANDROID_PACKAGE
            verify_android(perms, config, lab, package)
            for extra in ("android.permission.health.READ_HEART_RATE", "android.permission.health.WRITE_STEPS",
                          "android.permission.health.READ_HEALTH_DATA_HISTORY", *sorted(SENSOR_PERMISSIONS)):
                with self.subTest(lab=lab, extra=extra), self.assertRaises(ValueError):
                    verify_android(perms + "\n" + extra, config, lab, package)
            with self.assertRaises(ValueError):
                verify_android(perms.replace(STEPS, ""), config, lab, package)
            with self.assertRaises(ValueError):
                verify_android(perms, self.config(not lab), lab, package)
            for key in ANDROID_FLAGS[:3]:
                with self.subTest(lab=lab, key=key), self.assertRaises(ValueError):
                    verify_android(perms, config.replace(key + " = false", key + " = true"), lab, package)
            with self.assertRaises(ValueError):
                verify_android(perms, config.replace(PLACEHOLDER, "https://unexpected.example.invalid"), lab, package)
        with self.assertRaises(ValueError):
            verify_android(STEPS + "\n" + BACKGROUND, self.config(False), False, ANDROID_PACKAGE)
        with self.assertRaises(ValueError):
            verify_android(STEPS, self.config(True), True, PERMISSION_LAB_PACKAGE)

    def test_android_permission_lab_has_separate_package_and_release_stays_default(self):
        # Synthetic APK metadata and generated config from all three build variants.
        for lab in (False, True):
            perms = STEPS + ("\n" + BACKGROUND if lab else "")
            expected = PERMISSION_LAB_PACKAGE if lab else ANDROID_PACKAGE
            other = ANDROID_PACKAGE if lab else PERMISSION_LAB_PACKAGE
            config = self.config(lab)
            verify_android(perms, config, lab, expected)
            # A permission-only APK with the normal package is not isolated,
            # and ordinary/release cannot inherit the test package.
            with self.assertRaises(ValueError):
                verify_android(perms, config, lab, other)
            with self.assertRaises(ValueError):
                verify_android(perms, config.replace(f'APPLICATION_ID = "{expected}"',
                                                     f'APPLICATION_ID = "{other}"'), lab, expected)
            with self.assertRaises(ValueError):
                verify_android(perms, config, lab, "")
            with self.assertRaises(ValueError):
                verify_android(perms, config.replace("APPLICATION_ID", "MISSING"), lab, expected)


    def test_full_steps_lab_is_distinct_and_all_activation_gates_remain_off(self):
        perms = STEPS + "\n" + BACKGROUND
        package = "com.doctorcoach.mobile.stepslab"
        config = self.config(True).replace(PERMISSION_LAB_PACKAGE, package)
        verify_android(perms, config, False, package, steps_lab=True)
        for wrong in (ANDROID_PACKAGE, PERMISSION_LAB_PACKAGE, package + ".debug", package.upper(), ""):
            with self.subTest(package=wrong), self.assertRaises(ValueError):
                verify_android(perms, config, False, wrong, steps_lab=True)
            with self.subTest(config=wrong), self.assertRaises(ValueError):
                verify_android(perms, config.replace(package, wrong), False, package, steps_lab=True)
        with self.assertRaises(ValueError):
            verify_android(perms, config, True, package, steps_lab=True)
        with self.assertRaises(ValueError):
            verify_android(STEPS, config, False, package, steps_lab=True)
        with self.assertRaises(ValueError):
            verify_android(perms, config, False, package)
        with self.assertRaises(ValueError):
            verify_android(perms, config, True, package)
        for flag in ANDROID_FLAGS[:3]:
            with self.subTest(flag=flag), self.assertRaises(ValueError):
                verify_android(perms, config.replace(flag + " = false", flag + " = true"), False, package, steps_lab=True)
        with self.assertRaises(ValueError):
            verify_android(perms, config.replace(ANDROID_FLAGS[-1] + " = true", ANDROID_FLAGS[-1] + " = false"),
                           False, package, steps_lab=True)
        for extra in ("android.permission.health.READ_HEART_RATE", "android.permission.health.WRITE_STEPS",
                      "android.permission.health.READ_HEALTH_DATA_HISTORY", *sorted(SENSOR_PERMISSIONS)):
            with self.subTest(permission=extra), self.assertRaises(ValueError):
                verify_android(perms + "\n" + extra, config, False, package, steps_lab=True)
        with self.assertRaises(ValueError):
            verify_android(perms, config.replace(PLACEHOLDER, "https://unexpected.example.invalid"),
                           False, package, steps_lab=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    modes.add_parser("test")
    ios = modes.add_parser("ios")
    ios.add_argument("info", type=Path)
    ios.add_argument("entitlements", type=Path)
    ios.add_argument("--steps-lab", action="store_true")
    android = modes.add_parser("android")
    android.add_argument("permissions", type=Path)
    android.add_argument("build_config", type=Path)
    android.add_argument("--application-id", type=Path, required=True)
    profiles = android.add_mutually_exclusive_group()
    profiles.add_argument("--permission-only", action="store_true")
    profiles.add_argument("--steps-lab", action="store_true")
    args = parser.parse_args()
    if args.mode == "test":
        result = unittest.TextTestRunner(verbosity=2).run(
            unittest.defaultTestLoader.loadTestsFromTestCase(SyntheticArtifactTests))
        return 0 if result.wasSuccessful() else 1
    if args.mode == "ios":
        verify_ios(plistlib.loads(args.info.read_bytes()), plistlib.loads(args.entitlements.read_bytes()), args.steps_lab)
    else:
        verify_android(args.permissions.read_text(), args.build_config.read_text(), args.permission_only,
                       args.application_id.read_text(), steps_lab=args.steps_lab)
    print("Disabled steps build artifact checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
