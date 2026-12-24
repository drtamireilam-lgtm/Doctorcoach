"""Fail closed on Android wrapper backup policy in source and packaged APKs.

Read-only: no Android account, data, device, credentials, or network required.
A passing APK check is config evidence, not observed OEM backup behavior.
"""
import argparse
import re
import subprocess
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from unittest.mock import patch

ANDROID = "{http://schemas.android.com/apk/res/android}"
DOMAINS = frozenset({
    "root", "file", "database", "sharedpref", "external",
    "device_root", "device_file", "device_database", "device_sharedpref",
})
LEGACY = "steps_no_backup_legacy"
MODERN = "steps_no_backup_rules"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def matches_resource(reference, name, resources):
    if reference in ("@xml/" + name, "@com.doctorcoach.mobile:xml/" + name,
                     "@com.doctorcoach.mobile.stepslab:xml/" + name,
                     "@com.doctorcoach.mobile.stepspermissionlab:xml/" + name):
        return True
    # apkanalyzer versions can print numeric references. Compare the compiled
    # resource table ID, not an arbitrary number or a filename alone.
    match = re.fullmatch(r"@(?:ref/)?(0x[0-9a-fA-F]+|[0-9]+)", reference or "")
    if not match:
        return False
    value = match.group(1)
    expected = resources.get(name)
    return expected is not None and int(value, 16 if value.startswith("0x") else 10) == expected


def resource_ids(dump):
    ids = {}
    for line in dump.splitlines():
        found = re.match(r"\s*resource\s+(0x[0-9a-fA-F]+)\s+(?:[\w.]+:)?xml/(\w+)(?:\s|$)", line)
        if found and found[2] in (LEGACY, MODERN):
            require(found[2] not in ids, "Ambiguous backup resource ID")
            ids[found[2]] = int(found[1], 16)
    require(set(ids) == {LEGACY, MODERN} and len(set(ids.values())) == 2,
            "Missing or ambiguous compiled backup resources")
    return ids


def compiled_backup_paths(dump):
    """Resolve exact named resource entries, not source filenames.

    AAPT2 release optimization may shorten res/ paths. The compiled resource
    table is authoritative for both the file path and all configurations.
    """
    paths = {}
    lines = dump.splitlines()
    for index, line in enumerate(lines):
        found = re.match(r"(\s*)resource\s+0x[0-9a-fA-F]+\s+"
                         r"(?:[\w.]+:)?xml/(\w+)(?:\s|$)", line)
        if not found or found[2] not in (LEGACY, MODERN):
            continue
        name = found[2]
        indent = len(found[1])
        values = []
        for child in lines[index + 1:]:
            if not child.strip():
                continue
            if len(child) - len(child.lstrip()) <= indent:
                break
            values.append(child.strip())
        require(name not in paths and len(values) == 1,
                "Missing or alternate compiled backup configuration: " + name)
        # Only an unconditional, unqualified, direct binary XML file.
        value = re.fullmatch(r"\(\)\s+\(file\)\s+(res/[A-Za-z0-9_./-]+\.xml)"
                             r"(?:\s+type=XML)?", values[0])
        require(value is not None, "Backup resource is not a single default XML file: " + name)
        path = value[1]
        require(all(part not in ("", ".", "..") for part in path.split("/")),
                "Invalid compiled backup XML path")
        paths[name] = path
    require(set(paths) == {LEGACY, MODERN} and len(set(paths.values())) == 2,
            "Missing or ambiguous compiled backup XML paths")
    return paths


def verify_manifest(manifest, resources=None):
    root = ET.fromstring(manifest)
    apps = root.findall("application")
    require(root.tag == "manifest" and len(apps) == 1, "Expected one Android application")
    app = apps[0]
    require(app.get(ANDROID + "allowBackup") == "false", "Android backup must remain disabled")
    require(app.get(ANDROID + "backupAgent") is None, "Unexpected custom backup agent")
    require(matches_resource(app.get(ANDROID + "fullBackupContent"), LEGACY, resources or {}),
            "Legacy backup rules not bound")
    require(matches_resource(app.get(ANDROID + "dataExtractionRules"), MODERN, resources or {}),
            "Modern backup and device-transfer rules not bound")


