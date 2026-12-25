# Contributing to Gozar

Thank you for contributing to **Gozar** (`گذر`). Every bug report, documentation fix, security improvement, and pull request helps keep the control plane reliable, fast, and clean.

---

## Development Setup

### Prerequisites

- **Rust `1.90+`** (Edition 2024; see `rust-toolchain.toml`)
- **Node.js `22+`** and **`pnpm` `10+`** (build-time only for the embedded web UI)
- **[thehole Core](https://github.com/theholecore/thehole)** (`zurvan` binary on `PATH` or configured via `DIDVAN_ZURVAN_BIN`)

### Running Locally

```bash
git clone https://github.com/theholecore/gozar.git
cd gozar

pnpm --dir web install --frozen-lockfile
pnpm --dir web run build

cargo run -p didvan-server
```

For active frontend iteration with hot module replacement:

```bash
pnpm --dir web dev
```

---

## Code & Design Standards

### Rust Backend (`crates/*`)

- Workspace enforces **Rust Edition 2024** with strict safety lints:
  - `deny(unsafe_code)`
  - `deny(unwrap_used)`
  - `deny(expect_used)`
  - `deny(panic)`
- Handle every error explicitly via `Result` and structured `ApiError` / `DbError` types.
- Keep `didvan-shared` DTOs in sync with TypeScript bindings (`ts-rs` exports run during `cargo test --workspace`).

### Frontend (`web/`)

- Built with **Vite**, **React 19**, **TypeScript**, and **Tailwind CSS v4**, embedded into `didvan-server` via `rust-embed`.
- Follow the design tokens, approved component libraries, and motion rules documented in [DESIGN.md](DESIGN.md) and [AGENTS.md](AGENTS.md):
  - Exact 5-color industrial carbon palette (`#1D1D1D`, `#242424`, `#161616`, `#007BB5`, `#6E6E6E`, `#F08700`, `#FDFDFD`).
  - `Geist` (EN UI), `Vazirmatn` (FA/RTL UI), and `Geist Mono` (`tabular-nums` for numbers, IPs, ports, keys, and logs).
  - Use approved primitives (`@radix-ui/*`, `@base-ui/react`, Apache ECharts, Motion, NumberFlow, Vaul, Sonner) instead of hand-rolled widgets.
  - Keep all source files self-explanatory with clear naming and structure (no comments in source code).

---

## Required Checks Before Opening a PR

Run all three checks locally and confirm zero errors and zero warnings:

```bash
pnpm --dir web run build
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

---

## Pull Request & Commit Guidelines

1. Fork the repository and create a focused branch from `codex/worker-ingress` (or `master` for baseline fixes).
2. Use **Conventional Commits** (`feat(scope): ...`, `fix(scope): ...`, `refactor(scope): ...`, `docs: ...`, `chore: ...`).
3. Keep PRs focused on a single feature, bug fix, or improvement.
4. Add unit or integration tests (`crates/didvan-server/tests/api_flow.rs`) for new endpoints, RBAC rules, or URI generation.
5. For UI changes, verify both desktop and mobile viewports in Persian (RTL) and English (LTR) with zero horizontal overflow.

---

## Reporting Bugs

Open a GitHub issue using the bug report template and include:
- Gozar version (`GET /api/v1/system/version` or commit SHA) and `thehole` version
- OS, architecture, and deployment method (`install.sh`, Docker/RustOps, or source build)
- Minimal reproduction steps and redacted logs

---

## Security Disclosures

Do **not** open public GitHub issues for security vulnerabilities. Report privately via [GitHub Security Advisories](https://github.com/theholecore/gozar/security/advisories/new). See [SECURITY.md](SECURITY.md).

---

## License

By contributing to Gozar, you agree that your contributions are licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** (see [LICENSE](LICENSE)).
