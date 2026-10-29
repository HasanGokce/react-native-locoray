#!/usr/bin/env python3
"""Sign a locally built demo with a dedicated private key; never print credentials."""
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import subprocess

root = Path(__file__).resolve().parent.parent
sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
if not sdk:
    raise SystemExit('Set ANDROID_HOME to your Android SDK directory.')
build_tools = sorted((Path(sdk) / 'build-tools').iterdir(), key=lambda item: tuple(int(v) if v.isdigit() else 0 for v in item.name.split('.')))[-1]
keytool = Path(os.environ['JAVA_HOME']) / 'bin/keytool' if os.environ.get('JAVA_HOME') else shutil.which('keytool')
if not keytool:
    raise SystemExit('Install a JDK / set JAVA_HOME first.')
folder = root / '.local-signing'
folder.mkdir(exist_ok=True)
folder.chmod(0o700)
password = folder / 'password'
keystore = folder / 'locoray-demo.jks'
if not keystore.exists():
    password.write_text(secrets.token_urlsafe(32) + '\n')
    password.chmod(0o600)
    subprocess.run([str(keytool), '-genkeypair', '-keystore', str(keystore), '-storepass:file', str(password), '-alias', 'locoray-demo', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '3650', '-dname', 'CN=Locoray Demo, OU=Open Source, O=Yono', '-noprompt'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    keystore.chmod(0o600)
source = root / 'examples/demo/android/app/build/outputs/apk/release/app-release.apk'
if not source.exists():
    raise SystemExit('Build the release APK first: scripts/build-demo-android.sh')
output = root / 'artifacts'
output.mkdir(exist_ok=True)
apk = output / 'locoray-demo.apk'
subprocess.run([str(build_tools / 'apksigner'), 'sign', '--ks', str(keystore), '--ks-key-alias', 'locoray-demo', '--ks-pass', 'file:' + str(password), '--out', str(apk), str(source)], check=True)
subprocess.run([str(build_tools / 'apksigner'), 'verify', '--verbose', str(apk)], check=True)
checksum = hashlib.sha256(apk.read_bytes()).hexdigest()
(output / 'SHA256SUMS').write_text(f'{checksum}  {apk.name}\n')
print(f'Signed demo: {apk}\nSHA-256: {checksum}')