def verify_exclusions(section):
    require(not section.attrib, "Unexpected backup section attributes")
    seen = set()
    for child in section:
        domain = child.get("domain")
        require(child.tag == "exclude" and child.attrib == {"domain": domain, "path": "."}
                and not len(child) and domain in DOMAINS and domain not in seen,
                "Backup policy must contain only whole-domain exclusions")
        seen.add(domain)
    require(seen == DOMAINS, "Backup whole-domain exclusion missing")


def verify_rules(legacy, modern):
    old = ET.fromstring(legacy)
    require(old.tag == "full-backup-content", "Unexpected legacy backup root")
    verify_exclusions(old)
    new = ET.fromstring(modern)
    require(new.tag == "data-extraction-rules" and not new.attrib,
            "Unexpected data extraction root")
    require([child.tag for child in new] == ["cloud-backup", "device-transfer"],
            "Cloud and device-transfer must both explicitly exclude data")
    for section in new:
        verify_exclusions(section)


def verify_source(app_main):
    verify_manifest((app_main / "AndroidManifest.xml").read_bytes())
    xml = app_main / "res" / "xml"
    verify_rules((xml / (LEGACY + ".xml")).read_bytes(), (xml / (MODERN + ".xml")).read_bytes())


def tool_output(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, text=True, timeout=60).stdout


def verify_apk(apk, aapt2, apkanalyzer):
    dump = tool_output(aapt2, "dump", "resources", str(apk))
    ids = resource_ids(dump)
    paths = compiled_backup_paths(dump)
    # Verify the actual archive members referenced by the compiled resource
    # table. Do not accept an unreferenced well-formed XML as policy evidence.
    with zipfile.ZipFile(apk) as z:
        members = z.namelist()
        for name, path in paths.items():
            require(members.count(path) == 1, "Missing or duplicate compiled backup XML: " + name)
            # Also reject a leftover qualified source-named backup file,
            # even when the table uses shortened paths.
            alternatives = [p for p in members if p != path and
                            re.fullmatch(r"res/xml[^/]*/" + name + r"\.xml", p)]
            require(not alternatives, "Unexpected alternate packaged backup rule: " + name)
    verify_manifest(tool_output(apkanalyzer, "manifest", "print", str(apk)), ids)
    legacy = tool_output(apkanalyzer, "resources", "xml", "--file", "/" + paths[LEGACY], str(apk))
    modern = tool_output(apkanalyzer, "resources", "xml", "--file", "/" + paths[MODERN], str(apk))
    verify_rules(legacy, modern)
    print("Verified compiled backup XML paths: " + ", ".join(paths.values()))


