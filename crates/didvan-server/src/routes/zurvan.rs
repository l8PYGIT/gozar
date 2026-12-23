use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use didvan_shared::{
    ActiveConnectionView, AdminRole, AlertSeverity, CliCommandOutput, ConfigRevisionEntry,
    RealityCheckRequest, SelectorEntry, StructuredKeygenResponse, SwitchSelectorRequest,
    ZurvanDynamicUser, ZurvanReloadRequest, ZurvanStatsResponse, ZurvanStatusResponse,
};
use rand::RngCore;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct KeygenQuery {
    pub kind: Option<String>,
}

use crate::auth::AuthContext;
use crate::config_gen::bootstrap_default_zurvan_toml;
use crate::error::ApiError;
use crate::state::AppState;

pub async fn ensure_zurvan_config(config_path: &str, api_base_url: &str) -> Result<(), String> {
    if tokio::fs::try_exists(config_path).await.unwrap_or(false) {
        return Ok(());
    }
    if let Some(parent) = std::path::Path::new(config_path).parent()
        && !parent.as_os_str().is_empty()
    {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("cannot create config dir: {e}"))?;
    }
    let default_toml = bootstrap_default_zurvan_toml(api_base_url);
    tokio::fs::write(config_path, default_toml)
        .await
        .map_err(|e| format!("cannot write default config '{config_path}': {e}"))?;
    Ok(())
}

pub async fn ensure_config_exists(state: &AppState) -> Result<(), ApiError> {
    if !state.db.list_inbounds().await?.is_empty()
        || state.db.get_setting("managed_config").await?.is_some()
    {
        return crate::sync::persist_users(state).await;
    }
    if !std::path::Path::new(state.zurvan.supervisor.config_path()).exists() {
        let config = bootstrap_default_zurvan_toml(state.zurvan.api.base_url());
        crate::sync::commit(state, crate::sync::stage_config(state, &config)?)?;
    }
    Ok(())
}

pub async fn status(
    State(state): State<AppState>,
    _auth: AuthContext,
) -> Json<ZurvanStatusResponse> {
    Json(state.zurvan.status().await)
}

async fn wait_until_ready(state: &AppState) -> Result<(), ApiError> {
    for _ in 0..30 {
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        if state.zurvan.api.snapshot().await.is_ok() {
            if crate::sync::managed() {
                crate::sync::apply_local(state).await?;
            }
            return Ok(());
        }
    }
    state.zurvan.api.snapshot().await?;
    if crate::sync::managed() {
        crate::sync::apply_local(state).await?;
    }
    Ok(())
}

async fn collect_before_stop(state: &AppState) -> Result<(), ApiError> {
    if let Ok(snapshot) = state.zurvan.api.snapshot().await {
        state.db.apply_snapshot(None, &snapshot).await?;
    }
    Ok(())
}

pub async fn start_core(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<ZurvanStatusResponse>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    if didvan_zurvan::external_core() {
        return Err(ApiError::Conflict("Manage the external core in RustOps".into()));
    }
    let _lock = state.config_lock.lock().await;
    ensure_config_exists(&state).await?;
    state
        .zurvan
        .supervisor
        .start()
        .await
        .map_err(ApiError::BadRequest)?;
    wait_until_ready(&state).await?;
    let status = state.zurvan.status().await;
    if let Some(err) = status.last_error.as_deref()
        && status.supervisor_state == didvan_shared::SupervisorState::Crashed
    {
        return Err(ApiError::BadRequest(err.to_owned()));
    }
    state.events.publish_alert(
        AlertSeverity::Info,
        "Zurvan Core Started",
        format!("Started by {}", auth.admin.username),
    );
    Ok(Json(status))
}

pub async fn stop_core(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<ZurvanStatusResponse>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    if didvan_zurvan::external_core() {
        return Err(ApiError::Conflict("Manage the external core in RustOps".into()));
    }
    let _lock = state.config_lock.lock().await;
    collect_before_stop(&state).await?;
    state
        .zurvan
        .supervisor
        .stop()
        .await
        .map_err(ApiError::BadRequest)?;
    state.events.publish_alert(
        AlertSeverity::Warning,
        "Zurvan Core Stopped",
        format!("Stopped by {}", auth.admin.username),
    );
    Ok(Json(state.zurvan.status().await))
}

pub async fn restart_core(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<ZurvanStatusResponse>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    if didvan_zurvan::external_core() {
        return Err(ApiError::Conflict("Manage the external core in RustOps".into()));
    }
    let _lock = state.config_lock.lock().await;
    collect_before_stop(&state).await?;
    ensure_config_exists(&state).await?;
    state
        .zurvan
        .supervisor
        .restart()
        .await
        .map_err(ApiError::BadRequest)?;
    wait_until_ready(&state).await?;
    state.events.publish_alert(
        AlertSeverity::Info,
        "Zurvan Core Restarted",
        format!("Restarted by {}", auth.admin.username),
    );
    Ok(Json(state.zurvan.status().await))
}

