#!/usr/bin/env python3
"""Isolated real TLS server for the native context HTTP clients.
All inputs are synthetic; no credentials, production URLs or health data.
Only localhost sockets and a temporary CA valid for localhost are used.
"""
import gzip
import hashlib
import re
import http.server
import json
import os
from pathlib import Path
import secrets
import ssl
import subprocess
import sys
import threading
import time

UUID = "11111111-1111-4111-8111-111111111111"
COOKIE = UUID + UUID
PATH = "/api/native-steps/context"
GRANT = "/api/native-steps/grant"
RELEASE = "/api/native-steps/release"
SNAPSHOT = "/api/native-steps/snapshot"
STATUS = "/api/native-steps/status"
SIGNATURE = "b"*128
TOKEN = "dcsteps_" + "c"*64
CONTROL_CASES = (
    "grant_ok", "grant_bad_receipt", "grant_redirect", "grant_cookie_mismatch",
    "grant_wrong_origin", "grant_expired", "grant_set_cookie", "grant_conflict",
    "grant_replay", "grant_revision_changed", "grant_cancel_before",
    "release_ok", "release_bad_receipt", "release_redirect", "release_set_cookie",
    "release_invalid_token", "release_wrong_origin", "release_unauthorized", "release_retry", "release_cleanup_retry", "control_sequence",
)
SNAPSHOT_CASES = (
    "snapshot_ok", "snapshot_retry", "snapshot_wrong_ack", "snapshot_redirect",
    "snapshot_cookie", "snapshot_unauthorized", "snapshot_conflict", "snapshot_rate",
    "snapshot_retry_after", "snapshot_trailing", "snapshot_cancel_early", "snapshot_cancel_active",
    "snapshot_eligibility_denied", "snapshot_eligibility_stale", "snapshot_retry_eligibility_lost",
    "snapshot_retry_dispatch_lost", "snapshot_ack_eligibility_lost",
    "snapshot_lease_ended", "snapshot_lease_probe_ended", "snapshot_lease_wrong_scope", "snapshot_lease_reused", "snapshot_lease_cancel_active",
)
STATUS_CASES = (
    "status_ok", "status_after_ack", "status_wrong_ack", "status_conflict", "status_retry_after",
    "status_redirect", "status_cookie", "status_cancel_early", "status_cancel_active", "status_eligibility_denied",
    "status_lease_cancel_active",
)
CASES = (
    "ok", "max_exact", "redirect_same", "redirect_cross", "unauthorized",
    "conflict", "set_cookie", "wrong_type", "encoding", "oversize_length",
    "oversize_chunked", "malformed", "bad_utf8", "trailing", "nul_trailing",
    "wrong_platform", "stale_cookie", "cancel_early", "cancel_active", "hostname_mismatch",
    *CONTROL_CASES, *SNAPSHOT_CASES, *STATUS_CASES,
)

def prepare(directory):
    directory.mkdir(parents=True, exist_ok=False)
    # Unique CA, no long-lived trust anchor. The signing key never leaves this directory.
    def openssl(*args):
        subprocess.run(["openssl", *args], cwd=directory, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    (directory / "ca.cnf").write_text(
        "[req]\ndistinguished_name=dn\nx509_extensions=ca\nprompt=no\n"
        "[dn]\nCN=DoctorCoach synthetic TLS fixture " + secrets.token_hex(8) + "\n"
        "[ca]\nbasicConstraints=critical,CA:TRUE,pathlen:0\n"
        "keyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\n")
    (directory / "leaf.cnf").write_text(
        "[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=localhost\n"
        "[leaf]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n"
        "extendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost\n"
        "subjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid,issuer\n")
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-config", "ca.cnf", "-keyout", "ca.key", "-out", "ca.pem")
    openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-config", "leaf.cnf",
            "-keyout", "leaf.key", "-out", "leaf.csr")
    openssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
            "-CAcreateserial", "-days", "1", "-extfile", "leaf.cnf",
            "-extensions", "leaf", "-out", "leaf.pem")
    (directory / "ca.key").unlink()  # Cannot sign other certificates afterward.

