import os
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import requests

bin_dir, core = [str(Path(arg).resolve()) for arg in sys.argv[1:]]
if socket.if_nameindex() != [(1, "lo")]:
    raise SystemExit(
        "Run in an isolated Linux network namespace with only loopback enabled"
    )
core_token = uuid.uuid4().hex
base = "http://127.0.0.1:8888"
api = base + "/api/v1"
s = requests.Session()
s.trust_env = False
children = []


class Echo(socketserver.BaseRequestHandler):
    def handle(self):
        while data := self.request.recv(65536):
            self.request.sendall(data)


def start(argv, **kwargs):
    env = dict(PATH=os.environ["PATH"], HOME=os.getcwd(), **kwargs)
    p = subprocess.Popen(argv, env=env, stdout=log, stderr=log)
    children.append(p)
    return p


def wait_for(check, seconds=15):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        try:
            if check():
                return
        except (requests.RequestException, OSError):
            pass
        time.sleep(0.15)
    raise RuntimeError("timeout waiting for " + str(check))


def call(path, data=None, expected=200, method=None):
    r = s.request(
        method or ("POST" if data is not None else "GET"),
        api + path,
        json=data,
        timeout=10,
    )
    assert r.status_code == expected, (path, r.status_code, r.text[:240])
    return r.json() if r.content else None


def exact(c, n):
    b = bytearray()
    while len(b) < n:
        x = c.recv(n - len(b))
        if not x:
            raise ConnectionResetError()
        b.extend(x)
    return bytes(b)


def connect(uid, port=12345, size=32):
    c = socket.create_connection(("127.0.0.1", port), timeout=2)
    data = os.urandom(size)
    c.sendall(
        bytes([0])
        + uuid.UUID(uid).bytes
        + bytes([0, 1])
        + (18787).to_bytes(2, "big")
        + bytes([1, 127, 0, 0, 1])
        + data
    )
    assert exact(c, 2) == bytes(2)
    assert exact(c, size) == data
    return c


def denied(uid):
    try:
        connect(uid).close()
    except (ConnectionResetError, BrokenPipeError):
        return
    raise AssertionError("revoked user connected")


def closed(c):
    try:
        assert c.recv(1) == b""
    except ConnectionResetError:
        pass
    c.close()


def run():
    echo = socketserver.ThreadingTCPServer(("127.0.0.1", 18787), Echo)
    echo.daemon_threads = True
    threading.Thread(target=echo.serve_forever, daemon=True).start()
    password = uuid.uuid4().hex
    start(
        [bin_dir + "/didvan-server"],
        DIDVAN_LISTEN="127.0.0.1:8888",
        DIDVAN_INIT_USERNAME="labadmin",
        DIDVAN_INIT_PASSWORD=password,
        DIDVAN_MASTER_KEY=uuid.uuid4().hex,
        DIDVAN_ZURVAN_BIN=core,
        DIDVAN_ZURVAN_TOKEN=core_token,
    )
    wait_for(lambda: s.get("http://127.0.0.1:9090/health", timeout=1).ok)
    login = call("/auth/login", {"username": "labadmin", "password": password})
    s.headers.update({"X-CSRF-Token": login["csrf_token"]})
    ib = call(
        "/inbounds",
        {
            "tag": "test",
            "protocol": "vless",
            "listen": "127.0.0.1",
            "port": 12345,
            "share_host_override": "127.0.0.1",
            "settings_json": "{}",
            "tls_json": "{}",
            "transport_json": "{}",
            "sniff_enabled": False,
            "is_enabled": True,
            "allow_all_users": False,
        },
        201,
    )
    denied(ib["id"])
    req = {
        "username": "labuser",
        "traffic_limit_bytes": 5000001,
        "expire_at": "2035-02-01T04:05:06Z",
        "reset_strategy": "no_reset",
        "ip_limit": 0,
        "inbound_ids": [ib["id"]],
    }
    call("/users", dict(req, inbound_ids=[]), 400)
    user = call("/users", req, 201)
    uid = user["id"]
    assert (
        user["traffic_limit_bytes"] == 5000001 and user["expire_at"] == req["expire_at"]
    )
    call("/users", req, 409)
    sub = base + "/sub/" + user["sub_token"]
    assert s.get(sub).ok
    c = connect(uid)
    updated = call(
        "/users/" + uid,
        {"clear_expiry": True, "traffic_limit_bytes": 5000002},
        method="PUT",
    )
    assert updated["traffic_limit_bytes"] == 5000002 and updated["expire_at"] is None
    c.sendall(b"exact")
    assert exact(c, 5) == b"exact"
    print("PASS create, exact limits, duplicate, deny empty roster")
    auth = {"Authorization": "Bearer " + core_token}
    assert s.get("http://127.0.0.1:9090/connections").status_code == 401
    sessions = s.get("http://127.0.0.1:9090/connections", headers=auth).json()[
        "connections"
    ]
    assert s.delete(
        "http://127.0.0.1:9090/connections/" + str(sessions[0]["id"]), headers=auth
    ).json()["killed"]
    closed(c)
    call("/zurvan/restart", {})
    c = connect(uid)
    print("PASS kill and access after restart")
    peer = call("/users", dict(req, username="peer"), 201)
    other = connect(peer["id"])

    def bulk(a):
        call("/users/bulk", {"ids": [uid], "action": a}, 204)

    bulk("disable")
    closed(c)
    denied(uid)
    assert s.get(sub).status_code == 404
    other.sendall(b"alive")
    assert exact(other, 5) == b"alive"
    other.close()
    call("/zurvan/restart", {})
    denied(uid)
    bulk("enable")
    connect(uid).close()
    print("PASS disable immediately, peer live, disabled after restart, enable")
    call("/zurvan/restart", {})
    c = connect(uid)
    bulk("delete")
    closed(c)
    Path("zurvan.toml").write_text("invalid stale configuration")
    call("/zurvan/restart", {})
    denied(uid)
    connect(peer["id"]).close()
    print("PASS deletion survives restart")
    call("/zurvan/stop", {})
    call("/users", req, 502)
    assert all(u["username"] != "labuser" for u in call("/users"))
    print("PASS unavailable core rejected and no phantom record")
    call("/zurvan/start", {})
    survivor = call("/users", dict(req, username="survivor"), 201)
    remote(peer, survivor)


