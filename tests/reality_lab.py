import json
import os
import signal
import socket
import subprocess
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import requests


def run(xray, core, panel, api, base, call, start, exact, wait_for, req, soak, token):
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "5",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=DNS:localhost",
            "-keyout",
            "lab.key",
            "-out",
            "lab.crt",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    import socketserver
    import ssl
    import threading

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_3
    ctx.load_cert_chain("lab.crt", "lab.key")
    ctx.set_alpn_protocols(["h2", "http/1.1"])

    class TestTLS(socketserver.BaseRequestHandler):
        def handle(self):
            try:
                self.request.settimeout(8)
                with ctx.wrap_socket(self.request, server_side=True) as sock:
                    sock.recv(16384)
            except OSError:
                pass

    server = socketserver.ThreadingTCPServer(("127.0.0.1", 18443), TestTLS)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def listening(port):
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return True

    wait_for(lambda: listening(18443))
    keys = dict(
        x.split(":", 1)
        for x in subprocess.check_output([core, "keygen", "x25519"], text=True)
        .replace(" ", "")
        .splitlines()
        if ":" in x
    )
    tls = {
        "security": "reality",
        "enabled": True,
        "dest": "127.0.0.1:18443",
        "server_names": ["localhost", "other.invalid"],
        "short_ids": ["aabbccdd"],
        "private_key": keys["x25519_private"],
        "fingerprint": "chrome",
    }
    inbound = {
        "protocol": "vless",
        "tag": "reality",
        "listen": "127.0.0.1",
        "port": 19443,
        "share_address_strategy": "custom",
        "share_host_override": "127.0.0.1",
        "settings_json": "{}",
        "transport_json": "{}",
        "sniff_enabled": False,
        "is_enabled": True,
        "allow_all_users": False,
    }
    for wrong in [
        {"public_key": "other"},
        {"short_ids": ["abc"]},
        {"enabled": False},
        {"server_names": []},
    ]:
        call("/inbounds", dict(inbound, tls_json=json.dumps({**tls, **wrong})), 400)
    ib = call("/inbounds", dict(inbound, tls_json=json.dumps(tls)), 201)
    bot = call(
        "/system/api-keys", {"name": "orders-test", "scope": "provisioning"}, 201
    )["raw_token"]
    listing = requests.get(
        api + "/inbounds", headers={"Authorization": "Bearer " + bot}, timeout=3
    )
    assert listing.ok and keys["x25519_private"] not in listing.text
    user = call(
        "/users",
        dict(
            req, username="reality-test", traffic_limit_bytes=0, inbound_ids=[ib["id"]]
        ),
        201,
    )
    sub = base + "/sub/" + user["sub_token"]

    def profile(fmt):
        result = requests.get(sub, params={"format": fmt}, timeout=3)
        assert result.ok and keys["x25519_private"] not in result.text
        assert keys["x25519_public"] in result.text, fmt
        return result.text

    for fmt in ["singbox", "clash", "zurvan"]:
        profile(fmt)
    uri = urlsplit(profile("raw").strip())
    query = parse_qs(uri.query)
    assert (
        uri.username == user["id"]
        and uri.port == 19443
        and query["security"] == ["reality"]
    )
    assert query["sid"] == tls["short_ids"] and "allowInsecure" not in query
    print("PASS REALITY settings, key isolation, four subscription formats")

    def client(port, sid):
        settings = {
            "serverName": query["sni"][0],
            "fingerprint": query["fp"][0],
            "password": query["pbk"][0],
            "shortId": sid,
        }
        outbound = {
            "protocol": "vless",
            "settings": {
                "address": uri.hostname,
                "port": uri.port,
                "id": uri.username,
                "encryption": "none",
            },
            "streamSettings": {
                "network": "raw",
                "security": "reality",
                "realitySettings": settings,
            },
        }
        config = {
            "log": {"loglevel": "none"},
            "inbounds": [
                {
                    "listen": "127.0.0.1",
                    "port": port,
                    "protocol": "socks",
                    "settings": {"auth": "noauth"},
                }
            ],
            "outbounds": [outbound],
        }
        path = f"client-{port}.json"
        Path(path).write_text(json.dumps(config))
        proc = start(
            [xray, "run", "-c", path], SSL_CERT_FILE=str(Path("lab.crt").resolve())
        )
        wait_for(lambda: listening(port))
        return proc

    def connect(uid, size=32, port=19080):
        assert uid == uri.username
        sock = socket.create_connection(("127.0.0.1", port), timeout=6)
        try:
            sock.sendall(bytes([5, 1, 0]))
            assert exact(sock, 2) == bytes([5, 0])
            sock.sendall(bytes([5, 1, 0, 1, 127, 0, 0, 1]) + (18787).to_bytes(2, "big"))
            if exact(sock, 10)[1] != 0:
                raise ConnectionRefusedError()
            data = os.urandom(size)
            sock.sendall(data)
            assert exact(sock, size) == data
            return sock
        except BaseException:
            sock.close()
            raise

    def must_reject(port):
        try:
            connect(uri.username, port=port).close()
        except OSError:
            return
        raise AssertionError("unexpected data transfer")

    client(19080, query["sid"][0])
    if os.getenv("GOZAR_SOAK_SECONDS"):
        return soak(user, "http://127.0.0.1:9090", token, connect)
    for size in (512, 65536, 262144):
        connect(uri.username, size).close()
        print("PASS Xray REALITY round trip", size)

    def children(pid):
        for task in Path(f"/proc/{pid}/task").iterdir():
            try:
                yield from map(int, (task / "children").read_text().split())
            except FileNotFoundError:
                continue

    workers = [
        pid
        for c in set(children(panel.pid))
        for pid in set(children(c))
        if Path(f"/proc/{pid}/exe").resolve().name == "thehole-reality"
    ]
    assert len(workers) == 1
    os.kill(workers[0], signal.SIGKILL)
    time.sleep(0.25)
    connect(uri.username).close()
    print("PASS REALITY worker recovery")
    wrong = client(19081, "bbaa")
    must_reject(19081)
    wrong.terminate()
    wrong.wait(timeout=4)
    connect(uri.username).close()
    print("PASS REALITY wrong short ID rejected")
    call("/zurvan/restart", {})
    current = connect(uri.username)
    call("/users/bulk", {"ids": [uri.username], "action": "disable"}, 204)
    try:
        current.sendall(b"revoked")
        assert not current.recv(7)
    except (BrokenPipeError, ConnectionResetError):
        pass
    current.close()
    must_reject(19080)
    assert requests.get(sub, timeout=3).status_code == 404
    print("PASS REALITY restart and revocation")
