# Configuration & Environment

Gozar (`gozar` / `didvan-server`) and its edge daemon (`gozar-agent` / `didvan-agent`) are configured through environment variables or matching CLI flags. For backward compatibility with existing deployments, `DIDVAN_*` environment variable names remain supported alongside `GOZAR_*` runtime flags.

---

## `gozar` (`didvan-server`) Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DIDVAN_LISTEN` | `0.0.0.0:8443` | TCP bind address and port for the panel server |
| `DIDVAN_DATABASE_URL` | `sqlite://didvan.db` | SQLite database URL (installer sets `sqlite:///var/lib/didvan/didvan.db`) |
| `DIDVAN_MASTER_KEY` | *(required in prod)* | Master secret for Argon2id + AES-256-GCM `SecretVault` encryption |
| `DIDVAN_PANEL_PATH` | `/` | Stealth URL prefix (e.g., `/dc06exnc33`) |
| `DIDVAN_TLS_CERT` | *(unset)* | Path to PEM fullchain certificate (e.g., `/etc/didvan/certs/panel.crt`) |
| `DIDVAN_TLS_KEY` | *(unset)* | Path to PEM private key (e.g., `/etc/didvan/certs/panel.key`) |
| `DIDVAN_TLS_HOST` | *(unset)* | Public server IPv4 or domain used for HTTPS URLs and Share URI fallback |
| `DIDVAN_SECURE_COOKIES` | `false` | Set `Secure` flag on session cookies (`true` when HTTPS is enabled) |
| `DIDVAN_IP_ALLOWLIST` | *(unset)* | Comma-separated list of IP addresses allowed to access the panel |
| `DIDVAN_ZURVAN_BIN` | `zurvan` | Path to the `thehole` (`zurvan`) Core binary (`/usr/local/bin/zurvan`) |
| `DIDVAN_ZURVAN_CONFIG` | `./zurvan.toml` | Path to managed core config (`/etc/zurvan/config.toml` or `/data/zurvan.toml`) |
| `DIDVAN_ZURVAN_API` | `http://127.0.0.1:9090` | Local `thehole` REST Control Plane URL |
| `DIDVAN_ZURVAN_TOKEN` | *(unset)* | Bearer secret for `thehole` REST API (32+ bytes required in managed mode) |

---

## `gozar-agent` (`didvan-agent`) Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DIDVAN_CONTROLLER_URL` | `http://127.0.0.1:8443` | Primary Gozar controller URL (including stealth path if configured) |
| `DIDVAN_NODE_NAME` | `edge-node` | Unique node name matching the Fleet registry |
| `DIDVAN_API_KEY` | *(unset)* | Scoped `dv_live_...` admin API key for heartbeat & config sync |
| `DIDVAN_ZURVAN_API_URL` | `http://127.0.0.1:9090` | Local Zurvan Core API URL on the edge node |
| `DIDVAN_ZURVAN_CONFIG` | `./zurvan.toml` | Path where synced `zurvan.toml` is written atomically |
| `DIDVAN_HEARTBEAT_SECS` | `15` | Heartbeat & config-sync polling interval in seconds (minimum `5`) |

---

## Standard Server File Layout

| Path | Purpose |
| :--- | :--- |
| `/usr/local/bin/didvan-server` | Main single-binary Gozar control plane + embedded UI (`gozar` alias in release tarballs) |
| `/usr/local/bin/didvan-agent` | Edge node sync & heartbeat daemon (`gozar-agent` alias in release tarballs) |
| `/usr/local/bin/didvan` | Management CLI (`status`, `start`, `stop`, `restart`, `logs`, `reset-password`) |
| `/usr/local/bin/zurvan` | `thehole` proxy core binary |
| `/usr/local/bin/thehole-reality` | Isolated XTLS REALITY worker paired with `thehole` |
| `/etc/didvan/didvan.env` | Environment configuration loaded by systemd |
| `/etc/didvan/certs/panel.crt` | Panel & default TLS inbound Let's Encrypt fullchain certificate |
| `/etc/didvan/certs/panel.key` | Panel & default TLS inbound private key (`chmod 600`) |
| `/etc/zurvan/config.toml` | Canonical Zurvan Core configuration synthesized by Didvan |
| `/var/lib/didvan/didvan.db` | SQLite WAL database |
| `/etc/systemd/system/didvan.service` | Systemd unit file |
