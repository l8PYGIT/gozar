use didvan_db::{Database, controls::Action};
use didvan_shared::{CreateNodeRequest, UpsertInboundGroupRequest, UpsertInboundRequest};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

#[tokio::test]
async fn overlapping_groups_do_not_revoke_direct_access() -> Result {
    let db = Database::connect("sqlite::memory:").await?;
    let local = db.ensure_local_node().await?;
    let ib = db
        .create_inbound(
            local,
            &UpsertInboundRequest {
                tag: "private".into(),
                port: 8080,
                ..Default::default()
            },
        )
        .await?;
    let user = db
        .create_user(
            "test", None, "active", 0, None, None, 1, "token", "none", None,
        )
        .await?;
    let mut req = UpsertInboundGroupRequest {
        name: "A".into(),
        description: String::new(),
        inbound_ids: vec![ib.id],
        user_ids: None,
        is_disabled: None,
    };
    let a = db.create_inbound_group(&req).await?;
    req.name = "B".into();
    let b = db.create_inbound_group(&req).await?;
    db.replace_user_groups(user.id, &[a.id, b.id]).await?;
    db.replace_user_inbounds(user.id, &[ib.id], "cred", &[])
        .await?;
    assert_eq!(db.list_direct_inbound_ids(user.id).await?.len(), 0);
    assert!(db.list_all_user_inbound_bindings().await?[0].enabled);
    req.is_disabled = Some(true);
    db.update_inbound_group(b.id, &req).await?;
    assert!(db.list_all_user_inbound_bindings().await?[0].enabled);
    req.name = "A".into();
    db.update_inbound_group(a.id, &req).await?;
    assert!(!db.list_all_user_inbound_bindings().await?[0].enabled);
    db.replace_user_inbounds(user.id, &[ib.id], "cred", &[ib.id])
        .await?;
    db.replace_user_groups(user.id, &[]).await?;
    db.sync_user_group_inbounds(user.id, "cred", &[], &[ib.id])
        .await?;
    assert!(db.list_all_user_inbound_bindings().await?[0].enabled);
    Ok(())
}

#[tokio::test]
async fn node_caps_do_not_rewrite_lifetime_usage() -> Result {
    let db = Database::connect("sqlite::memory:").await?;
    let local = db.ensure_local_node().await?;
    let edge = db
        .create_node(&CreateNodeRequest {
            name: "edge".into(),
            address: "192.0.2.1".into(),
            api_port: 9090,
            tags: vec![],
            country_code: None,
            lat: None,
            lon: None,
            allowed_ips: vec![],
        })
        .await?;
    db.control_nodes(
        &[edge.id],
        &Action::Quota {
            cap: 100,
            monthly: true,
        },
        "admin",
    )
    .await?;
    sqlx::query("UPDATE nodes SET traffic_up_bytes=101 WHERE is_local=0")
        .execute(db.pool())
        .await?;
    assert!(db.controls().await?[0].blocked());
    db.control_nodes(&[edge.id], &Action::Reset, "admin")
        .await?;
    assert!(!db.controls().await?[0].blocked());
    assert_eq!(db.list_nodes().await?[1].traffic_up_bytes, 101);
    assert!(
        db.control_nodes(&[edge.id, local], &Action::Pause, "admin")
            .await
            .is_err()
    );
    assert!(!db.controls().await?[0].blocked());
    assert_eq!(db.control_history(edge.id).await?.len(), 2);
    Ok(())
}

