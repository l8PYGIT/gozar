use didvan_shared::{AlertSeverity, SplitDnsConfig, ZurvanDynamicUser};
use serde_json::Value;
use uuid::Uuid;

use crate::config_gen::{
    default_split_dns, derive_live_credential, normalize_zurvan_protocol, synthesize_zurvan_toml,
};
use crate::error::ApiError;
use crate::state::AppState;

const DNS_SETTINGS_KEY: &str = "split_dns_config";

pub fn validate_managed(protocol: &str, tls_json: &str) -> Result<(), ApiError> {
    let tls: Value = serde_json::from_str(tls_json)
        .map_err(|_| ApiError::BadRequest("invalid TLS settings".into()))?;
    if protocol != "vless"
        || tls.get("security").and_then(Value::as_str) == Some("reality")
        || tls.get("private_key").and_then(Value::as_str).is_some()
    {
        return Err(ApiError::BadRequest(
            "managed release supports VLESS without REALITY only".into(),
        ));
    }
    Ok(())
}

pub fn managed() -> bool {
    std::env::var_os("THEHOLE_LEDGER").is_some()
}

pub async fn policy(
    state: &AppState,
    node: Uuid,
    ledger: Uuid,
) -> Result<didvan_shared::AgentSyncResponse, ApiError> {
    let local = state.db.ensure_local_node().await?;
    let mut inbounds = state.db.list_inbounds().await?;
    if node != local {
        let edges = state.db.edge_inbounds(node).await?;
        inbounds.retain(|i| edges.contains(&i.id) && i.protocol == "vless");
    }
    let allocations = state.db.allocations(node).await?;
    let outbounds = state.db.list_outbounds().await?;
    let rules = state.db.list_routing_rules().await?;
    let rule_sets = state.db.list_rule_sets().await?;
    let mut users = state.db.list_users().await?;
    users.retain(|u| allocations.contains_key(&u.id));
    let bindings = state.db.list_all_user_inbound_bindings().await?;
    let dns = match state.db.get_setting(DNS_SETTINGS_KEY).await? {
        Some(raw) => {
            serde_json::from_str::<SplitDnsConfig>(&raw).unwrap_or_else(|_| default_split_dns())
        }
        None => default_split_dns(),
    };
    let mut grants = std::collections::BTreeMap::new();
    for ib in inbounds.iter().filter(|i| i.is_enabled) {
        if managed() || node != local {
            validate_managed(&ib.protocol, &ib.tls_json)?;
        }
        for u in crate::config_gen::matching_users(ib, &users, &bindings) {
            let allocation = &allocations[&u.id];
            let entry = grants
                .entry(u.username.clone())
                .or_insert_with(|| didvan_shared::Grant {
                    account: u.id,
                    epoch: allocation.epoch,
                    limit: allocation.ceiling(u.traffic_limit_bytes),
                    expires: u.expire_at.map(|t| t.timestamp()),
                    inbounds: Vec::new(),
                });
            entry.inbounds.push(ib.tag.clone());
        }
    }
    let config_toml = synthesize_zurvan_toml(
        &inbounds,
        &outbounds,
        &rules,
        &rule_sets,
        &dns,
        &users,
        &bindings,
        state.zurvan.api.base_url(),
        None,
    );
    let ttl = std::env::var("GOZAR_LEASE_SECONDS")
        .ok()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(60)
        .clamp(15, 120);
    Ok(didvan_shared::AgentSyncResponse {
        config_toml,
        ledger,
        grants,
        until: chrono::Utc::now().timestamp() + ttl,
    })
}

pub async fn synthesize_current_config(state: &AppState) -> Result<String, ApiError> {
    let id = state.db.ensure_local_node().await?;
    Ok(policy(state, id, Uuid::nil()).await?.config_toml)
}

