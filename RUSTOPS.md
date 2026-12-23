# Gozar on RustOps

Use the matching `codex/worker-ingress` branches on Linux amd64. Keep one replica of each service. The panel owns the administrative database and renews policy on a separate core every ten seconds. The core owns its usage ledger. A new pair starts without a public VPN listener.

## Publish the images

1. Push the matching thehole branch first and wait for **RustOps image** to publish `ghcr.io/l8pygit/thehole:rustops`. The workflow also publishes the commit SHA.
2. For private images, grant the Gozar repository Actions read access to the thehole package. Gozar copies its CLI for validation and key generation. Then push the Gozar branch and wait for `ghcr.io/l8pygit/gozar:rustops`. Rebuild Gozar after incompatible core changes.
3. In RustOps **Credentials & Registries**, configure GHCR read access for private images or reuse a GitHub credential with `read:packages`. Select the credential for both projects. Never place registry credentials in application variables.

## Configure the stack

1. In **Projects & Stacks**, create `vpnforgods` with an isolated per-stack bridge. Import both Git repositories with a saved credential, select the branch above and leave Loopback Port blank. Assign thehole order 10 and gozar order 20. Leave the global shared network off.
2. In **Stack → Env**, set `DIDVAN_ZURVAN_TOKEN` to the output of `openssl rand -hex 32`. Only these two services should join this stack. The management API uses a bearer token over the private bridge.
3. In **gozar → Environment**, set `DIDVAN_MASTER_KEY` to a separate output of the same command, plus `DIDVAN_INIT_USERNAME` and a unique long `DIDVAN_INIT_PASSWORD`. Never reuse the examples. The admin is created on an empty database only. Preserve the master key across releases. RustOps injects `DIDVAN_DATABASE_URL` and mounts /data. The panel runs its own migrations at startup. Plain Compose alone does not provide this volume.
4. The default `DIDVAN_ZURVAN_API=http://thehole:9090` uses private DNS. An optional RustOps override is `http://${{thehole.HOST}}:9090`. Keep thehole's project port blank to prevent automatic domain creation. Attach an HTTPS domain only to gozar. Its secure cookies require TLS at the reverse proxy.
5. Under **Git & Webhook**, choose successful GitHub Actions workflow **RustOps image** with digest pinning. Configure the workflow_run webhook for each project. Preview both with **Dry-Run**, then **Deploy Changed**. Check **Runtime Services & Logs** for both health checks. Use RustOps to restart or stop the core. Local process controls in the panel are disabled.

The panel publishes 127.0.0.1:8443. Its /health returns 503 until the ledger and an active confirmed lease agree. Back up the SQLite volume, the core ledger volume and secrets together. Restore a matching pair with both services stopped. Image rollback does not roll back data. Existing host installations require an explicit offline data migration before first startup.

See the [core guide](https://github.com/l8PYGIT/thehole/blob/codex/worker-ingress/RUSTOPS.md) for data ingress. The optional Worker is deployed separately.

## Local verification

Build the web assets, then run `cargo build --locked -p didvan-server` here and `cargo build --locked -p zurvan-cli` in the sibling thehole checkout. Run `bash tests/rustops.sh` on Linux with unprivileged user namespaces, iproute2, OpenSSL, curl and Python 3. It tests authentication, readiness, loss of core connectivity and restart against temporary databases in an isolated network.
