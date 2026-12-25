import pathlib, sys, plistlib, zipfile, xml.etree.ElementTree as ET
pin = 'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev'
kind, manifest, package = sys.argv[1:]
if kind == 'ios':
    info = plistlib.loads(pathlib.Path(manifest).read_bytes())
    assert info['DoctorCoachOrigin'] == pin
    assert info['CFBundleIdentifier'] == 'com.drtamireilam.doctorcoach.steps'
    for key in ('EnrollmentReview', 'Activation', 'BackgroundActivation'):
        assert info['DoctorCoachSteps'+key] in ('NO', False)
    assert info['NSHealthShareUsageDescription'] and 'NSHealthUpdateUsageDescription' not in info
    assert plistlib.loads(pathlib.Path(package).read_bytes()) == {'com.apple.developer.healthkit': True}
    assert not info.get('UIBackgroundModes')
else:
    assert kind == 'android'
    root = ET.parse(manifest).getroot()
    n = '{http://schemas.android.com/apk/res/android}'
    assert root.attrib['package'] == 'com.doctorcoach.mobile.foregroundpilot'
    health = {p.get(n+'name') for p in root.findall('uses-permission') if '.health.' in p.get(n+'name','')}
    assert health == {'android.permission.health.READ_STEPS'}, health
    assert root.find('application').get(n+'allowBackup') == 'false'
    assert all('StepsWakeJobService' not in p.get(n+'name','') for p in root.iter('service'))
    with zipfile.ZipFile(package) as archive:
        assert any(pin.encode() in archive.read(f) for f in archive.namelist() if f.endswith('.dex'))
print(kind, 'foreground-only pilot verified')
