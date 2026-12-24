use crate::{auth::AuthContext, error::ApiError, state::AppState};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use didvan_db::hosts::{Catalog, Endpoint, Host, Profile};
use didvan_shared::{AdminRole, InboundRecord};
use serde::Deserialize;
use uuid::Uuid;

pub fn valid_address(value: &str) -> bool {
    value.parse::<std::net::IpAddr>().is_ok()
        || (value.len() <= 253
            && value.split('.').all(|label| {
                (1..=63).contains(&label.len())
                    && !label.starts_with('-')
                    && !label.ends_with('-')
                    && label
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
            }))
}

fn supported(ib: &InboundRecord) -> bool {
    !crate::share_uri::is_split(&ib.transport_json)
        && !serde_json::from_str::<serde_json::Value>(&ib.transport_json).is_ok_and(|tr| {
            tr["type"]
                .as_str()
                .is_some_and(|v| v.eq_ignore_ascii_case("worker-ws"))
        })
}

use didvan_shared::SubscriptionProfile;
use rand::seq::SliceRandom;
use serde_json::{Value, json};
use std::collections::HashSet;

pub async fn list(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Catalog>, ApiError> {
    auth.require_role(AdminRole::SuperAdmin)?;
    Ok(Json(state.db.host_catalog().await?))
}

fn clean(v: &str) -> bool {
    v.len() <= 512 && !v.chars().any(char::is_control)
}
fn valid(p: &Profile) -> bool {
    !p.remark.trim().is_empty()
        && clean(&p.remark)
        && p.port != Some(0)
        && !p.addresses.is_empty()
        && [&p.addresses, &p.sni, &p.http_hosts]
            .iter()
            .all(|items| items.len() <= 64 && items.iter().all(|v| valid_address(v)))
        && p.statuses.iter().all(|s| {
            matches!(
                s.as_str(),
                "active" | "on_hold" | "disabled" | "expired" | "limited"
            )
        })
        && matches!(p.security.as_str(), "" | "tls" | "none")
        && p.alpn
            .iter()
            .all(|s| matches!(s.as_str(), "h3" | "h2" | "http/1.1"))
        && p.fingerprint.len() <= 32
        && p.fingerprint
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        && clean(&p.path)
        && (p.path.is_empty() || p.path.starts_with('/'))
        && clean(&p.service_name)
}

pub async fn save(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(catalog): Json<Catalog>,
) -> Result<Json<Catalog>, ApiError> {
    auth.require_role(AdminRole::SuperAdmin)?;
    let _lock = state.config_lock.lock().await;
    let old = state.db.host_catalog().await?;
    if old.version != catalog.version {
        return Err(conflict());
    }
    let mut ids = HashSet::new();
    let inbounds = state.db.list_inbounds().await?;
    for host in &catalog.hosts {
        if !ids.insert(host.id) {
            return Err(ApiError::BadRequest("Duplicate host ID".into()));
        }
        let prior = old.hosts.iter().find(|h| h.id == host.id);
        if prior == Some(host) {
            continue;
        }
        if host.legacy_node_id.is_some()
            && host.legacy_node_id != prior.and_then(|h| h.legacy_node_id)
        {
            return Err(ApiError::BadRequest(
                "Node restrictions are reserved for imported hosts".into(),
            ));
        }
        let ib = inbounds
            .iter()
            .find(|ib| Some(ib.id) == host.inbound_id && supported(ib))
            .ok_or_else(|| ApiError::BadRequest("Select an existing standard inbound".into()))?;
        if !valid(&host.profile) {
            return Err(ApiError::BadRequest("Invalid host settings".into()));
        }
        if !host.profile.security.is_empty()
            && serde_json::from_str::<Value>(&ib.tls_json)
                .is_ok_and(|v| v["security"] == "reality" || v.get("public_key").is_some())
        {
            return Err(ApiError::BadRequest(
                "Reality requires inherited security".into(),
            ));
        }
    }
    if !state.db.save_catalog(&catalog).await? {
        return Err(conflict());
    }
    Ok(Json(state.db.host_catalog().await?))
}

fn conflict() -> ApiError {
    ApiError::Conflict("Hosts changed. Refresh and retry".into())
}

#[derive(Deserialize)]
pub struct Changes {
    previous: Vec<Endpoint>,
    hosts: Vec<Endpoint>,
}

pub async fn replace(
    State(state): State<AppState>,
    auth: AuthContext,
    Path((node, inbound)): Path<(Uuid, Uuid)>,
    Json(changes): Json<Changes>,
) -> Result<StatusCode, ApiError> {
    auth.require_role(AdminRole::SuperAdmin)?;
    let _lock = state.config_lock.lock().await;
    let ib = state
        .db
        .get_inbound(inbound)
        .await?
        .ok_or_else(|| ApiError::NotFound("Inbound not found".into()))?;
    let target = state
        .db
        .list_nodes()
        .await?
        .into_iter()
        .find(|n| n.id == node)
        .ok_or_else(|| ApiError::NotFound("Node not found".into()))?;
    if !changes.hosts.is_empty()
        && (!supported(&ib)
            || (!target.is_local && !state.db.edge_inbounds(node).await?.contains(&inbound)))
    {
        return Err(ApiError::BadRequest(
            "Choose an assigned standard inbound".into(),
        ));
    }
    let mut catalog = state.db.host_catalog().await?;
    let matches = |h: &Host| h.inbound_id == Some(inbound) && h.legacy_node_id == Some(node);
    let convert = |e: &Endpoint| Profile {
        remark: format!("{} · {}", ib.tag, e.label),
        addresses: vec![e.address.clone()],
        port: e.port,
        ..Profile::default()
    };
    if !catalog
        .hosts
        .iter()
        .filter(|h| matches(h))
        .map(|h| h.profile.clone())
        .eq(changes.previous.iter().map(convert))
    {
        return Err(conflict());
    }
    catalog.hosts.retain(|h| !matches(h));
    let mut labels = HashSet::new();
    for e in &changes.hosts {
        let profile = convert(e);
        if changes.hosts.len() > 32
            || e.label.trim().is_empty()
            || !labels.insert(e.label.to_lowercase())
            || !valid(&profile)
        {
            return Err(ApiError::BadRequest("Invalid legacy host".into()));
        }
        catalog.hosts.push(Host {
            id: Uuid::new_v4(),
            inbound_id: Some(inbound),
            legacy_node_id: Some(node),
            profile,
        });
    }
    if !state.db.save_catalog(&catalog).await? {
        return Err(conflict());
    }
    Ok(StatusCode::NO_CONTENT)
}

fn object(raw: &str) -> Value {
    serde_json::from_str::<Value>(raw)
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

fn apply(
    ib: &InboundRecord,
    p: &Profile,
    sub: &SubscriptionProfile,
    index: usize,
) -> InboundRecord {
    let mut item = ib.clone();
    let mut rng = rand::thread_rng();
    let Some(address) = p.addresses.choose(&mut rng) else {
        item.is_enabled = false;
        return item;
    };
    item.share_host_override = Some(address.clone());
    "custom".clone_into(&mut item.share_address_strategy);
    item.port = p.port.unwrap_or(ib.port);
    item.sub_sort_order = i32::MIN.saturating_add(i32::try_from(index).unwrap_or(i32::MAX));
    let label = p
        .remark
        .replace("{USERNAME}", &sub.username)
        .replace("{DATA_LIMIT}", &sub.traffic_limit_bytes.to_string())
        .replace("{PROTOCOL}", &ib.protocol);
    item.remark = label;
    let mut tls = object(&ib.tls_json);
    let mut tr = object(&ib.transport_json);
    if let Some(sni) = p.sni.choose(&mut rng) {
        tls["server_names"] = json!([sni]);
        tls["server_name"] = json!(sni);
    }
    if !p.security.is_empty() && tls["security"] != "reality" && tls.get("public_key").is_none() {
        tls["security"] = json!(p.security);
        tls["enabled"] = json!(p.security == "tls");
    }
    if !p.fingerprint.is_empty() {
        tls["fingerprint"] = json!(p.fingerprint);
    }
    if !p.alpn.is_empty() {
        tls["alpn"] = json!(p.alpn);
    }
    if !p.path.is_empty() {
        tr["path"] = json!(p.path);
    }
    if !p.service_name.is_empty() {
        tr["service_name"] = json!(p.service_name);
    }
    if p.use_sni_as_host {
        let sni = crate::config_gen::parse_csv_or_array(&tls, "server_names", "server_name");
        tr["host"] = json!(sni.first().unwrap_or(address));
    } else if let Some(host) = p.http_hosts.choose(&mut rng) {
        tr["host"] = json!(host);
    }
    item.tls_json = tls.to_string();
    item.transport_json = tr.to_string();
    item
}

pub fn expand(
    visible: &mut Vec<InboundRecord>,
    before: usize,
    node: Uuid,
    catalog: &Catalog,
    sub: &SubscriptionProfile,
    seen: &mut HashSet<Uuid>,
) {
    if catalog.hosts.is_empty() {
        return;
    }
    for ib in visible.split_off(before) {
        let mut managed = false;
        if supported(&ib) {
            for (index, h) in catalog.hosts.iter().enumerate().filter(|(_, h)| {
                h.inbound_id == Some(ib.id) && h.legacy_node_id.is_none_or(|id| id == node)
            }) {
                managed = true;
                let p = &h.profile;
                if !p.disabled
                    && (p.statuses.is_empty() || p.statuses.contains(&sub.status))
                    && seen.insert(h.id)
                {
                    visible.push(apply(&ib, p, sub, index));
                }
            }
        }
        if !managed {
            visible.push(ib);
        }
    }
}
