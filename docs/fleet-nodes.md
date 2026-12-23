# Fleet & Nodes

Didvan supports multi-server deployments using the lightweight Rust daemon **`didvan-agent`** alongside a primary `didvan-server` controller.

---

## Node Registry & 3D Fleet Globe

- Register remote edge/exit nodes on the **Nodes** page (`POST /api/v1/nodes`) with name, address, API port, country code, latitude/longitude, and tags (e.g., `EU-Edge`, `US-Exit`).
- The Fleet view plots all registered nodes on an interactive **COBE 3D Globe** with live online/offline status, CPU usage, RAM usage, and active connection counts.

---

## `didvan-agent` Remote Node Daemon

Deploy `didvan-agent` on each remote Linux server running `zurvan` Core:

```bash
DIDVAN_CONTROLLER_URL="https://<panel-host>:<port>/<stealth-path>" \
DIDVAN_NODE_NAME="eu-edge-01" \
DIDVAN_API_KEY="dv_live_<scoped-admin-key>" \
DIDVAN_ZURVAN_API_URL="http://127.0.0.1:9090" \
DIDVAN_ZURVAN_CONFIG="/etc/zurvan/config.toml" \
DIDVAN_HEARTBEAT_SECS=15 \
/usr/local/bin/didvan-agent
```

### What `didvan-agent` Does Every Interval
1. **Local Telemetry:** Queries local Zurvan Core (`GET /health`) for `active_connections` and collects host CPU & RAM usage via `sysinfo`.
2. **Heartbeat (`POST /api/v1/agent/heartbeat`):** Reports live metrics and updates the node's `status = "online"` and `last_seen_at` timestamp on the controller.
3. **Automatic Config Sync (`GET /api/v1/agent/sync`):** Pulls the controller's synthesized `zurvan.toml` and SHA-256 `config_hash`. Whenever the hash changes, `didvan-agent` atomically writes the config to `DIDVAN_ZURVAN_CONFIG` and triggers wait-free reload (`POST /api/v1/reload`) on its local Zurvan Core.

## Weighted traffic

Upgrade TheHole on each managed node, the agents and Gozar before enabling rates or updating the sales catalog. Back up the controller database and all ledgers together. Keep the existing ledger identity and policy chain. Legacy counters and pending reservations start at 1×. A rated grant uses a tag-to-percent map with an empty legacy allowlist, so an older meter cannot accidentally serve a weighted subscription at full price.

A super admin can open **Traffic multipliers** at `/traffic-rates`. The first configured value wins in this order.

1. Subscription (the Gozar user)
2. Inbound
3. Node
4. Default of 1×

Empty means inherit. A value of 1 explicitly overrides a discount. A value of 0 waives the quota charge. Set a separate raw cap to bound free traffic. Quota and raw caps are split across assigned nodes using the existing fleet allocation. Inbounds on the same node spend the same account budget. A disabled or expired account still cannot connect.

The UI accepts 0 to 10 in steps of 0.01. The API accepts integer percentages from 0 to 1000. GET `/api/v1/traffic-rates` returns the three mappings, per-user raw byte counts and raw caps. PUT replaces one target's policy. Include the current raw limit when editing a subscription to retain it. Send null to clear a field.

```json
{"kind":"users","id":"00000000-0000-0000-0000-000000000001","rate_pct":50,"raw_limit":10737418240}
```

A saved change takes effect when the next policy reaches the node. In-flight reservations retain their original price. The meter accumulates hundredths of a byte across uploads and downloads within each account epoch. Node and inbound usage remain physical bytes. User quota and user traffic history use charged bytes. Duplicate cumulative reports advance neither counter.

The sales provider sends a subscription policy with POST `/api/v1/users/rated`. PUT `/api/v1/users/{id}/rated` accepts a future rate and an optional `add_raw_bytes` with a changed total quota or expiry. Retrying the same absolute quota and expiry does not add the raw allowance twice. A traffic reset starts a new accounting epoch for consumed accounts. Keep the rated endpoints restricted to the service owner or super admin.

Run the integration scenario from the repo root inside a network namespace with only loopback active.

```sh
GOZAR_WEIGHTED=1 python3 tests/lifecycle.py target/debug /path/to/zurvan
```
