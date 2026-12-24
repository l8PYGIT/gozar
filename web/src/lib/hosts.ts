import { apiFetch, type InboundRecord } from "./api";

export type Profile = {
  remark: string;
  addresses: string[];
  port: number | null;
  disabled: boolean;
  statuses: string[];
  sni: string[];
  http_hosts: string[];
  path: string;
  security: string;
  fingerprint: string;
  alpn: string[];
  use_sni_as_host: boolean;
  service_name: string;
};
export type Host = {
  id: string;
  inbound_id: string | null;
  legacy_node_id: string | null;
  profile: Profile;
};
export type Catalog = { version: number; hosts: Host[] };
export const hostQuery = {
  queryKey: ["host-catalog"],
  queryFn: () => apiFetch<Catalog>("/hosts"),
};
export function standard(ib: InboundRecord) {
  try {
    const t = JSON.parse(ib.transport_json || "{}");
    return (
      t?.type?.toLowerCase() !== "worker-ws" &&
      !(t?.type === "xhttp" && t.download_settings)
    );
  } catch {
    return false;
  }
}
export function hostId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
}
export const createHost = (inbound_id: string | null): Host => ({
  id: hostId(),
  inbound_id,
  legacy_node_id: null,
  profile: {
    remark: "",
    addresses: [],
    port: null,
    disabled: false,
    statuses: [],
    sni: [],
    http_hosts: [],
    path: "",
    security: "",
    fingerprint: "",
    alpn: [],
    use_sni_as_host: false,
    service_name: "",
  },
});