pub async fn renew_local(state: &AppState, ledger: Uuid) -> Result<i64, ApiError> {
    let id = state.db.ensure_local_node().await?;
    state.db.pin_ledger(id, ledger).await?;
    let mut doc = policy(state, id, ledger).await?;
    doc.config_toml = state.zurvan.api.local_config(&doc.config_toml, true)?;
    let gen_id = state.zurvan.api.apply_policy(&doc).await?;
    Ok(i64::try_from(gen_id).unwrap_or(i64::MAX))
}

pub async fn apply_local(state: &AppState) -> Result<i64, ApiError> {
    let snapshot = state.zurvan.api.snapshot().await?;
    if !snapshot.durable {
        return Err(ApiError::Conflict("core has no persistent ledger".into()));
    }
    renew_local(state, snapshot.runtime_id).await
}

fn io_error(err: &std::io::Error) -> ApiError {
    ApiError::Internal(format!("cannot persist core config: {err}"))
}

pub fn stage_config(state: &AppState, config: &str) -> Result<tempfile::NamedTempFile, ApiError> {
    use std::io::Write;
    let config = state.zurvan.api.local_config(config, managed())?;
    let path = std::path::Path::new(state.zurvan.supervisor.config_path());
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| std::path::Path::new("."));
    std::fs::create_dir_all(dir).map_err(|e| io_error(&e))?;
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|e| io_error(&e))?;
    file.write_all(config.as_bytes())
        .map_err(|e| io_error(&e))?;
    file.as_file().sync_all().map_err(|e| io_error(&e))?;
    Ok(file)
}

pub fn commit(state: &AppState, file: tempfile::NamedTempFile) -> Result<(), ApiError> {
    file.persist(state.zurvan.supervisor.config_path())
        .map_err(|e| io_error(&e.error))?;
    Ok(())
}

pub async fn persist_users(state: &AppState) -> Result<(), ApiError> {
    let config = synthesize_current_config(state).await?;
    commit(state, stage_config(state, &config)?)
}

pub async fn reload(state: &AppState, config: &str) -> Result<i64, ApiError> {
    let file = stage_config(state, config)?;
    if managed() {
        let generated = synthesize_current_config(state).await?;
        if generated != config {
            return Err(ApiError::Conflict(
                "edit the managed resources instead of injecting a raw config".into(),
            ));
        }
        let generation = apply_local(state).await?;
        commit(state, file)?;
        return Ok(generation);
    }
    let generation = state.zurvan.api.trigger_reload(config).await?;
    commit(state, file)?;
    Ok(i64::try_from(generation).unwrap_or(i64::MAX))
}

pub async fn auto_sync_zurvan(
    state: &AppState,
    author_admin_id: Option<Uuid>,
    summary: &str,
) -> Result<(), ApiError> {
    let _lock = state.config_lock.lock().await;
    state.db.set_setting("managed_config", "true").await?;
    let config_toml = synthesize_current_config(state).await?;
    let generation = reload(state, &config_toml).await?;
    state
        .db
        .insert_config_revision(generation, &config_toml, author_admin_id, summary)
        .await?;
    let _ = sync_hy2_port_hopping_nft(state).await;
    state.events.publish_alert(
        AlertSeverity::Info,
        "Zurvan Config Synced",
        format!("{summary} (gen {generation})"),
    );
    Ok(())
}