pub async fn hot_reload(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<ZurvanReloadRequest>,
) -> Result<Json<CliCommandOutput>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let tmp = tempfile::NamedTempFile::new()
        .map_err(|e| ApiError::Internal(format!("temp config file error: {e}")))?;
    tokio::fs::write(tmp.path(), &req.config_toml)
        .await
        .map_err(|e| ApiError::Internal(format!("failed to write temp config: {e}")))?;

    let tmp_path = tmp.path().to_string_lossy().into_owned();
    let check_out = state.zurvan.cli.check_config(&tmp_path).await?;
    if !check_out.success {
        return Err(ApiError::BadRequest(format!(
            "config validation failed: {}",
            if check_out.stderr.is_empty() {
                check_out.stdout
            } else {
                check_out.stderr
            }
        )));
    }

    let _lock = state.config_lock.lock().await;
    let generation = crate::sync::reload(&state, &req.config_toml).await?;
    let summary = req
        .summary
        .unwrap_or_else(|| "Hot reload via Didvan".to_owned());
    let _ = state
        .db
        .insert_config_revision(generation, &req.config_toml, Some(auth.admin.id), &summary)
        .await;

    state.events.publish_alert(
        AlertSeverity::Info,
        "Zurvan Hot Reload Applied",
        format!("Generation {generation} committed by {}", auth.admin.username),
    );

    Ok(Json(check_out))
}

pub async fn doctor(
    State(state): State<AppState>,
    _auth: AuthContext,
) -> Result<Json<CliCommandOutput>, ApiError> {
    let out = state.zurvan.cli.doctor().await?;
    Ok(Json(out))
}

pub async fn keygen(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<CliCommandOutput>, ApiError> {
    auth.require_role(AdminRole::Reseller)?;
    let out = state.zurvan.cli.keygen().await?;
    Ok(Json(out))
}

pub async fn keygen_structured(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<KeygenQuery>,
) -> Result<Json<StructuredKeygenResponse>, ApiError> {
    auth.require_role(AdminRole::Reseller)?;
    let kind = query.kind.as_deref().unwrap_or("all");
    let mut resp = StructuredKeygenResponse {
        uuid: None,
        x25519_private: None,
        x25519_public: None,
        wg_private: None,
        wg_public: None,
        reality_short_id: None,
        vless_decryption: None,
        vless_encryption: None,
        vless_xorpub_dec: None,
        vless_xorpub_enc: None,
        ss2022_128_psk: None,
        ss2022_256_psk: None,
        dnstt_private: None,
        dnstt_public: None,
        raw_stdout: String::new(),
    };

    if state.zurvan.cli.is_available()
        && let Ok(out) = state.zurvan.cli.keygen_kind(kind).await
    {
        resp.raw_stdout.clone_from(&out.stdout);
        for raw_line in out.stdout.lines() {
            let Some((k, v)) = raw_line.split_once(':') else {
                continue;
            };
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim().to_owned();
            if val.is_empty() {
                continue;
            }
            match key.as_str() {
                "uuid" => resp.uuid = Some(val),
                "x25519_private" => resp.x25519_private = Some(val),
                "x25519_public" => resp.x25519_public = Some(val),
                "wg_private" => resp.wg_private = Some(val),
                "wg_public" => resp.wg_public = Some(val),
                "reality_short_id" => resp.reality_short_id = Some(val),
                "vless_decryption" => resp.vless_decryption = Some(val),
                "vless_encryption" => resp.vless_encryption = Some(val),
                "vless_xorpub_dec" => resp.vless_xorpub_dec = Some(val),
                "vless_xorpub_enc" => resp.vless_xorpub_enc = Some(val),
                "ss2022_128_psk" => resp.ss2022_128_psk = Some(val),
                "ss2022_256_psk" => resp.ss2022_256_psk = Some(val),
                "dnstt_private" => resp.dnstt_private = Some(val),
                "dnstt_public" => resp.dnstt_public = Some(val),
                _ => {}
            }
        }
    }

    if resp.uuid.is_none() {
        resp.uuid = Some(uuid::Uuid::new_v4().to_string());
    }
    if resp.reality_short_id.is_none() {
        let mut sid = [0_u8; 8];
        rand::rngs::OsRng.fill_bytes(&mut sid);
        resp.reality_short_id = Some(data_encoding::HEXLOWER.encode(&sid));
    }
    if resp.ss2022_128_psk.is_none() {
        let mut k16 = [0_u8; 16];
        rand::rngs::OsRng.fill_bytes(&mut k16);
        resp.ss2022_128_psk = Some(STANDARD.encode(k16));
    }
    if resp.ss2022_256_psk.is_none() {
        let mut k32 = [0_u8; 32];
        rand::rngs::OsRng.fill_bytes(&mut k32);
        resp.ss2022_256_psk = Some(STANDARD.encode(k32));
    }
    if resp.vless_decryption.is_none()
        && let (Some(priv_k), Some(pub_k)) =
            (resp.x25519_private.as_deref(), resp.x25519_public.as_deref())
    {
        resp.vless_decryption = Some(format!("mlkem768x25519plus.native.600s.{priv_k}"));
        resp.vless_encryption = Some(format!("mlkem768x25519plus.native.0rtt.{pub_k}"));
        resp.vless_xorpub_dec = Some(format!("mlkem768x25519plus.xorpub.600s.{priv_k}"));
        resp.vless_xorpub_enc = Some(format!("mlkem768x25519plus.xorpub.0rtt.{pub_k}"));
    }
    if resp.vless_decryption.is_none() {
        let mut raw_priv = [0_u8; 32];
        let mut raw_pub = [0_u8; 32];
        rand::rngs::OsRng.fill_bytes(&mut raw_priv);
        rand::rngs::OsRng.fill_bytes(&mut raw_pub);
        let p1 = URL_SAFE_NO_PAD.encode(raw_priv);
        let p2 = URL_SAFE_NO_PAD.encode(raw_pub);
        resp.vless_decryption = Some(format!("mlkem768x25519plus.native.600s.{p1}"));
        resp.vless_encryption = Some(format!("mlkem768x25519plus.native.0rtt.{p2}"));
        resp.vless_xorpub_dec = Some(format!("mlkem768x25519plus.xorpub.600s.{p1}"));
        resp.vless_xorpub_enc = Some(format!("mlkem768x25519plus.xorpub.0rtt.{p2}"));
    }

    Ok(Json(resp))
}

pub async fn reality_check(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<RealityCheckRequest>,
) -> Result<Json<CliCommandOutput>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let target = req.target.trim();
    if target.is_empty() || target.len() > 255 || target.contains(char::is_whitespace) {
        return Err(ApiError::BadRequest("invalid reality target".to_owned()));
    }
    let out = state.zurvan.cli.reality_check(target).await?;
    Ok(Json(out))
}

