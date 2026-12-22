## Paired release v0.2.0-rc.1

This candidate targets Linux x86_64 with glibc 2.39 or newer. Use the same version of [Gozar](https://github.com/l8PYGIT/gozar/releases/tag/v0.2.0-rc.1), its agent and [thehole](https://github.com/l8PYGIT/thehole/releases/tag/v0.2.0-rc.1). Download each archive and SHA256SUMS to a separate directory. Verify the archive before extraction. Checksums detect corruption and are unsigned.

```bash
sha256sum --strict -c SHA256SUMS
tar -xzf gozar-v0.2.0-rc.1-linux-x86_64.tar.gz
bash gozar-v0.2.0-rc.1-linux-x86_64/install.sh
```

The installer verifies the extracted files and switches the per-product `current` symlink under `$HOME/.local/opt` or `$PREFIX`. It never starts a service. Archive names use the fork brands. Installed binaries also have legacy aliases. Build from the tagged source on older systems.

## Managed operation

Use one controller writer and one private on-disk SQLite ledger per core. Set `THEHOLE_LEDGER` to an absolute, persistent, writable path on the controller and independently on each remote core. The local child inherits the controller's setting. The generated core API section carries `require_ledger = true`. Without enrollment, a legacy process still uses volatile counters. Never reuse a ledger across nodes or deploy legacy mode for quota enforcement.

Keep core management on a loopback IP with gRPC disabled. Use independent random secrets of at least 32 bytes. Keep files and environments private. On the controller set `DIDVAN_MASTER_KEY`, `DIDVAN_ZURVAN_TOKEN`, `DIDVAN_ZURVAN_BIN` (absolute thehole path), `DIDVAN_LISTEN=127.0.0.1:8443`, `DIDVAN_ZURVAN_API=http://127.0.0.1:9090` and persistent `DIDVAN_DATABASE_URL` and `DIDVAN_ZURVAN_CONFIG`. Bootstrap with `DIDVAN_INIT_USERNAME` and `DIDVAN_INIT_PASSWORD` in a private environment, then remove the bootstrap variables. Use HTTPS for clients, enable `DIDVAN_SECURE_COOKIES` over HTTPS and protect admin access. Only use plaintext test inbounds on loopback.

For a new edge start the core with a private bootstrap configuration containing a loopback REST listener, `api.require_ledger = true`, a unique `api.secret`, and a direct outbound. Keep the controller secret off the edge. Configure the agent with `DIDVAN_CONTROLLER_URL` (HTTPS), `DIDVAN_NODE_NAME`, `DIDVAN_API_KEY`, `DIDVAN_ZURVAN_CONFIG`, `DIDVAN_ZURVAN_API_URL` and the matching local `DIDVAN_ZURVAN_TOKEN`. Use a 15 second heartbeat and the default 60 second policy lifetime. Synchronize clocks. Expired policies deny traffic even when the agent has stopped.

## Accounting and recovery

A core reserves quota in SQLite before forwarding and confirms the accepted bytes after writing. A crash or interrupted write can leave `unsettled` bytes. Those reservations reduce capacity and stay separate from confirmed usage. Reconcile them against independent evidence before making adjustments. A snapshot identifies the ledger by `runtime_id` and each account by UUID and quota epoch. Repeating a snapshot does not duplicate confirmed usage.

Back up the controller database, vault key, configurations and node ledgers together using a consistent SQLite backup or a clean shutdown. Migration 0011 assigns existing users to the local node and records the existing usage baseline. Keep the old binaries and a pre-migration backup. Rollback requires restoring a compatible data set, reconciling intervening usage and waiting for outstanding grants to expire. Replacing a pinned ledger stops renewal. Never delete ledger pins to reset counters.

## Qualification limits

Managed profiles are limited to VLESS. The Xray REALITY interop check did not pass. Gozar rejects REALITY in managed mode. Local TLS/XHTTP checks do not qualify mobile clients, arbitrary transport combinations, production load, public networks or billing. A 72-hour isolated run must complete before a stability decision. Per-user byte quotas are statically split across the assigned nodes. Unused portions stay on their original nodes. Changes reach an offline node only on successful synchronization or lease expiry. IP limits and inbound-wide totals are not strict global concurrency or traffic controls. Avoid selling those guarantees.

## Provisioning API

- Use a separate bearer credential with scope `provisioning`. It can manage users across this controller, read inbounds and check core status. Reserve it for the trusted provisioning service. Keep orders, balances, payments and bot code outside the panel. Scoped credentials cannot start browser sessions.
- Register each edge, bind enabled inbounds with `PUT /api/v1/nodes/{uuid}/inbounds` using an array of inbound UUIDs, then issue a `read_only` key named `edge:<node UUID>` for that node. The four-letter prefix and UUID bind the credential to agent routes. Only share outbound and routing configuration with trusted operators.
- Send `POST /api/v1/users` with username, `inbound_ids`, `traffic_limit_bytes` (zero means unlimited), `reset_strategy`, `ip_limit`, optional `lifetime_seconds`, optional `node_ids` and a stable `operation_id` UUID. Without nodes the allocation is local. Use the same operation ID and payload for retries. A successful replay returns 200 with the same account. A changed payload, deleted original or duplicate username returns 409. Never derive connection credentials from the order ID.
- Use `GET /api/v1/users?username=...` for reconciliation. Use `PUT /api/v1/users/{id}` with an absolute `expire_at` or `clear_expiry` for changes. Rotating a subscription token leaves the VLESS UUID unchanged. A remote assignment is eventually applied. A removal may already be committed when a local core error returns 502. Verify state after a failed request.
