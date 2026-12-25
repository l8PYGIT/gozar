# Getting Started

**Gozar** (`گذر`) is a self-hosted, single-binary Rust proxy control plane with an embedded **React 19 + TypeScript + Vite** web interface, built natively for **[thehole](https://github.com/theholecore/thehole)**.

Full bilingual documentation is hosted at **[https://theholecore.github.io](https://theholecore.github.io)** ([فارسی](https://theholecore.github.io/fa/)).

---

## Requirements

- **OS:** Linux (`x86_64` / `amd64` or `aarch64` / `arm64`, glibc 2.39+ for official x86_64 release tarballs)
- **Paired Core:** [`thehole` v0.2.0+](https://github.com/theholecore/thehole/releases/tag/v0.2.0) (`zurvan` + `thehole-reality`)
- **Ports:**
  - Panel port (default `8443`, configured via `DIDVAN_LISTEN` or Panel Settings)
  - TCP `80` temporarily open during Let's Encrypt HTTP-01 SSL issuance
  - Ports used by your configured proxy inbounds

---

## 1. Release Archive Installation (Linux x86_64)

Download `gozar-v0.3.0-linux-x86_64.tar.gz` and `SHA256SUMS` from [Gozar Releases](https://github.com/theholecore/gozar/releases/tag/v0.3.0):

```bash
sha256sum --strict -c SHA256SUMS
tar -xzf gozar-v0.3.0-linux-x86_64.tar.gz
bash gozar-v0.3.0-linux-x86_64/install.sh
```

`install.sh` verifies `SHA256SUMS` and atomically installs `gozar` (aliased to `didvan-server`) and `gozar-agent` (aliased to `didvan-agent`) under `${PREFIX:-$HOME/.local/opt}/gozar/current`. See [../RELEASE.md](../RELEASE.md) for managed ledger setup and recovery procedures.

---

## 2. Docker &amp; RustOps Deployment

```bash
git clone https://github.com/theholecore/gozar.git
cd gozar
cp .env.example .env
docker compose up -d
```

Set a strong 32-byte `DIDVAN_MASTER_KEY` and `DIDVAN_ZURVAN_TOKEN` in `.env` before starting in production. Read [../RUSTOPS.md](../RUSTOPS.md) for persistent volume layout, private network pairing with `thehole`, and remote edge fleet setup.

---

## First Login

1. Open your panel URL (e.g., `http://127.0.0.1:8443` or `https://<domain>:<port>/<secret-path>`).
2. Create the initial `SuperAdmin` account on the onboarding screen (or sign in with `DIDVAN_INIT_USERNAME` / `DIDVAN_INIT_PASSWORD`).
3. Navigate to **Inbounds** to configure your first listener, **Routing &amp; Outbounds** to review node-scoped rules, and **Clients** to provision accounts and share `/sub/{token}` or `/portal/{token}` links.