pub async fn list_users(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Vec<ZurvanDynamicUser>>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let users = state.zurvan.api.list_users().await?;
    Ok(Json(users))
}

pub async fn add_user(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(user): Json<ZurvanDynamicUser>,
) -> Result<StatusCode, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let _lock = state.config_lock.lock().await;
    if !state.db.list_inbounds().await?.is_empty() {
        return Err(ApiError::Conflict("use the managed users API".into()));
    }
    state.zurvan.api.add_user(&user).await?;
    Ok(StatusCode::CREATED)
}

pub async fn remove_user(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let _lock = state.config_lock.lock().await;
    if !state.db.list_inbounds().await?.is_empty() {
        return Err(ApiError::Conflict("use the managed users API".into()));
    }
    state.zurvan.api.remove_user(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn stats(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<ZurvanStatsResponse>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let traffic = state.zurvan.api.query_stats(false).await?;
    Ok(Json(traffic))
}

pub async fn kill_session(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(session_id): Path<u64>,
) -> Result<StatusCode, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    state.zurvan.api.kill_session(session_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_connections(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Vec<ActiveConnectionView>>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let env = state.zurvan.api.list_connections().await;
    let items = match env {
        Ok(e) => e
            .connections
            .into_iter()
            .filter_map(|v| {
                Some(ActiveConnectionView {
                    id: v.get("id")?.as_u64()?,
                    inbound: v
                        .get("inbound")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("")
                        .to_owned(),
                    destination: v
                        .get("destination")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("")
                        .to_owned(),
                    upload: v
                        .get("upload")
                        .and_then(serde_json::Value::as_u64)
                        .unwrap_or(0),
                    download: v
                        .get("download")
                        .and_then(serde_json::Value::as_u64)
                        .unwrap_or(0),
                })
            })
            .collect(),
        Err(_) => Vec::new(),
    };
    Ok(Json(items))
}

pub async fn list_selectors(
    State(state): State<AppState>,
    _auth: AuthContext,
) -> Result<Json<Vec<SelectorEntry>>, ApiError> {
    let items = state
        .zurvan
        .api
        .list_selectors()
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|(group, current)| SelectorEntry { group, current })
        .collect();
    Ok(Json(items))
}

pub async fn switch_selector(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(group): Path<String>,
    Json(req): Json<SwitchSelectorRequest>,
) -> Result<StatusCode, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    state
        .zurvan
        .api
        .switch_selector(&group, req.target.trim())
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_revisions(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Vec<ConfigRevisionEntry>>, ApiError> {
    auth.require_role(AdminRole::Admin)?;
    let revisions = state.db.list_config_revisions(50).await?;
    Ok(Json(revisions))
}
