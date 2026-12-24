use crate::{auth::AuthContext, error::ApiError, state::AppState};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use didvan_db::controls::{Action, Control};
use didvan_shared::AdminRole;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Deserialize)]
pub struct Edit {
    ids: Vec<Uuid>,
    change: Action,
}

pub async fn list(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Vec<Control>>, ApiError> {
    auth.require_role(AdminRole::SuperAdmin)?;
    Ok(Json(state.db.controls().await?))
}

pub async fn edit(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(edit): Json<Edit>,
) -> Result<StatusCode, ApiError> {
    auth.require_role(AdminRole::SuperAdmin)?;
    let _lock = state.config_lock.lock().await;
    let mut ids = edit.ids;
    ids.sort_unstable();
    ids.dedup();
    let nodes = state.db.controls().await?;
    if ids.is_empty()
        || ids.iter().any(|id| !nodes.iter().any(|n| n.id == *id))
        || matches!(edit.change,Action::Quota{cap,..} if !(0..=9_007_199_254_740_991).contains(&cap))
    {
        return Err(ApiError::BadRequest(
            "Choose remote nodes and a valid byte limit".into(),
        ));
    }
    state
        .db
        .control_nodes(&ids, &edit.change, &auth.admin.username)
        .await?;
    for id in ids {
        if matches!(edit.change, Action::Sync | Action::Pause) {
            state.applied.remove(&id);
            state.pending.remove(&id);
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn detail(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    auth.require_role(AdminRole::SuperAdmin)?;
    let node = state
        .db
        .list_nodes()
        .await?
        .into_iter()
        .find(|n| n.id == id)
        .ok_or_else(|| ApiError::NotFound("Node not found".into()))?;
    let history = state.db.control_history(id).await?;
    let samples = state.db.samples(id).await?;
    let users = state
        .online_users_by_node
        .get(&node.name)
        .filter(|v| v.0.elapsed().as_secs() < 60)
        .map(|v| v.1.clone())
        .unwrap_or_default();
    Ok(Json(json!({"history":history,"users":users,"samples":samples})))
}
