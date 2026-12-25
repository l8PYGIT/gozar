# Operations & Backups

Gozar includes built-in diagnostics, live connection inspection, encrypted backups, multi-channel notifications, panel migration, and Prometheus metrics.

---

## Live Diagnostics & Connection Inspector

Available on the **thehole** diagnostics page (`/zurvan`):
- **Live Active Connections (`GET /api/v1/zurvan/connections`):** Real-time table of active proxy sessions (Session ID, Inbound, Destination, Upload/Download bytes) with 1-click **Kill** (`DELETE /api/v1/zurvan/sessions/{id}`).
- **Host Doctor (`GET /api/v1/zurvan/doctor`):** Runs `zurvan doctor` to inspect kernel capabilities (`splice`, `kTLS`, `io_uring`, BBR, IPv6, hardware crypto).
- **Credential Workshop (`POST /api/v1/zurvan/keygen/structured`):** Generates UUIDs, REALITY X25519 keypairs + Short IDs, VLESS `mlkem768x25519plus` decryption/encryption pairs, WireGuard keypairs, SS-2022 PSKs, and DNSTT Noise keys.
- **REALITY Prober (`POST /api/v1/zurvan/reality-check`):** Tests candidate camouflage targets for TLS 1.3, H2, and X25519 compatibility.

---

## Encrypted Backups & Restore

- **Manual Snapshots (`POST /api/v1/system/backups`):** Exports inbounds, outbounds, routing rules, users, nodes, and plan presets into an **AES-256-GCM encrypted** `.enc.json` bundle with SHA-256 checksum.
- **Automated Schedule (`GET/PUT /api/v1/system/backups/schedule`):** Background scheduler writes periodic encrypted snapshots to `local_dir` with automatic retention pruning (`retention_count`), plus optional HTTP `PUT` upload to configured S3-compatible object storage (`s3_endpoint` + `s3_bucket`).
- **Restore (`POST /api/v1/system/backups/restore`):** Decrypts and restores a backup bundle cleanly into SQLite.

---

## Legacy Panel Migration

Import existing users and inbounds from **3x-ui**, **s-ui**, or **Marzban** exports via `POST /api/v1/system/migrate` (accessible on the **System** page).

---

## Notification Channels

Configure alert channels on the **Operations** page (`/api/v1/notifications`) with built-in test dispatch (`POST /api/v1/notifications/{id}/test`):
- **`discord`:** Discord Incoming Webhook (`{ "webhook_url": "..." }`)
- **`telegram`:** Telegram Bot API `sendMessage` (`{ "bot_token": "...", "chat_id": "..." }`)
- **`slack`:** Slack Incoming Webhook (`{ "webhook_url": "..." }`)
- **`smtp` / `email`:** Email relay webhook (`{ "relay_url": "...", "to": "..." }`)
- **`webhook`:** Generic JSON webhook (`{ "url": "..." }`)

All outbound webhook URLs are validated against SSRF (blocking loopback, private RFC1918, link-local, and `.local`/`.internal` targets).

---

## Observability & Prometheus Metrics

- **1-Second WebSocket Telemetry (`/api/v1/ws`):** Streams host CPU, RAM, swap, load average, NIC Tx/Rx throughput, open FDs, Zurvan active connections, generation ID, logs, and alerts.
- **24-Hour Traffic Rollups (`GET /api/v1/traffic/rollups`):** Historical hourly and daily bandwidth buckets displayed on the Overview dashboard.
- **Prometheus Endpoint (`GET /metrics`):** Exports `didvan_host_cpu_percent`, `didvan_host_memory_used_bytes`, `didvan_users_total`, `didvan_inbounds_total`, `didvan_nodes_online`, and `didvan_active_bans`.