class RuleTests(unittest.TestCase):
    def setUp(self):
        self.manifest = ('<manifest xmlns:android="http://schemas.android.com/apk/res/android">'
                         '<application android:allowBackup="false" '
                         'android:fullBackupContent="@xml/' + LEGACY + '" '
                         'android:dataExtractionRules="@xml/' + MODERN + '"/></manifest>')
        self.rules = "".join('<exclude domain="' + domain + '" path="."/>' for domain in sorted(DOMAINS))
        self.legacy = "<full-backup-content>" + self.rules + "</full-backup-content>"
        self.modern = ("<data-extraction-rules><cloud-backup>" + self.rules +
                       "</cloud-backup><device-transfer>" + self.rules +
                       "</device-transfer></data-extraction-rules>")

    def test_exact_backup_policy(self):
        verify_manifest(self.manifest)
        verify_rules(self.legacy, self.modern)

    def test_allow_backup_false_alone_is_insufficient(self):
        for value in (self.manifest.replace('android:allowBackup="false"', 'android:allowBackup="true"'),
                      self.manifest.replace('android:dataExtractionRules="@xml/' + MODERN + '"', ''),
                      self.manifest.replace('android:fullBackupContent="@xml/' + LEGACY + '"', ''),
                      self.manifest.replace("@xml/" + LEGACY, "@xml/" + MODERN),
                      self.manifest.replace("<application", '<application android:backupAgent=".Custom"')):
            with self.subTest(value=value), self.assertRaises(ValueError):
                verify_manifest(value)

    def test_every_domain_is_required_in_each_mode(self):
        for domain in DOMAINS:
            rule = '<exclude domain="' + domain + '" path="."/>'
            before_last, after_last = self.modern.rsplit(rule, 1)
            for old, new in ((self.legacy.replace(rule, ""), self.modern),
                             (self.legacy, self.modern.replace(rule, "", 1)),
                             (self.legacy, before_last + after_last)):
                with self.subTest(domain=domain), self.assertRaises(ValueError):
                    verify_rules(old, new)

    def test_no_cloud_only_or_partial_path_or_include(self):
        for value in (self.modern.replace("<device-transfer>" + self.rules + "</device-transfer>", ""),
                      self.modern.replace('path="."', 'path="cache"', 1),
                      self.modern.replace("<exclude", "<include", 1),
                      self.modern.replace("</device-transfer>", self.rules + "</device-transfer>"),
                      self.modern.replace("</device-transfer>", '<exclude domain="unknown" path="."/></device-transfer>')):
            with self.subTest(value=value), self.assertRaises(ValueError):
                verify_rules(self.legacy, value)

    def test_numeric_resource_references_must_match_compiled_names(self):
        ids = resource_ids("  resource 0x7f010001 xml/" + LEGACY + "\n"
                           "  resource 0x7f010002 com.doctorcoach.mobile:xml/" + MODERN + "\n")
        numeric = self.manifest.replace("@xml/" + LEGACY, "@ref/0x7f010001").replace(
            "@xml/" + MODERN, "@0x7f010002")
        verify_manifest(numeric, ids)
        with self.assertRaises(ValueError):
            verify_manifest(numeric.replace("0x7f010002", "0x7f010001"), ids)
        with self.assertRaises(ValueError):
            resource_ids("resource 0x7f010001 xml/" + LEGACY)

    def test_packaged_policy_checks_actual_bound_rules_and_no_qualified_override(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic.apk"
            with zipfile.ZipFile(apk, "w") as z:
                for name in (LEGACY, MODERN):
                    z.writestr("res/xml/" + name + ".xml", b"synthetic binary XML placeholder")
            dump = ("    resource 0x7f010001 xml/" + LEGACY + "\n"
                    "      () (file) res/xml/" + LEGACY + ".xml type=XML\n"
                    "    resource 0x7f010002 xml/" + MODERN + "\n"
                    "      () (file) res/xml/" + MODERN + ".xml type=XML\n")
            with patch.object(subprocess, "run") as run:
                def response(stdout):
                    return subprocess.CompletedProcess([], 0, stdout)
                run.side_effect = [response(dump), response(self.manifest),
                                   response(self.legacy), response(self.modern)]
                verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")
                calls = [call.args[0] for call in run.call_args_list]
                self.assertEqual(calls, [
                    ("synthetic-aapt2", "dump", "resources", str(apk)),
                    ("synthetic-apkanalyzer", "manifest", "print", str(apk)),
                    ("synthetic-apkanalyzer", "resources", "xml", "--file",
                     "/res/xml/" + LEGACY + ".xml", str(apk)),
                    ("synthetic-apkanalyzer", "resources", "xml", "--file",
                     "/res/xml/" + MODERN + ".xml", str(apk)),
                ])
                # A decoded APK rule missing the transfer section must fail.
                run.side_effect = [response(dump), response(self.manifest),
                                   response(self.legacy), response("<data-extraction-rules/>")]
                with self.assertRaises(ValueError):
                    verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")
            with zipfile.ZipFile(apk, "a") as z:
                z.writestr("res/xml-v31/" + MODERN + ".xml", b"synthetic override")
            with patch.object(subprocess, "run") as run, self.assertRaises(ValueError):
                run.side_effect = [response(dump)]
                verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")
            run.assert_called_once()

    def test_optimized_release_resolves_actual_bound_xml_paths(self):
        # Synthetic format from AAPT2's resource-table dump; release resource
        # optimization shortens archive paths without changing resource IDs.
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "synthetic-release.apk"
            with zipfile.ZipFile(apk, "w") as z:
                z.writestr("res/A1.xml", b"synthetic legacy")
                z.writestr("res/z9.xml", b"synthetic modern")
            dump = ("    resource 0x7f010001 xml/" + LEGACY + "\n"
                    "      () (file) res/A1.xml type=XML\n"
                    "    resource 0x7f010002 xml/" + MODERN + "\n"
                    "      () (file) res/z9.xml type=XML\n"
                    "    resource 0x7f010003 xml/other\n"
                    "      (v31) (file) res/other.xml type=XML\n")
            with patch.object(subprocess, "run") as run:
                def response(stdout):
                    return subprocess.CompletedProcess([], 0, stdout)
                run.side_effect = [response(dump), response(self.manifest),
                                   response(self.legacy), response(self.modern)]
                verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")
                self.assertEqual([call.args[0][-2] for call in run.call_args_list[-2:]],
                                 ["/res/A1.xml", "/res/z9.xml"])

                run.side_effect = [response(dump), response(self.manifest),
                                   response(self.legacy), response("<data-extraction-rules/>")]
                with self.assertRaisesRegex(ValueError, "device-transfer"):
                    verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")

                # A second configuration is unsafe even with the same path.
                # Reject aliases, missing default, missing entries, traversal
                # and an archive member duplicated under the resolved name.
                for invalid in (
                    dump.replace("      () (file) res/z9.xml type=XML\n",
                                 "      () (file) res/z9.xml type=XML\n"
                                 "      (v31) (file) res/z9.xml type=XML\n"),
                    dump.replace("() (file) res/z9.xml", "(v31) (file) res/z9.xml"),
                    dump.replace("(file) res/z9.xml type=XML", "@xml/other"),
                    dump.replace("res/z9.xml", "res/missing.xml"),
                    dump.replace("res/z9.xml", "res/A1.xml"),
                    dump.replace("res/z9.xml", "res/../z9.xml"),
                ):
                    with self.subTest(dump=invalid), self.assertRaises(ValueError):
                        run.side_effect = [response(invalid), response(self.manifest),
                                           response(self.legacy), response(self.modern)]
                        verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")
            with zipfile.ZipFile(apk, "a") as z:
                import warnings
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", UserWarning)
                    z.writestr("res/z9.xml", b"duplicate")
            with patch.object(subprocess, "run") as run, self.assertRaises(ValueError):
                run.side_effect = [response(dump), response(self.manifest),
                                   response(self.legacy), response(self.modern)]
                verify_apk(apk, "synthetic-aapt2", "synthetic-apkanalyzer")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    modes.add_parser("test")
    source = modes.add_parser("source")
    source.add_argument("app_main", type=Path)
    apk = modes.add_parser("apk")
    apk.add_argument("apk", type=Path)
    apk.add_argument("--aapt2", required=True)
    apk.add_argument("--apkanalyzer", default="apkanalyzer")
    args = parser.parse_args()
    if args.mode == "test":
        result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(RuleTests))
        return 0 if result.wasSuccessful() else 1
    if args.mode == "source":
        verify_source(args.app_main)
    else:
        verify_apk(args.apk, args.aapt2, args.apkanalyzer)
    print("Android no-backup / no-device-transfer configuration checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