async fn sync_hy2_port_hopping_nft(state: &AppState) -> Result<(), ()> {
    use std::fmt::Write;
    let inbounds = state.db.list_inbounds().await.map_err(|_| ())?;
    let mut redirects: Vec<(String, u16)> = Vec::new();
    for ib in inbounds
        .iter()
        .filter(|i| i.is_enabled && i.protocol == "hysteria2")
    {
        if let Ok(settings) = serde_json::from_str::<Value>(&ib.settings_json)
            && let Some(raw_hop) = settings
                .get("port_hopping")
                .or_else(|| settings.get("ports"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
        {
            for range in raw_hop.split(',').map(str::trim).filter(|s| !s.is_empty()) {
                if range.chars().all(|c| c.is_ascii_digit() || c == '-') {
                    redirects.push((range.to_owned(), ib.port));
                }
            }
        }
    }
    if redirects.is_empty() {
        return Ok(());
    }
    let mut script = String::from(
        "table inet didvan_hy2_hop\ndelete table inet didvan_hy2_hop\ntable inet didvan_hy2_hop {\n  chain prerouting {\n    type nat hook prerouting priority dstnat; policy accept;\n",
    );
    for (range, port) in redirects {
        let _ = writeln!(script, "    udp dport {range} redirect to :{port}");
    }
    script.push_str("  }\n}\n");

    let mut child = tokio::process::Command::new("nft")
        .arg("-f")
        .arg("-")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|_| ())?;
    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        let _ = stdin.write_all(script.as_bytes()).await;
    }
    let _ = child.wait().await;
    Ok(())
}

pub async fn sync_user_live_add(state: &AppState, user_id: Uuid) -> Result<(), ApiError> {
    let user = state
        .db
        .get_user_by_id(user_id)
        .await?
        .ok_or_else(|| ApiError::NotFound("user not found".into()))?;
    if managed() {
        for node in state.db.user_nodes(user_id).await? {
            let doc = policy(state, node, Uuid::nil()).await?;
            if !doc.grants.contains_key(&user.username) {
                return Err(ApiError::BadRequest(
                    "no eligible enabled inbound on selected node".into(),
                ));
            }
        }
        apply_local(state).await?;
        persist_users(state).await?;
        state.db.acknowledge_revocation(&user.username).await?;
        return Ok(());
    }
    let inbounds = state.db.list_inbounds().await?;
    let bindings = state.db.list_all_user_inbound_bindings().await?;
    let mut assigned = false;
    for ib in inbounds.iter().filter(|i| i.is_enabled) {
        if crate::config_gen::matching_users(ib, std::slice::from_ref(&user), &bindings).is_empty()
        {
            continue;
        }
        assigned = true;
        let proto = normalize_zurvan_protocol(&ib.protocol);
        let settings: Value = serde_json::from_str(&ib.settings_json).unwrap_or(Value::Null);
        let credential =
            derive_live_credential(proto, &settings, &ib.tag, user.id, &user.sub_token);
        let dyn_user = ZurvanDynamicUser {
            id: user.username.clone(),
            inbound_tag: ib.tag.clone(),
            credential,
        };
        state.zurvan.api.add_user(&dyn_user).await?;
    }
    if !assigned {
        return Err(ApiError::BadRequest(
            "no eligible enabled inbound for this user".into(),
        ));
    }
    persist_users(state).await?;
    state.db.acknowledge_revocation(&user.username).await?;
    Ok(())
}

pub async fn sync_user_live_remove(state: &AppState, username: &str) -> Result<(), ApiError> {
    let snapshot = persist_users(state).await;
    state.zurvan.api.remove_user(username).await?;
    if managed() {
        apply_local(state).await?;
    }
    snapshot?;
    state.db.acknowledge_revocation(username).await?;
    Ok(())
}

pub async fn drain_revocations(state: &AppState) -> Result<(), ApiError> {
    let pending = state.db.pending_revocations().await?;
    if !pending.is_empty() {
        let snapshot = persist_users(state).await;
        if managed() {
            apply_local(state).await?;
        }
        for name in pending {
            state.zurvan.api.remove_user(&name).await?;
            if snapshot.is_ok() {
                state.db.acknowledge_revocation(&name).await?;
                state.events.publish_alert(
                    AlertSeverity::Warning,
                    "Access Revoked",
                    format!("Revoked access for {name}"),
                );
            }
        }
        snapshot?;
    }
    Ok(())
}

pub async fn rollback_creation(state: &AppState, id: Uuid, name: &str) -> Result<(), ApiError> {
    state.db.abort_provisioning(id).await?;
    sync_user_live_remove(state, name).await
}
