<p align="center">
  <a href="https://github.com/theholecore/gozar">
    <img src=".github/assets/banner.png" alt="Gozar — Rust Proxy Control Plane" width="100%">
  </a>
</p>

<h1 align="center">گذر · Gozar</h1>

<p align="center">
  <strong>Memory-Safe Rust Proxy Control Plane &amp; Multi-Node Fleet Manager for <a href="https://github.com/theholecore/thehole">thehole</a></strong>
</p>

<p align="center">
  <a href="https://github.com/theholecore/gozar/releases/tag/v0.3.0">
    <img src="https://img.shields.io/github/v/release/theholecore/gozar?style=flat-square&color=007BB5&label=release" alt="Latest Release">
  </a>
  <a href="https://github.com/theholecore/gozar/actions/workflows/rustops.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/theholecore/gozar/rustops.yml?branch=master&style=flat-square&label=ci" alt="RustOps CI">
  </a>
  <a href="https://theholecore.github.io">
    <img src="https://img.shields.io/badge/docs-theholecore.github.io-007BB5?style=flat-square" alt="Official Documentation">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/github/license/theholecore/gozar?style=flat-square&color=6E6E6E" alt="AGPL-3.0 License">
  </a>
  <a href="https://www.rust-lang.org">
    <img src="https://img.shields.io/badge/rust-edition%202024-F08700?style=flat-square&logo=rust&logoColor=white" alt="Rust Edition 2024">
  </a>
  <a href="https://github.com/theholecore/thehole">
    <img src="https://img.shields.io/badge/core-thehole%20v0.2.0-007BB5?style=flat-square" alt="Paired Core">
  </a>
  <a href="https://github.com/theholecore/gozar/stargazers">
    <img src="https://img.shields.io/github/stars/theholecore/gozar?style=flat-square&color=6E6E6E" alt="GitHub Stars">
  </a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README-fa.md">فارسی</a> · <a href="https://theholecore.github.io">Website &amp; Docs</a> · <a href="https://github.com/theholecore/gozar/releases">Releases</a>
</p>

<p align="center">
  <img src=".github/assets/showcase.png" alt="Gozar Interface Showcase — Routing, Clients, Persian RTL Portal &amp; Login" width="920">
</p>

---

