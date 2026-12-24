# XHTTP Split-IP

A client opens upload and download HTTP/2 connections to two addresses. The XHTTP session ID joins them in one TheHole inbound. One VLESS identity, rate policy and quota cover both directions. Each connection carries normal bidirectional TLS, HTTP and TCP control traffic. This feature separates application payload paths. Its performance and availability depend on both network paths.

## Configure a pair

1. Route two distinct IPs of the same family to the same TheHole process and inbound port. Listen on `0.0.0.0` for IPv4 or `::` for IPv6. Restrict ingress to the intended service addresses and port.
2. In Gozar create a VLESS inbound, choose XHTTP, enable **Split-IP** and supply **Upload IP** and **Download IP**. Select `stream-up` for a continuous POST or `packet-up` for sequenced POSTs. Set one path such as `/lab`. Keep flow, encryption and decryption at `none`.
3. Configure verified TLS with explicit certificate and key paths readable by the core and h2 first in ALPN, or configure REALITY with its normal key pair, destination, server names and short IDs. **Download SNI** defaults to the first server name. If different, include it in the certificate SANs or the REALITY server names as appropriate.
4. Assign the inbound and the user to the serving node. In OstaVPN choose the single **Split-IP** entry in the plan or template. Existing node, inbound and subscription weights apply once to each accounted byte.

The API uses `share_address_strategy = custom` and `share_host_override` for the upload address. The decoded `transport_json` for upload IP `192.0.2.10` can look like this.

```json
{
  "type": "xhttp",
  "mode": "stream-up",
  "path": "/lab",
  "download_settings": { "server": "192.0.2.11", "server_name": "service.example.org" }
}
```

## Delivery and failure handling

- Use the portal's Xray Split-IP JSON or TheHole TOML. The Xray export contains only paired profiles. For multiple profiles select one object from the returned array before running the Xray CLI. Raw and Base64 VLESS links require a client that preserves `extra.downloadSettings`. Importers that discard it can silently lose the split.
- Clash and sing-box exports omit split routes and return HTTP 406 for a split-only subscription. The provisioning API marks a pair with `split_ip` and omits the private server configuration.
- On the stock [RustOps edge](../RUSTOPS.md#remote-edges) forward both public TCP endpoints on port 18443 to the same loopback listener at `127.0.0.1:18443`. Preserve the original TLS stream. Keep management ports private. Use a separate inbound with its own address pair and available port for each independent edge. Adapt the edge port mapping and readiness check if the port changes.
- Both legs require the same live session registry. Independent load balancing across processes breaks pairing. Losing either leg requires a new session. Publish a second complete pair for failover. A single address pair does not migrate an open connection to another process.

## Isolated verification

Build the debug server, agent and matching core first. Set `GOZAR_XRAY` and `CORE` to absolute executable paths. The lab uses Linux network namespaces, loopback, OpenSSL and Python 3.11+ with requests. Repeat with `export GOZAR_SPLIT_IPV6=1` to test two IPv6 loopback interface addresses.

```bash
export GOZAR_XRAY CORE
for mode in stream-up packet-up; do
  for tls in "" 1; do
    GOZAR_SPLIT="$mode" GOZAR_SPLIT_TLS="$tls" unshare -Urn bash -ec '
      ip link set lo up
      python3 -B tests/lifecycle.py target/debug "$CORE"
    ' || exit 1
  done
done
```

The lab checks single and dual addresses, invalid settings, an unavailable download endpoint, concurrent transfers, payload integrity, exact per-user accounting and revocation. Set `GOZAR_OSTA_LAB` and `GOZAR_OSTA_PYTHON` to the OstaVPN test checkout and its Python interpreter for sales integration. The TLS lab generates a temporary test CA. Keep its trust scoped to the lab.