def remote(peer, survivor):
    key = call(
        "/system/api-keys", {"name": "test-agent", "scope": "provisioning"}, 201
    )["raw_token"]
    node = "edgeA"
    call(
        "/nodes",
        {
            "name": node,
            "address": "192.0.2.1",
            "api_port": 9090,
            "tags": [],
            "country_code": "ZZ",
            "lat": 0,
            "lon": 0,
        },
        201,
    )
    config = call("/agent/sync")["config_toml"].replace(
        "127.0.0.1:9090", "127.0.0.1:19090"
    )
    call("/zurvan/stop", {})
    Path("edge.toml").write_text(config)
    start([core, "run", "-c", "edge.toml"])
    edge = "http://127.0.0.1:19090"
    wait_for(lambda: s.get(edge + "/health", timeout=1).ok)

    def usage():
        return next(
            x["traffic_used_bytes"] for x in call("/users") if x["id"] == peer["id"]
        )

    baseline = usage()
    start(
        [bin_dir + "/didvan-agent"],
        DIDVAN_CONTROLLER_URL=base,
        DIDVAN_NODE_NAME=node,
        DIDVAN_API_KEY=key,
        DIDVAN_ZURVAN_API_URL=edge,
        DIDVAN_ZURVAN_CONFIG="edge.toml",
        DIDVAN_HEARTBEAT_SECS="5",
    )
    wait_for(
        lambda: (
            next(n for n in call("/nodes") if n["name"] == node)["status"] == "online"
        )
    )
    profile = s.get(base + "/sub/" + peer["sub_token"] + "?format=singbox").json()
    assert len([o for o in profile["outbounds"] if o["type"] == "vless"]) == 2
    print("PASS fleet profiles")
    c = connect(peer["id"], size=65536)
    wait_for(lambda: usage() == baseline + 131072)
    print("PASS 65536 bytes each direction on an open remote session")
    c.close()
    snapshot = s.get(edge + "/api/v1/stats/snapshot").json()
    assert snapshot["inbounds"][0]["bytes_up"] == 65536
    report = {"node_name": node, "snapshot": snapshot}
    call("/agent/traffic/snapshot", report, 204)
    s.get(edge + "/api/v1/stats/users?reset=true").raise_for_status()
    assert s.get(edge + "/api/v1/stats/snapshot").json()["users"] == snapshot["users"]
    call("/agent/traffic/snapshot", report, 204)
    assert usage() == baseline + 131072
    print("PASS retries counted once")
    watcher = connect(survivor["id"])
    held = connect(peer["id"])
    call("/users/bulk", {"ids": [peer["id"]], "action": "disable"}, 502)
    wait_for(lambda: peer["username"] not in Path("edge.toml").read_text())
    closed(held)
    watcher.sendall(b"still open")
    assert exact(watcher, 10) == b"still open"
    watcher.close()
    assert "127.0.0.1:19090" in Path("edge.toml").read_text()
    denied(peer["id"])
    print("PASS remote revocation while local core is stopped, peer stays up")


with tempfile.TemporaryDirectory() as work:
    os.chdir(work)
    with open("test.log", "w+") as log:
        try:
            run()
        except BaseException:
            log.seek(0)
            print(log.read()[-1050:])
            raise
        finally:
            for p in reversed(children):
                p.terminate()
                try:
                    p.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    p.kill()
                    p.wait()