def run(directory, platform, command):
    assert platform in ("healthkit", "health_connect")
    errors, counts, servers, issue_digests, snapshot_bodies = [], {}, {}, {}, {}
    lock = threading.Lock()
    ssl_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ssl_context.minimum_version = ssl.TLSVersion.TLSv1_2
    ssl_context.load_cert_chain(directory / "leaf.pem", directory / "leaf.key")
    body = json.dumps({
        "ownerId": "synthetic-owner", "platform": platform, "connectionId": UUID,
        "generation": UUID, "version": 1, "revision": 0,
        "consentRevision": "steps-background-v1",
    }, separators=(",", ":")).encode()

    def origin(case):
        # Certificate has only DNS:localhost; using IP must fail hostname validation.
        host = "127.0.0.1" if case == "hostname_mismatch" else "localhost"
        return f"https://{host}:{servers[case].server_port}"

    class Server(http.server.ThreadingHTTPServer):
        daemon_threads = True

    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        def log_message(self, *_):
            pass  # Never log requests, headers, bodies or credentials.
        def do_GET(self):
            self.do_POST()
        def do_POST(self):
            case = self.server.case
            with lock:
                counts[case] += 1
                number = counts[case]
            expected_path = (GRANT if number == 1 else SNAPSHOT if case == "status_after_ack" and number == 2 else STATUS) if case in STATUS_CASES else (
                (GRANT if number == 1 else SNAPSHOT) if case in SNAPSHOT_CASES else (
                (GRANT if number == 1 else RELEASE) if case == "control_sequence" else (
                GRANT if case.startswith("grant_") else RELEASE if case.startswith("release_") else PATH)))
            if case == "sink" or self.path != expected_path or self.command != "POST":
                with lock:
                    errors.append(case + ": redirect or unexpected method/path reached an HTTP handler")
                self.send_error(400)
                return
            try:
                raw = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                parsed = json.loads(raw)
                if expected_path == GRANT:
                    deadline = parsed.get("deadline")
                    digest = parsed.get("tokenHash")
                    body_valid = isinstance(digest,str) and re.fullmatch("[0-9a-f]{64}",digest) is not None and type(deadline) is int and int(time.time()*1000) < deadline <= int(time.time()*1000)+60000 and parsed == {
                        "connectionId": UUID, "generation": UUID, "version": 1, "platform": platform,
                        "tokenHash": digest, "deadline": deadline, "signature": SIGNATURE, "consent": True,
                        "consentRevision": "steps-background-v1"}
                    if (case == "control_sequence" or case in SNAPSHOT_CASES or case in STATUS_CASES) and body_valid:
                        with lock:
                            issue_digests[case] = digest
                elif expected_path == RELEASE:
                    body_valid = parsed == {}
                elif expected_path == STATUS:
                    status_value = "permission-required" if platform == "health_connect" else "no-readable-data"
                    body_valid = parsed == {"revision": 1 if case == "status_after_ack" else 0, "status": status_value} and type(parsed.get("revision")) is int
                elif expected_path == SNAPSHOT:
                    method, provenance = ("healthkit_cumulative", "healthkit:platform-aggregate") if platform == "healthkit" else ("health_connect_aggregate", "health-connect:platform-aggregate")
                    days = parsed.get("days", [])
                    body_valid = (
                        set(parsed) == {"revision", "timezone", "days"} and parsed["revision"] == 1
                        and parsed["timezone"] == "America/North_Dakota/New_Salem" and len(days) == 7
                        and 2048 < len(raw) <= 32768
                        and [d["steps"] for d in days] == [42, 0, None, None, None, None, None]
                        and all(set(d) == {"date", "timezone", "startAt", "endAt", "steps", "observedAt", "partial", "method", "provenance"}
                                and d["timezone"] == parsed["timezone"] and d["method"] == method
                                and d["provenance"] == [provenance] for d in days))
                    with lock:
                        if case in snapshot_bodies:
                            body_valid = body_valid and raw == snapshot_bodies[case]
                        else:
                            snapshot_bodies[case] = raw
                else:
                    body_valid = parsed == {"platform": platform}
                auth = self.headers.get_all("Authorization")
                if (expected_path == RELEASE and case == "control_sequence") or expected_path in (SNAPSHOT, STATUS):
                    with lock:
                        expected_digest = issue_digests.get(case)
                    auth_valid = bool(auth and len(auth)==1 and re.fullmatch(r"Bearer dcsteps_[0-9a-f]{64}",auth[0])
                                      and hashlib.sha256(auth[0][7:].encode()).hexdigest()==expected_digest)
                else:
                    auth_valid = auth == ["Bearer " + TOKEN] if expected_path == RELEASE else not auth
                valid = (
                    (not self.headers.get_all("Cookie") if expected_path in (RELEASE, SNAPSHOT, STATUS) else self.headers.get_all("Cookie") == ["__Host-dc_session=" + COOKIE])
                    and auth_valid
                    and not self.headers.get_all("Proxy-Authorization")
                    and not self.headers.get_all("Origin")
                    and not self.headers.get_all("Referer")
                    and self.headers.get("Accept") == "application/json"
                    and self.headers.get("Accept-Encoding") == "identity"
                    and self.headers.get("Cache-Control") == "no-store"
                    and self.headers.get("Content-Type", "").split(";")[0] == "application/json"
                    and body_valid
                )
            except Exception:
                valid = False
            if not valid:
                with lock:
                    errors.append(case + ": synthetic request did not match exact cookie/header/body contract")
            status, data, headers = 200, body, {"Content-Type": "application/json"}
            if expected_path == GRANT:
                data = json.dumps({"expiresAt": int(time.time()*1000)+300000, "version": 2}, separators=(",", ":")).encode()
                if case == "grant_bad_receipt":
                    data = data[:-1] + b',"version":2}'
                elif case == "grant_redirect":
                    status, headers["Location"] = 307, origin("sink") + GRANT
                elif case in ("grant_set_cookie", "control_sequence"):
                    headers["Set-Cookie"] = "synthetic_poison=never-send; Secure; Path=/"
                elif case == "grant_conflict":
                    status = 409
            elif expected_path == RELEASE:
                data = b'{"revoked":true}'
                if case == "release_bad_receipt":
                    data = b'{"revoked":false}'
                elif case == "release_redirect":
                    status, headers["Location"] = 307, origin("sink") + RELEASE
                elif case == "release_set_cookie":
                    headers["Set-Cookie"] = "synthetic_poison=never-send; Secure; Path=/"
                elif case == "release_unauthorized":
                    status, headers["WWW-Authenticate"] = 401, 'Basic realm="synthetic"'
                elif case == "release_retry" and number == 1:
                    status, data = 503, b'{"error":"unconfirmed"}'
            elif expected_path == STATUS:
                data = b'{"revoked":true}'
                if case == "status_wrong_ack":
                    data = b'{"revoked":false}'
                elif case == "status_conflict":
                    status = 409
                elif case == "status_retry_after":
                    status, headers["Retry-After"] = 503, "0"
                elif case == "status_redirect":
                    status, headers["Location"] = 307, origin("sink") + STATUS
                elif case == "status_cookie":
                    headers["Set-Cookie"] = "synthetic_poison=never-send; Secure; Path=/"
                elif case in ("status_cancel_active", "status_lease_cancel_active"):
                    (directory / ("status-lease-started" if case == "status_lease_cancel_active" else "status-cancel-started")).touch()
                    time.sleep(12)
            elif expected_path == SNAPSHOT:
                data = b'{"revision":1}'
                if case in ("snapshot_retry", "snapshot_retry_eligibility_lost", "snapshot_retry_dispatch_lost", "snapshot_lease_reused") and number == 2:
                    status, data = 503, b'{"error":"synthetic temporary failure"}'
                elif case == "snapshot_wrong_ack":
                    data = b'{"revision":2}'
                elif case == "snapshot_redirect":
                    status, headers["Location"] = 307, origin("sink") + SNAPSHOT
                elif case == "snapshot_cookie":
                    headers["Set-Cookie"] = "synthetic_poison=never-send; Secure; Path=/"
                elif case == "snapshot_unauthorized":
                    status = 401
                elif case == "snapshot_conflict":
                    status = 409
                elif case == "snapshot_rate":
                    status, headers["Retry-After"] = 429, "60"
                elif case == "snapshot_retry_after":
                    status, headers["Retry-After"] = 503, "0"
                elif case == "snapshot_trailing":
                    data += b' '
                elif case in ("snapshot_cancel_active", "snapshot_lease_cancel_active"):
                    (directory / ("snapshot-lease-started" if case == "snapshot_lease_cancel_active" else "snapshot-cancel-started")).touch()
                    time.sleep(12)
            elif case == "max_exact":
                data = body.ljust(2048, b" ")
            elif case == "redirect_same":
                status, headers["Location"] = 307, origin(case) + "/leak"
            elif case == "redirect_cross":
                status, headers["Location"] = 307, origin("sink") + PATH
            elif case == "unauthorized":
                status, headers["WWW-Authenticate"] = 401, 'Basic realm="synthetic"'
            elif case == "conflict":
                status = 409
            elif case == "set_cookie" and number == 1:
                headers["Set-Cookie"] = "synthetic_poison=never-send; Secure; Path=/"
            elif case == "wrong_type":
                headers["Content-Type"] = "text/html"
            elif case == "encoding":
                headers["Content-Encoding"] = "gzip"
                data = gzip.compress(body)
            elif case in ("oversize_length", "oversize_chunked"):
                data = body.ljust(2049, b" ")
            elif case == "malformed":
                data = b'{"ownerId":'
            elif case == "bad_utf8":
                data = body.replace(b"synthetic-owner", b"synthetic-\xffowner")
            elif case == "trailing":
                data = body + b'"trailing"'
            elif case == "nul_trailing":
                data = body + b'\x00"trailing"'
            elif case == "wrong_platform":
                data = body.replace(platform.encode(), b"synthetic-other-platform")
            elif case == "cancel_active":
                (directory / "cancel-started").touch()
                # The client must terminate the pending request BEFORE a response is sent.
                time.sleep(12)
            try:
                self.send_response(status)
                for key, value in headers.items():
                    self.send_header(key, value)
                if case == "oversize_chunked":
                    self.send_header("Transfer-Encoding", "chunked")
                else:
                    self.send_header("Content-Length", str(len(data)))
                self.send_header("Connection", "close")
                self.end_headers()
                if case == "oversize_chunked":
                    for offset in range(0, len(data), 512):
                        chunk = data[offset:offset + 512]
                        self.wfile.write(f"{len(chunk):x}\r\n".encode() + chunk + b"\r\n")
                    self.wfile.write(b"0\r\n\r\n")
                else:
                    self.wfile.write(data)
            except (OSError, ssl.SSLError):
                # In particular, the client closes the socket after rejection/cancel.
                pass

    try:
        for case in (*CASES, "sink"):
            server = Server(("127.0.0.1", 0), Handler)
            server.case = case
            server.socket = ssl_context.wrap_socket(server.socket, server_side=True)
            counts[case], servers[case] = 0, server
            threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        manifest = directory / "origins.txt"
        manifest.write_text("".join(case + "=" + origin(case) + "\n" for case in CASES))
        env = {**os.environ, "DC_STEPS_TLS_ORIGINS": str(manifest), "DC_STEPS_TLS_CANCEL_MARKER": str(directory / "cancel-started"), "DC_STEPS_TLS_SNAPSHOT_CANCEL_MARKER": str(directory / "snapshot-cancel-started"), "DC_STEPS_TLS_STATUS_CANCEL_MARKER": str(directory / "status-cancel-started"),
               "DC_STEPS_TLS_SNAPSHOT_LEASE_MARKER": str(directory / "snapshot-lease-started"),
               "DC_STEPS_TLS_STATUS_LEASE_MARKER": str(directory / "status-lease-started")}
        result = subprocess.run(command, env=env, timeout=240)
        expected = {case: 1 for case in CASES}
        expected.update(set_cookie=2, cancel_early=0, hostname_mismatch=0, sink=0)
        expected.update({case: 2 for case in SNAPSHOT_CASES})
        expected.update(snapshot_retry=3, snapshot_cancel_early=1, snapshot_eligibility_denied=1, snapshot_eligibility_stale=1, snapshot_lease_ended=1, snapshot_lease_probe_ended=1)
        expected.update({case: 2 for case in STATUS_CASES})
        expected.update(status_after_ack=3, status_cancel_early=1, status_eligibility_denied=1)
        expected.update(grant_cookie_mismatch=0, grant_wrong_origin=0, grant_expired=0, grant_revision_changed=0, grant_cancel_before=0, release_invalid_token=0, release_wrong_origin=0, release_retry=2, release_cleanup_retry=2, control_sequence=2)
        with lock:
            for case, number in expected.items():
                if counts[case] != number:
                    errors.append(f"{case}: expected {number} HTTP requests, got {counts[case]}")
        if errors or result.returncode:
            for error in errors:
                print(error, file=sys.stderr)
            raise SystemExit(result.returncode or 1)
        print(f"Synthetic {platform} TLS fixture: {len(CASES)} scenarios; exact request counts and no redirect/auth/cookie leakage verified")
    finally:
        for server in servers.values():
            server.shutdown()
            server.server_close()

if __name__ == "__main__":
    mode, directory, *rest = sys.argv[1:]
    directory = Path(directory).resolve()
    if mode == "prepare" and not rest:
        prepare(directory)
    elif mode == "run" and len(rest) >= 3 and rest[1] == "--":
        run(directory, rest[0], rest[2:])
    else:
        raise SystemExit("usage: context_tls_fixture.py prepare DIR | run DIR PLATFORM -- COMMAND...")