## Table of Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Key Features](#key-features)
- [Quick Start](#quick-start)
- [Split-IP in the development build](#split-ip-in-the-development-build)
- [Paired Core Compatibility](#paired-core-compatibility)
- [Build and Verify](#build-and-verify)
- [Documentation &amp; Roadmap](#documentation--roadmap)
- [Security &amp; Contributing](#security--contributing)
- [License &amp; Attribution](#license--attribution)

---

## Overview

**Gozar** (`گذر`) is a self-hosted, memory-safe control plane built in **Rust** (`axum`, `tokio`, `sqlx` SQLite WAL) with an embedded **React 19 + TypeScript + Vite** web interface. It manages users, traffic quotas, multi-node edge fleets, unified routing/outbounds, hosts, subscriptions, and Cloudflare Worker WSS relays on top of the paired [**thehole**](https://github.com/theholecore/thehole) proxy core.

> **Design Boundary:** Gozar strictly focuses on access control, fleet orchestration, routing, and accounting. Sales, billing, balances, payment processing, and shop bots belong in an external service consuming the scoped Provisioning API.

---

## Screenshots

<details>
<summary>View full-size interface screenshots</summary>

| Unified Ledger Routing &amp; Outbounds | Clients &amp; Quotas |
| :---: | :---: |
| <img src=".github/assets/screenshot-routing.png" alt="Routing &amp; Outbounds" width="460"> | <img src=".github/assets/screenshot-users.png" alt="Clients &amp; Quotas" width="460"> |
| **Persian (RTL) Public Portal** | **Passkey &amp; Operator Login** |
| <img src=".github/assets/screenshot-portal-fa.png" alt="Persian RTL Public Portal" width="460"> | <img src=".github/assets/screenshot-login.png" alt="Login Screen" width="460"> |

</details>

---

## Architecture

```mermaid
flowchart LR
    U["Client Apps / Portal"] -->|"HTTPS /sub &amp; /portal"| P["Gozar Control Plane"]
    U -->|"WSS / XHTTP / REALITY"| E["Edge Nodes (thehole + gozar-agent)"]
    CF["Cloudflare Worker (optional WSS)"] -->|"Origin TLS + Header Auth"| E
    P <-->|"Lease Sync &amp; Ledger Snapshots"| E
    P --- DB[("SQLite WAL + AES-256-GCM Vault")]
    E --- LD[("THEHOLE_LEDGER (SQLite)")]
```

---

## Key Features

### Fleet, Accounting &amp; Resilience
- **Managed SQLite Ledger (`THEHOLE_LEDGER`):** Crash-safe, time-limited authorization leases with atomic reservation, confirmation, unsettled-byte tracking, and policy chain validation.
- **Multi-Node Edge Fleet:** Remote `gozar-agent` with source-IP/CIDR pinning (`allowed_ips_json` + `agent.ip_rejected` audit), in-card `edge:<node_id>` key lifecycle with 1-click rotation, and offline fail-closed lease expiration.
- **Staged Rollouts &amp; Route Probes:** Safe rollout reviews, route health checks, and cooldown-protected alert dispatching (`node_offline`, `node_quota`, `user_expired`, `user_limited`, `admin_login_failed`).

### Unified Routing, Outbounds &amp; Protocols
- **Ledger Routing &amp; Outbounds (Node-Scoped):** Explicit node-scope selection (`All Nodes` or specific nodes), inbound multi-select, visual rule builder without raw JSON blobs, 1-click presets, and URI import (`vless://`, `hy2://`).
- **20+ Protocols via `thehole`:** VLESS (REALITY worker, Post-Quantum `mlkem768x25519plus`, XHTTP &amp; Split-IP `download_settings`), VMess, Trojan, Shadowsocks 2022, Hysteria 1/2 (Salamander &amp; port hopping), TUIC v5, AnyTLS, Naive, ShadowTLS, WireGuard, MASQUE, DNS Tunnels, and FinalMask.
- **Optional Cloudflare Worker Ingress:** Built-in Worker lifecycle management over WSS (`worker/README.md`) with a single fixed HTTPS origin and shared relay secret.

### Users, Hosts &amp; Subscriptions
- **User Lifecycle:** Notes (CRUD, search, backup/restore), 4-tab details modal (`Subscription &amp; QR`, `Devices (HWID)`, `Fetch History`, `Traffic Chart` `24h`/`7d`/`30d` with automatic >35d pruning), multi-filter toolbar, and formula-safe CSV/JSON export.
- **Hosts &amp; Multi-Format Subscriptions:** Per-host Mux and TLS Fragment overrides (`xray`, `singbox`, VLESS URIs), drag-and-drop priority reorder, multi-format subscription preview debugger, and bilingual FA/EN RTL public portal with 8 client deep links.

### Security &amp; Operator Experience
- **Hardened Auth:** Argon2id passwords, Passkey/WebAuthn + TOTP 2FA, CSRF tokens, RBAC (`super_admin` / `reseller` / `read_only` / scoped `provisioning` API keys), and AES-256-GCM secret vault.
- **Offline Embedded UI:** Bundled Monaco config IDE (`worker-src 'self' blob:` CSP), bilingual Persian (RTL) and English (LTR) interface, and code-split Vite bundle embedded directly in the Rust binary via `rust-embed`.

---

## Quick Start

### 1. Download Release Archive (Linux x86_64)

Download `gozar-v0.3.0-linux-x86_64.tar.gz` and `SHA256SUMS` from [**Releases**](https://github.com/theholecore/gozar/releases/tag/v0.3.0) (requires glibc 2.39+):

```bash
sha256sum --strict -c SHA256SUMS
tar -xzf gozar-v0.3.0-linux-x86_64.tar.gz
bash gozar-v0.3.0-linux-x86_64/install.sh
```

Read [RELEASE.md](RELEASE.md) for managed ledger setup, recovery procedures, and current qualification limits.

### 2. Docker / RustOps Deployment

```bash
cp .env.example .env
# Edit .env with strong 32-byte DIDVAN_MASTER_KEY and DIDVAN_ZURVAN_TOKEN
docker compose up -d
```

See [RUSTOPS.md](RUSTOPS.md) for the complete container stack, persistent volume, reverse-proxy, and remote edge deployment guide.

---

## Split-IP in the development build

Two managed nodes can use independent ports, paths, hosts, TLS or REALITY identities, XMUX and padding. See the [setup and local checks](docs/split-ip.md) or [Persian guide](docs/split-ip-fa.md). Upgrade Gozar, both agents and both cores together. These additions are unreleased and outside the version table below.

## Paired Core Compatibility

| Gozar Release | Branch | Compatible `thehole` Core | Notes |
| :--- | :--- | :--- | :--- |
| [`v0.3.0`](https://github.com/theholecore/gozar/releases/tag/v0.3.0) | `master` | [`v0.2.0`](https://github.com/theholecore/thehole/releases/tag/v0.2.0) | Node-scoped Ledger Routing &amp; Outbounds, hosts Mux/Fragment, multi-format preview, and optional Cloudflare Worker WSS ingress. |
| [`v0.2.0`](https://github.com/theholecore/gozar/releases/tag/v0.2.0) | `master` | [`v0.2.0`](https://github.com/theholecore/thehole/releases/tag/v0.2.0) | Baseline paired release with REALITY worker and managed SQLite ledger. |

> **Qualification Scope:** Managed edge leases currently support VLESS. The isolated reference test qualifies VLESS over raw TCP with REALITY and Xray `26.12.22`. Check [RELEASE.md](RELEASE.md) for full details.

---

## Build and Verify

```bash
export CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=8
pnpm --dir web install --frozen-lockfile
pnpm --dir web run build
cargo build --workspace --locked --release
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
bash packaging/package-release.sh
```

Run the paired loopback lifecycle test with sibling checkouts (`gozar` and `thehole`):

```bash
unshare --user --map-root-user --net bash -c \
  'ip link set lo up && python3 -u tests/lifecycle.py target/release ../thehole/target/release/zurvan'
```

See [tests/lifecycle.py](tests/lifecycle.py) for `GOZAR_SOAK_SECONDS`, `GOZAR_SOAK_EDGE`, `GOZAR_XRAY`, `GOZAR_RECOVERY`, and `GOZAR_ISOLATION` flags.

---

## Documentation &amp; Roadmap

Full bilingual documentation and interactive guides are hosted at **[https://theholecore.github.io](https://theholecore.github.io)** ([فارسی](https://theholecore.github.io/fa/)).

| Document | Description |
| :--- | :--- |
| [theholecore.github.io](https://theholecore.github.io) | Official homepage and bilingual (English / Persian RTL) documentation portal |
| [docs/getting-started.md](docs/getting-started.md) | Release archive installation, Docker/RustOps setup, CLI, and first login |
| [docs/roadmap/README.md](docs/roadmap/README.md) | Engineering roadmap (Waves 0–3: Hardening, Xray v26/SRR/QC, Smart IP Limit/Fleet/Agent, `thehole` upgrades) |
| [RUSTOPS.md](RUSTOPS.md) | Image builds, private networking, persistent storage, and remote edge fleet |
| [RELEASE.md](RELEASE.md) | Managed ledger setup, accounting recovery, REALITY worker, and qualification limits |
| [docs/system-architecture.md](docs/system-architecture.md) | Workspace crates, embedded UI, and `thehole` control-plane integration |
| [docs/fleet-nodes.md](docs/fleet-nodes.md) | Multi-node edge fleet (`gozar-agent`) and weighted traffic multipliers |
| [docs/routing-dns.md](docs/routing-dns.md) | Unified Ledger Routing &amp; Outbounds, `.zrs` rule-sets, and Split-DNS / FakeIP |
| [docs/inbound-protocols.md](docs/inbound-protocols.md) | Supported protocols, transports, TLS/REALITY, and 6-tab Inbound Editor |
| [docs/subscription-engine.md](docs/subscription-engine.md) | Share URI generation, multi-format `/sub/{token}`, and `/portal/{token}` |
| [docs/user-management.md](docs/user-management.md) | Client lifecycle states, multi-protocol credentials, and accounting rollups |
| [docs/split-ip.md](docs/split-ip.md) | Split-IP with XHTTP, TLS, or REALITY |
| [worker/README.md](worker/README.md) | Optional Cloudflare Worker over WSS deployment and security boundaries |
| [docs/api-reference.md](docs/api-reference.md) | REST API and Provisioning API guide |
| [docs/configuration-env.md](docs/configuration-env.md) | Environment variables reference |
| [docs/security-auth.md](docs/security-auth.md) | Authentication, RBAC, Passkeys, TOTP, and `nftables` firewall |
| [docs/operations-backups.md](docs/operations-backups.md) | Diagnostics, encrypted AES-256-GCM backups, panel migration, and metrics |

---

## Security &amp; Contributing

- **Security Vulnerabilities:** Do not open public issues. Report privately via [GitHub Security Advisories](https://github.com/theholecore/gozar/security/advisories/new). See [SECURITY.md](SECURITY.md).
- **Contributing:** Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening a pull request.

---

## License &amp; Attribution

Licensed under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)).

Gozar is a public fork of [Didvan](https://github.com/Zurvan-Core/Didvan) maintained for [thehole](https://github.com/theholecore/thehole), modified under AGPL-3.0.