#[tokio::test]
async fn migrate_old_hosts_in_order() -> Result {
    let pool = sqlx::SqlitePool::connect("sqlite::memory:").await?;
    sqlx::raw_sql("CREATE TABLE nodes(id TEXT PRIMARY KEY);CREATE TABLE inbounds(id TEXT PRIMARY KEY,tag TEXT,sub_sort_order INTEGER,created_at TEXT);CREATE TABLE inbound_groups(id TEXT);CREATE TABLE user_inbounds(user_id TEXT,inbound_id TEXT,enabled INTEGER);CREATE TABLE user_groups(user_id TEXT,group_id TEXT);CREATE TABLE inbound_group_members(group_id TEXT,inbound_id TEXT);INSERT INTO nodes VALUES('node');INSERT INTO inbounds VALUES('in','test',1,'today');").execute(&pool).await?;
    sqlx::raw_sql(include_str!("../migrations/0015_subscription_hosts.sql"))
        .execute(&pool)
        .await?;
    sqlx::query("INSERT INTO subscription_hosts VALUES('node','in',?)").bind(r#"[{"address":"a.test","label":"A","port":null},{"address":"b.test","label":"B","port":8443}]"#).execute(&pool).await?;
    sqlx::raw_sql(include_str!("../migrations/0016_host_profiles.sql"))
        .execute(&pool)
        .await?;
    let rows: Vec<(String, String, String)> =
        sqlx::query_as("SELECT id,legacy_node_id,profile FROM host_profiles ORDER BY priority")
            .fetch_all(&pool)
            .await?;
    assert_eq!(rows.len(), 2);
    assert_ne!(rows[0].0, rows[1].0);
    assert_eq!(rows[0].1, "node");
    let a: didvan_db::hosts::Profile = serde_json::from_str(&rows[0].2)?;
    let b: didvan_db::hosts::Profile = serde_json::from_str(&rows[1].2)?;
    assert_eq!(a.addresses, ["a.test"]);
    assert_eq!(b.port, Some(8443));
    Ok(())
}

#[tokio::test]
async fn device_slots_and_core_profiles() -> Result {
    let db = Database::connect("sqlite::memory:").await?;
    let local = db.ensure_local_node().await?;
    let user = db
        .create_user(
            "test", None, "active", 0, None, None, 1, "token", "none", None,
        )
        .await?;
    db.edit_devices(user.id, Some(1), None).await?;
    assert!(!db.record_fetch(user.id, None, "raw", "other").await?);
    assert!(
        db.record_fetch(user.id, Some("one"), "raw", "other")
            .await?
    );
    assert!(
        db.record_fetch(user.id, Some("one"), "clash", "other")
            .await?
    );
    assert!(
        !db.record_fetch(user.id, Some("two"), "raw", "other")
            .await?
    );
    db.edit_devices(user.id, None, Some("one")).await?;
    assert!(
        db.record_fetch(user.id, Some("two"), "raw", "other")
            .await?
    );
    let data = db.subscription_activity(user.id).await?;
    assert_eq!(data["history"].as_array().map(Vec::len), Some(3));
    let edge = db
        .create_node(&CreateNodeRequest {
            name: "edge".into(),
            address: "192.0.2.1".into(),
            api_port: 9090,
            tags: vec![],
            country_code: None,
            lat: None,
            lon: None,
            allowed_ips: vec![],
        })
        .await?;
    let ib = db
        .create_inbound(
            local,
            &UpsertInboundRequest {
                tag: "private".into(),
                port: 8080,
                ..Default::default()
            },
        )
        .await?;
    let mut profile = didvan_db::cores::CoreProfile {
        id: uuid::Uuid::new_v4(),
        name: "EU".into(),
        revision: 0,
        node_ids: vec![edge.id],
        inbound_ids: vec![ib.id],
    };
    assert!(db.save_core(&profile).await?);
    assert!(!db.save_core(&profile).await?);
    assert!(!db.delete_core(profile.id).await?);
    assert_eq!(db.edge_inbounds(edge.id).await?, vec![ib.id]);
    profile.revision = 1;
    profile.node_ids.clear();
    assert!(db.save_core(&profile).await?);
    assert_eq!(db.edge_inbounds(edge.id).await?, vec![ib.id]);
    assert!(db.delete_core(profile.id).await?);
    Ok(())
}

#[tokio::test]
async fn operator_access_and_queued_renewal() -> Result {
    use didvan_shared::{AdminRole, CreatePlanPresetRequest};
    let db = Database::connect("sqlite::memory:").await?;
    let admin = db
        .create_admin("operator", "hash", AdminRole::Admin)
        .await?;
    let profile = didvan_db::management::AccessProfile {
        id: uuid::Uuid::new_v4(),
        name: "Monitor".into(),
        admins: vec![admin.id],
        permissions: [("users".into(), "read".into())].into(),
    };
    assert!(db.save_access(&profile).await?);
    assert_eq!(
        db.permission(admin.id, "users").await?.as_deref(),
        Some("read")
    );
    assert_eq!(
        db.permission(admin.id, "nodes").await?.as_deref(),
        Some("none")
    );
    assert!(!db.delete_access(profile.id).await?);
    let user = db
        .create_user(
            "test", None, "active", 0, None, None, 1, "token", "none", None,
        )
        .await?;
    let plan = db
        .create_plan_preset(&CreatePlanPresetRequest {
            name: "Month".into(),
            traffic_limit_gb: 1,
            expire_days: 30,
            ip_limit: 2,
            reset_strategy: "none".into(),
        })
        .await?;
    db.stage_plans(&[user.id], Some(plan.id), false).await?;
    assert_eq!(db.apply_plans().await?, 0);
    sqlx::query("UPDATE users SET status='limited',traffic_used_bytes=128")
        .execute(db.pool())
        .await?;
    assert_eq!(db.apply_plans().await?, 1);
    assert_eq!(db.apply_plans().await?, 0);
    let renewed = db.get_user_by_id(user.id).await?.ok_or("missing user")?;
    assert_eq!(renewed.traffic_limit_bytes, 1 << 30);
    assert_eq!(renewed.traffic_used_bytes, 0);
    assert!(renewed.expire_at.is_some());
    db.stage_plans(&[user.id], Some(plan.id), true).await?;
    assert_eq!(db.apply_plans().await?, 1);
    assert!(db.next_plans().await?.is_empty());
    Ok(())
}
