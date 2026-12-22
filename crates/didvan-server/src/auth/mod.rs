pub mod password;
pub mod rate_limit;
pub mod totp;

use axum::extract::FromRequestParts;
use axum::http::Method;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum_extra::extract::CookieJar;
use chrono::Utc;
use didvan_db::AdminRecord;
use didvan_shared::AdminRole;
use subtle::ConstantTimeEq;

use crate::error::ApiError;
use crate::state::AppState;

pub const SESSION_COOKIE_NAME: &str = "didvan_session";
pub const CSRF_HEADER_NAME: &str = "x-csrf-token";
pub const API_KEY_HEADER_NAME: &str = "x-api-key";

#[derive(Debug, Clone)]
pub struct AuthContext {
    pub edge: Option<uuid::Uuid>,
    pub scope: Option<String>,
    pub admin: AdminRecord,
    pub csrf_token: String,
    pub token_hash: String,
}

impl AuthContext {
    pub fn require_role(&self, min_role: AdminRole) -> Result<(), ApiError> {
        if self.admin.role >= min_role {
            Ok(())
        } else {
            Err(ApiError::Forbidden(format!(
                "role '{}' lacks required permission",
                self.admin.role.as_str()
            )))
        }
    }
}

pub fn extract_raw_token(parts: &Parts, jar: &CookieJar) -> Option<(String, bool)> {
    if let Some(api_key) = parts.headers.get(API_KEY_HEADER_NAME)
        && let Ok(text) = api_key.to_str()
    {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Some((trimmed.to_owned(), false));
        }
    }
    if let Some(auth) = parts.headers.get(AUTHORIZATION)
        && let Ok(text) = auth.to_str()
        && let Some(token) = text.strip_prefix("Bearer ")
    {
        let trimmed = token.trim();
        if !trimmed.is_empty() {
            return Some((trimmed.to_owned(), false));
        }
    }
    if let Some(cookie) = jar.get(SESSION_COOKIE_NAME) {
        let v = cookie.value().trim();
        if !v.is_empty() {
            return Some((v.to_owned(), true));
        }
    }
    None
}

fn scope_to_role(scope: &str) -> AdminRole {
    match scope {
        "full_admin" => AdminRole::SuperAdmin,
        "provisioning" => AdminRole::Admin,
        _ => AdminRole::ReadOnly,
    }
}

pub async fn resolve_auth_from_api_key(
    state: &AppState,
    raw_key: &str,
) -> Result<Option<AuthContext>, ApiError> {
    let key_hash = password::sha256_hex(raw_key.trim());
    let Some(key_rec) = state.db.get_api_key_by_hash(&key_hash).await? else {
        return Ok(None);
    };
    let _ = state.db.touch_api_key_used(key_rec.id).await;
    let scope_role = scope_to_role(&key_rec.scope);
    let edge = key_rec
        .name
        .strip_prefix("edge:")
        .and_then(|id| uuid::Uuid::parse_str(id).ok());
    if key_rec.created_by.is_none() {
        return Ok(None);
    }

    let admin = if let Some(owner_id) = key_rec.created_by
        && let Some(mut owner) = state.db.get_admin_by_id(owner_id).await?
    {
        if !owner.is_active {
            return Ok(None);
        }
        if owner.role > scope_role {
            owner.role = scope_role;
        }
        owner
    } else {
        AdminRecord {
            id: key_rec.id,
            username: format!("apikey:{}", key_rec.name),
            password_hash: String::new(),
            role: scope_role,
            totp_secret_enc: None,
            totp_enabled: false,
            recovery_codes_enc: None,
            is_active: true,
            last_login_at: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
        }
    };

    Ok(Some(AuthContext {
        admin,
        csrf_token: String::new(),
        token_hash: key_hash,
        edge,
        scope: Some(key_rec.scope),
    }))
}

pub async fn resolve_auth_from_token(
    state: &AppState,
    raw_token: &str,
) -> Result<Option<AuthContext>, ApiError> {
    if raw_token.starts_with("dv_live_") {
        return resolve_auth_from_api_key(state, raw_token).await;
    }
    let token_hash = password::sha256_hex(raw_token);
    let Some(session) = state.db.get_session_by_token_hash(&token_hash).await? else {
        return Ok(None);
    };
    if session.expires_at < Utc::now() {
        let _ = state.db.delete_session_by_token_hash(&token_hash).await;
        return Ok(None);
    }
    let Some(admin) = state.db.get_admin_by_id(session.admin_id).await? else {
        return Ok(None);
    };
    if !admin.is_active {
        return Ok(None);
    }
    Ok(Some(AuthContext {
        admin,
        csrf_token: session.csrf_token,
        token_hash,
        edge: None,
        scope: None,
    }))
}

impl FromRequestParts<AppState> for AuthContext {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let (raw_token, used_cookie) = extract_raw_token(parts, &jar)
            .ok_or_else(|| ApiError::Unauthorized("authentication required".to_owned()))?;
        let ctx = resolve_auth_from_token(state, &raw_token)
            .await?
            .ok_or_else(|| ApiError::Unauthorized("session invalid or expired".to_owned()))?;

        let path = parts.uri.path();
        let route = path
            .split_once("/api/v1/")
            .map_or(path.trim_start_matches('/'), |(_, r)| r);
        if ctx.edge.is_some()
            && !matches!(
                route,
                "agent/sync" | "agent/heartbeat" | "agent/traffic/snapshot"
            )
        {
            return Err(ApiError::Forbidden(
                "node credential is restricted to agent APIs".into(),
            ));
        }
        if ctx.scope.as_deref() == Some("provisioning")
            && !(route == "users"
                || route.starts_with("users/")
                || (parts.method == Method::GET && matches!(route, "inbounds" | "zurvan/status")))
        {
            return Err(ApiError::Forbidden(
                "provisioning scope required route".into(),
            ));
        }
        let is_mutating = !matches!(parts.method, Method::GET | Method::HEAD | Method::OPTIONS);
        if is_mutating && used_cookie {
            let header_csrf = parts
                .headers
                .get(CSRF_HEADER_NAME)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            if header_csrf.len() != ctx.csrf_token.len()
                || !bool::from(header_csrf.as_bytes().ct_eq(ctx.csrf_token.as_bytes()))
            {
                return Err(ApiError::Forbidden("invalid CSRF token".to_owned()));
            }
        }

        Ok(ctx)
    }
}
