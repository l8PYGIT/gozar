use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use didvan_db::{Database, SecretVault};
use didvan_server::build_router;
use didvan_server::state::AppState;
use didvan_server::telemetry::EventBus;
use didvan_shared::{AuthStatusResponse, LoginResponse, TotpEnrollResponse};
use didvan_zurvan::ZurvanBridge;
use tokio::sync::broadcast;
use tower::ServiceExt;

async fn test_app() -> axum::Router {
    let db = Database::connect("sqlite::memory:").await.ok();
    assert!(db.is_some());
    let Some(db) = db else {
        unreachable!()
    };
    let vault = SecretVault::generate_random();
    let (log_tx, _log_rx) = broadcast::channel(32);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .unwrap_or_else(|_| unreachable!());
    let addr = listener.local_addr().unwrap_or_else(|_| unreachable!());
    let stub = axum::Router::new()
        .route(
            "/health",
            axum::routing::get(|| async {
                axum::Json(
                    serde_json::json!({"status":"ok","version":"test","generation":1,
                "active_connections":0,"dynamic_users":0,"uptime_secs":0}),
                )
            }),
        )
        .route(
            "/api/v1/reconcile",
            axum::routing::post(|| async {
                axum::Json(serde_json::json!({"ok":true,"generation":2}))
            }),
        )
        .route(
            "/api/v1/users",
            axum::routing::post(|| async { axum::Json(serde_json::json!({"ok":true})) }),
        )
        .route(
            "/api/v1/users/{id}",
            axum::routing::delete(|| async { axum::Json(serde_json::json!({"removed":true})) }),
        );
    let dir = tempfile::tempdir().unwrap_or_else(|_| unreachable!());
    let config = dir.path().join("test.toml");
    tokio::spawn(async move {
        let _dir = dir;
        let _ = axum::serve(listener, stub).await;
    });
    let Ok(zurvan) = ZurvanBridge::new(
        "/nonexistent/zurvan",
        config.to_string_lossy(),
        format!("http://{addr}"),
        None,
        log_tx,
    ) else {
        unreachable!()
    };
    let state = AppState::new(
        db,
        vault,
        zurvan,
        EventBus::new(64),
        "/".to_owned(),
        Vec::new(),
        false,
    );
    build_router(state)
}

#[tokio::test]
async fn setup_login_totp_rbac_and_zurvan_status_flow() {
    let app = test_app().await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/status")
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(resp.status(), StatusCode::OK);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let status: AuthStatusResponse =
        serde_json::from_slice(&body).unwrap_or_else(|_| unreachable!());
    assert!(!status.initialized);
    assert!(!status.authenticated);

    let setup_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/setup")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"username":"zeth","password":"SuperSecretPassword123!"}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(setup_resp.status(), StatusCode::OK);

    let set_cookie = setup_resp
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned();
    assert!(set_cookie.starts_with("didvan_session="));

    let setup_bytes = axum::body::to_bytes(setup_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let login_res: LoginResponse =
        serde_json::from_slice(&setup_bytes).unwrap_or_else(|_| unreachable!());
    assert_eq!(login_res.admin.username, "zeth");
    assert_ne!(login_res.csrf_token, "");

    let enroll_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/2fa/enroll")
                .header(header::COOKIE, &set_cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(enroll_resp.status(), StatusCode::OK);
    let enroll_bytes = axum::body::to_bytes(enroll_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let enrolled: TotpEnrollResponse =
        serde_json::from_slice(&enroll_bytes).unwrap_or_else(|_| unreachable!());
    assert_eq!(enrolled.recovery_codes.len(), 8);

    let zurvan_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/zurvan/status")
                .header(header::COOKIE, &set_cookie)
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(zurvan_resp.status(), StatusCode::OK);

    let audit_resp = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/audit-logs")
                .header(header::COOKIE, &set_cookie)
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(audit_resp.status(), StatusCode::OK);
}

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn phases_7_to_14_inbounds_certs_routing_synth_and_public_sub() {
    let app = test_app().await;

    let setup_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/setup")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"username":"zeth","password":"SuperSecretPassword123!"}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(setup_resp.status(), StatusCode::OK);
    let cookie = setup_resp
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned();
    let setup_bytes = axum::body::to_bytes(setup_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let login_res: LoginResponse =
        serde_json::from_slice(&setup_bytes).unwrap_or_else(|_| unreachable!());

    let ib_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/inbounds")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"tag":"vless-main","allow_all_users":true,"protocol":"vless","listen":"0.0.0.0","port":443,"settings_json":"{\"flow\":\"xtls-rprx-vision\"}","tls_json":"{\"server_name\":\"www.cloudflare.com\"}","transport_json":"{}","sniff_enabled":true,"is_enabled":true}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(ib_resp.status(), StatusCode::CREATED);

    let conflict_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/inbounds")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"tag":"vless-dup","protocol":"vless","listen":"0.0.0.0","port":443,"settings_json":"{}","tls_json":"{}","transport_json":"{}","sniff_enabled":true,"is_enabled":true}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(conflict_resp.status(), StatusCode::CONFLICT);

    let cert_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/certificates")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"domain":"edge.didvan.local","provider":"self_signed","auto_renew":false}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(cert_resp.status(), StatusCode::CREATED);

    let synth_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/config/synthesize")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(synth_resp.status(), StatusCode::OK);
    let synth_bytes = axum::body::to_bytes(synth_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let synth_str = String::from_utf8_lossy(&synth_bytes);
    assert!(synth_str.contains("vless-main"));

    let sub_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/subscriptions")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"username":"alice","traffic_limit_gb":50,"expire_days":30,"ip_limit":2}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(sub_resp.status(), StatusCode::CREATED);
    let sub_bytes = axum::body::to_bytes(sub_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let sub: didvan_shared::SubscriptionProfile =
        serde_json::from_slice(&sub_bytes).unwrap_or_else(|_| unreachable!());

    let inbound:serde_json::Value=serde_json::from_slice(&axum::body::to_bytes(ib_resp.into_body(),usize::MAX).await.unwrap_or_else(|_|unreachable!())).unwrap_or_else(|_|unreachable!());
    let saved=app.clone().oneshot(Request::put("/api/v1/hosts")
        .header(header::CONTENT_TYPE,"application/json").header(header::COOKIE,&cookie)
        .header("x-csrf-token",&login_res.csrf_token)
        .body(Body::from(serde_json::json!({"version":0,"hosts":[{"id":uuid::Uuid::new_v4(),"inbound_id":inbound["id"],"profile":{"remark":"test","addresses":["a.test"]}}]}).to_string())).unwrap_or_else(|_|unreachable!())).await.unwrap_or_else(|_|unreachable!());
    assert_eq!(saved.status(),StatusCode::OK);
    let public_sub = app
        .oneshot(
            Request::builder()
                .uri(format!("/sub/{}", sub.sub_token))
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(public_sub.status(), StatusCode::OK);
    assert!(public_sub.headers().contains_key("subscription-userinfo"));
}

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn phases_15_to_24_users_fleet_route_trace_firewall_and_metrics() {
    let app = test_app().await;

    let setup_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/setup")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"username":"zeth","password":"SuperSecretPassword123!"}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(setup_resp.status(), StatusCode::OK);
    let cookie = setup_resp
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned();
    let setup_bytes = axum::body::to_bytes(setup_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let login_res: LoginResponse =
        serde_json::from_slice(&setup_bytes).unwrap_or_else(|_| unreachable!());

    let inbound = app.clone().oneshot(
        Request::builder().method(Method::POST).uri("/api/v1/inbounds")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::COOKIE, &cookie)
            .header("x-csrf-token", &login_res.csrf_token)
            .body(Body::from(r#"{"tag":"local","protocol":"vless","listen":"127.0.0.1","port":9443,"settings_json":"{}","tls_json":"{}","transport_json":"{}","sniff_enabled":false,"is_enabled":true}"#))
            .unwrap_or_else(|_| unreachable!())
    ).await.unwrap_or_else(|_| unreachable!());
    assert_eq!(inbound.status(), StatusCode::CREATED);
    let user_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"username":"bob","traffic_limit_gb":100,"on_hold_days":30,"ip_limit":2,"reset_strategy":"monthly"}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(user_resp.status(), StatusCode::CREATED);

    let node_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/nodes")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"name":"eu-fra-01","address":"198.51.100.10","api_port":9090,"tags":["EU-Edge"],"country_code":"DE","lat":50.11,"lon":8.68}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(node_resp.status(), StatusCode::CREATED);

    let unauth_hb = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/agent/heartbeat")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"node_name":"eu-fra-01","active_connections":12,"cpu_percent":14.5,"memory_used_bytes":25600000}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(unauth_hb.status(), StatusCode::UNAUTHORIZED);

    let hb_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/agent/heartbeat")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"node_name":"eu-fra-01","active_connections":12,"cpu_percent":14.5,"memory_used_bytes":25600000}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(hb_resp.status(), StatusCode::FORBIDDEN);

    let trace_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/diagnostics/route-trace")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(r#"{"domain":"example.com"}"#))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(trace_resp.status(), StatusCode::OK);

    let ban_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/firewall/bans")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"ip_address":"203.0.113.99","reason":"scanner","ttl_minutes":60}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(ban_resp.status(), StatusCode::CREATED);

    let metrics_resp = app
        .oneshot(
            Request::builder()
                .uri("/metrics")
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(metrics_resp.status(), StatusCode::OK);
    let metrics_bytes = axum::body::to_bytes(metrics_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let metrics_text = String::from_utf8_lossy(&metrics_bytes);
    assert!(metrics_text.contains("didvan_users_total 1"));
    assert!(metrics_text.contains("didvan_active_bans 1"));
}

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn phases_25_to_30_api_keys_openapi_encrypted_backup_and_migrator() {
    let app = test_app().await;

    let setup_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/setup")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"username":"zeth","password":"SuperSecretPassword123!"}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(setup_resp.status(), StatusCode::OK);
    let cookie = setup_resp
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned();
    let setup_bytes = axum::body::to_bytes(setup_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let login_res: LoginResponse =
        serde_json::from_slice(&setup_bytes).unwrap_or_else(|_| unreachable!());

    let key_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/system/api-keys")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(r#"{"name":"shop-bot","scope":"provisioning"}"#))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(key_resp.status(), StatusCode::CREATED);
    let key_bytes = axum::body::to_bytes(key_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let key_res: didvan_shared::CreateApiKeyResponse =
        serde_json::from_slice(&key_bytes).unwrap_or_else(|_| unreachable!());
    assert!(key_res.raw_token.starts_with("dv_live_"));

    let backup_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/system/backups")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(backup_resp.status(), StatusCode::CREATED);
    let backup_bytes = axum::body::to_bytes(backup_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let backup: didvan_shared::CreateBackupResponse =
        serde_json::from_slice(&backup_bytes).unwrap_or_else(|_| unreachable!());
    assert!(backup.encrypted_payload.starts_with("v1:"));

    let mig_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/system/migrate")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &login_res.csrf_token)
                .body(Body::from(
                    r#"{"source_panel":"marzban","payload_json":"{\"users\":[{\"username\":\"migrated_user\",\"data_limit\":1073741824}],\"inbounds\":[{\"tag\":\"migrated-vless\",\"protocol\":\"vless\",\"port\":8443}]}"}"#,
                ))
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(mig_resp.status(), StatusCode::OK);
    let mig_bytes = axum::body::to_bytes(mig_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let mig: didvan_shared::PanelMigrateResponse =
        serde_json::from_slice(&mig_bytes).unwrap_or_else(|_| unreachable!());
    assert_eq!(mig.imported_users, 1);
    assert_eq!(mig.imported_inbounds, 1);

    let openapi_resp = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/openapi.json")
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(openapi_resp.status(), StatusCode::OK);
}

#[tokio::test]
async fn public_sub_browser_and_client_negotiation_with_custom_panel_path() {
    let db = Database::connect("sqlite::memory:").await.ok();
    assert!(db.is_some());
    let Some(db) = db else {
        unreachable!()
    };
    let created = db
        .create_subscription(
            "alice",
            None,
            10 * 1024 * 1024 * 1024,
            None,
            3,
            "tok_browser_test_123",
            None,
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(created.sub_token, "tok_browser_test_123");

    let local=db.ensure_local_node().await.unwrap_or_else(|_|unreachable!());
    let request=serde_json::from_value(serde_json::json!({"tag":"test","protocol":"vless","listen":"127.0.0.1","port":443,"sniff_enabled":false,"is_enabled":true,"allow_all_users":true,"settings_json":"{}","tls_json":"{}","transport_json":"{}"})).unwrap_or_else(|_|unreachable!());
    let ib=db.create_inbound(local,&request).await.unwrap_or_else(|_|unreachable!());
    let catalog=serde_json::from_value(serde_json::json!({"version":0,"hosts":[{"id":uuid::Uuid::new_v4(),"inbound_id":ib.id,"profile":{"remark":"test","addresses":["a.test"]}}]})).unwrap_or_else(|_|unreachable!());
    assert!(db.save_catalog(&catalog).await.is_ok_and(|v|v));
    let vault = SecretVault::generate_random();
    let (log_tx, _log_rx) = broadcast::channel(32);
    let Ok(zurvan) = ZurvanBridge::new(
        "/nonexistent/zurvan",
        "/tmp/didvan-test-config.toml",
        "http://127.0.0.1:19998",
        None,
        log_tx,
    ) else {
        unreachable!()
    };
    let state = AppState::new(
        db,
        vault,
        zurvan,
        EventBus::new(64),
        "/secret-admin".to_owned(),
        vec![std::net::IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 1))],
        false,
    );
    let app = build_router(state);

    let browser_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/sub/tok_browser_test_123")
                .header(header::ACCEPT, "text/html,application/xhtml+xml,*/*;q=0.8")
                .header(
                    header::USER_AGENT,
                    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
                )
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(browser_resp.status(), StatusCode::OK);
    let ct = browser_resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(ct.contains("text/html"));
    let html_bytes = axum::body::to_bytes(browser_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let html = String::from_utf8_lossy(&html_bytes);
    assert!(html.contains("__DIDVAN_PUBLIC_SUB__=true"));

    let client_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/sub/tok_browser_test_123")
                .header(header::ACCEPT, "*/*")
                .header(header::USER_AGENT, "v2rayN/6.45")
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(client_resp.status(), StatusCode::OK);
    assert!(client_resp.headers().contains_key("subscription-userinfo"));
    let client_ct = client_resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(client_ct.contains("text/plain"));

    let explicit_fmt_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/sub/tok_browser_test_123?format=base64")
                .header(header::ACCEPT, "text/html")
                .header(header::USER_AGENT, "Mozilla/5.0 Chrome/131.0.0.0")
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(explicit_fmt_resp.status(), StatusCode::OK);
    assert!(explicit_fmt_resp.headers().contains_key("subscription-userinfo"));

    let portal_api_resp = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/public/sub/tok_browser_test_123")
                .body(Body::empty())
                .unwrap_or_else(|_| unreachable!()),
        )
        .await
        .unwrap_or_else(|_| unreachable!());
    assert_eq!(portal_api_resp.status(), StatusCode::OK);
    let portal_bytes = axum::body::to_bytes(portal_api_resp.into_body(), usize::MAX)
        .await
        .unwrap_or_else(|_| unreachable!());
    let portal: didvan_shared::PublicSubPortalData =
        serde_json::from_slice(&portal_bytes).unwrap_or_else(|_| unreachable!());
    assert_eq!(portal.username, "alice");
    assert_eq!(portal.ip_limit, 3);
    assert_eq!(portal.reset_strategy, "none");
    assert_eq!(portal.online_nodes, 1);
    assert!(portal.sub_url.ends_with("/sub/tok_browser_test_123"));
}

async fn admin_session(app: &axum::Router) -> Result<(String, LoginResponse), Box<dyn std::error::Error>> {
    use serde_json::json;
    let setup = app
        .clone()
        .oneshot(
            Request::post("/api/v1/auth/setup")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({"username":"tester","password":"SuperSecretPassword123!"}).to_string(),
                ))?,
        )
        .await?;
    let cookie = setup.headers()[header::SET_COOKIE]
        .to_str()?
        .split(';')
        .next()
        .unwrap_or_default()
        .to_owned();
    let login: LoginResponse =
        serde_json::from_slice(&axum::body::to_bytes(setup.into_body(), usize::MAX).await?)?;
    Ok((cookie, login))
}

async fn download(app:&axum::Router, token:&str, format:&str) -> Result<axum::response::Response,Box<dyn std::error::Error>> {
    Ok(app.clone().oneshot(Request::builder().uri(format!("/sub/{token}?format={format}"))
        .header(header::HOST, "panel.example").body(Body::empty())?).await?)
}

async fn empty_routes(app:&axum::Router,token:&str)->Result<(),Box<dyn std::error::Error>>{
    for fmt in ["raw","base64","clash","singbox","zurvan","xray"] {
        let response=download(app,token,fmt).await?;
        assert_eq!(response.status(),StatusCode::SERVICE_UNAVAILABLE,"{fmt}");
        assert_eq!(response.headers()[header::RETRY_AFTER],"15");
        assert_eq!(response.headers()[header::CACHE_CONTROL],"no-store");
    }
    Ok(())
}

#[tokio::test]
async fn node_edits_and_subscription_hosts() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::{Value, json};
    let app = test_app().await;
    let (cookie, login) = admin_session(&app).await?;
    let call = async |method: Method,
                      path: &str,
                      data: Value,
                      status: StatusCode|
           -> Result<Value, Box<dyn std::error::Error>> {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(format!("/api/v1/{path}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::COOKIE, &cookie)
                    .header("x-csrf-token", &login.csrf_token)
                    .body(Body::from(data.to_string()))?,
            )
            .await?;
        let actual = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await?;
        assert_eq!(actual, status, "{body:?}");
        Ok(if body.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&body)?
        })
    };
    let mut payload = json!({"name":"edge","address":"192.0.2.1","api_port":9090,"tags":[],"country_code":"DE","lat":50.0,"lon":8.0});
    let edge = call(Method::POST, "nodes", payload.clone(), StatusCode::CREATED).await?;
    let path = format!("nodes/{}", edge["id"].as_str().ok_or("missing id")?);
    payload["api_port"] = json!(0);
    call(Method::PUT, &path, payload.clone(), StatusCode::BAD_REQUEST).await?;
    payload["api_port"] = json!(9091);
    payload["name"] = json!("renamed");
    call(Method::PUT, &path, payload.clone(), StatusCode::NO_CONTENT).await?;
    let nodes = call(Method::GET, "nodes", Value::Null, StatusCode::OK).await?;
    assert_eq!(nodes[1]["id"], edge["id"]);
    assert_eq!(nodes[1]["name"], "renamed");
    assert_eq!(nodes[1]["api_port"], 9091);
    let local = nodes[0]["id"].as_str().ok_or("missing local")?;
    payload["name"] = json!("forbidden");
    call(
        Method::PUT,
        &format!("nodes/{local}"),
        payload,
        StatusCode::CONFLICT,
    )
    .await?;
    let ib=call(Method::POST,"inbounds",json!({"tag":"test","protocol":"vless","listen":"0.0.0.0","port":443,"settings_json":"{}","tls_json":"{}","transport_json":"{}","sniff_enabled":false,"allow_all_users":true,"is_enabled":true}),StatusCode::CREATED).await?;
    let inbound_path = format!("inbounds/{}", ib["id"].as_str().ok_or("missing id")?);
    let mut renamed = ib.clone();
    renamed["tag"] = json!("public-name");
    renamed["remark"] = json!("public-name");
    call(Method::PUT, &inbound_path, renamed.clone(), StatusCode::NO_CONTENT).await?;
    renamed["tag"] = json!("new-listener");
    call(Method::PUT, &inbound_path, renamed, StatusCode::CONFLICT).await?;
    let saved = call(Method::GET, "inbounds", Value::Null, StatusCode::OK).await?;
    assert_eq!(saved[0]["tag"], "test");
    assert_eq!(saved[0]["remark"], "public-name");
    let route = format!(
        "hosts/{local}/{}",
        ib["id"].as_str().ok_or("missing inbound")?
    );
    let sub = call(
        Method::POST,
        "subscriptions",
        json!({"username":"alice","traffic_limit_gb":50,"expire_days":30,"ip_limit":2}),
        StatusCode::CREATED,
    )
    .await?;
    let links = format!(
        "subscriptions/{}/uris",
        sub["sub_token"].as_str().ok_or("missing token")?
    );
    let hosts = json!([{"label":"First","address":"a.example.com","port":8443},{"label":"Second","address":"b.example.com","port":null}]);
    let body = json!({"hosts":hosts,"previous":[]});
    call(Method::PUT, &route, body.clone(), StatusCode::NO_CONTENT).await?;
    call(Method::PUT, &route, body, StatusCode::CONFLICT).await?;
    let uris = call(Method::GET, &links, Value::Null, StatusCode::OK).await?;
    assert!(uris[0]["uri"].to_string().contains("a.example.com:8443"));
    assert!(uris[1]["uri"].to_string().contains("b.example.com:443"));
    let token = sub["sub_token"].as_str().ok_or("missing token")?;
    for fmt in ["raw","base64","clash","singbox","zurvan"] {
        assert_eq!(download(&app,token,fmt).await?.status(),StatusCode::OK,"{fmt}");
    }
    assert_eq!(download(&app,token,"xray").await?.status(),StatusCode::NOT_ACCEPTABLE);
    call(
        Method::PUT,
        &route,
        json!({"previous":hosts,"hosts":[]}),
        StatusCode::NO_CONTENT,
    )
    .await?;
    let restored = call(Method::GET, &links, Value::Null, StatusCode::OK).await?;
    assert_eq!(restored.as_array().map(Vec::len), Some(0));
    empty_routes(&app,token).await
}

#[tokio::test]
async fn catalog_publication_and_concurrency() -> Result<(), Box<dyn std::error::Error>> {
    use serde_json::{Value, json};
    let app = test_app().await;
    let (cookie, login) = admin_session(&app).await?;
    let call = async |method: Method,
                      path: &str,
                      data: Value,
                      status: StatusCode|
           -> Result<Value, Box<dyn std::error::Error>> {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(format!("/api/v1/{path}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::COOKIE, &cookie)
                    .header("x-csrf-token", &login.csrf_token)
                    .body(Body::from(data.to_string()))?,
            )
            .await?;
        let actual = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await?;
        assert_eq!(actual, status, "{body:?}");
        Ok(if body.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&body)?
        })
    };
    let ib=call(Method::POST,"inbounds",json!({"tag":"test","protocol":"vless","listen":"0.0.0.0","port":443,"settings_json":"{}","tls_json":"{}","transport_json":"{\"type\":\"ws\"}","sniff_enabled":false,"allow_all_users":true,"is_enabled":true}),StatusCode::CREATED).await?;
    let sub = call(
        Method::POST,
        "subscriptions",
        json!({"username":"alice","traffic_limit_gb":50,"expire_days":30,"ip_limit":2}),
        StatusCode::CREATED,
    )
    .await?;
    let links = format!(
        "subscriptions/{}/uris",
        sub["sub_token"].as_str().ok_or("missing token")?
    );
    let mut data = json!({"version":0,"hosts":[{"id":uuid::Uuid::new_v4(),"inbound_id":ib["id"],"profile":{"remark":"A","addresses":["a.example","b.example"],"port":8443,"path":"/test","security":"tls","sni":["one.example"]}},{"id":uuid::Uuid::new_v4(),"inbound_id":ib["id"],"profile":{"remark":"B","addresses":["c.example"],"statuses":["on_hold"]}}]});
    let mut next = call(Method::PUT, "hosts", data.clone(), StatusCode::OK).await?;
    call(Method::PUT, "hosts", data.clone(), StatusCode::CONFLICT).await?;
    let uris = call(Method::GET, &links, Value::Null, StatusCode::OK).await?;
    assert_eq!(uris.as_array().map(Vec::len), Some(1));
    let uri = uris[0]["uri"].as_str().ok_or("missing uri")?;
    assert!(uri.contains("a.example:8443") || uri.contains("b.example:8443"));
    assert!(uri.contains("sni=one.example") && uri.contains("path=%2Ftest"));
    let template=uuid::Uuid::new_v4();
    call(Method::PUT,"client-templates",json!([{"id":template,"name":"Mobile","format":"singbox","label":"{INDEX} {NAME} {USERNAME}","port":8080,"interval":6,"shuffle":false}]),StatusCode::OK).await?;
    let token=sub["sub_token"].as_str().ok_or("missing token")?;
    let response=app.clone().oneshot(Request::builder().uri(format!("/sub/{token}?format=profile-{template}")).header(header::HOST,"panel.example").body(Body::empty())?).await?;
    assert_eq!(response.status(),StatusCode::OK);
    assert_eq!(response.headers()["profile-update-interval"],"6");
    let config:Value=serde_json::from_slice(&axum::body::to_bytes(response.into_body(),usize::MAX).await?)?;
    assert_eq!(config["inbounds"][0]["listen_port"],8080);
    assert_eq!(config["outbounds"][0]["tag"],"1 A alice");
    next["hosts"][0]["profile"]["disabled"] = json!(true);
    data = call(Method::PUT, "hosts", next, StatusCode::OK).await?;
    assert_eq!(
        call(Method::GET, &links, Value::Null, StatusCode::OK).await?,
        json!([])
    );
    data["hosts"][0]["profile"]["addresses"] = json!(["bad/path"]);
    call(Method::PUT, "hosts", data, StatusCode::BAD_REQUEST).await?;
    Ok(())
}

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn pasarguard_parity_preview_rbac_bulk_probe_and_backup()
-> Result<(), Box<dyn std::error::Error>> {
    use serde_json::{Value, json};
    let app = test_app().await;
    let (cookie, login) = admin_session(&app).await?;
    let call = async |method: Method,
                      path: &str,
                      data: Value,
                      status: StatusCode|
           -> Result<Value, Box<dyn std::error::Error>> {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(format!("/api/v1/{path}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::COOKIE, &cookie)
                    .header("x-csrf-token", &login.csrf_token)
                    .body(Body::from(data.to_string()))?,
            )
            .await?;
        let actual = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await?;
        assert_eq!(actual, status, "{body:?}");
        Ok(if body.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&body)?
        })
    };

    let ib = call(
        Method::POST,
        "inbounds",
        json!({"tag":"eu-xhttp","protocol":"vless","listen":"0.0.0.0","port":443,"settings_json":"{}","tls_json":"{\"security\":\"tls\",\"enabled\":true}","transport_json":"{\"type\":\"xhttp\",\"path\":\"/edge\"}","sniff_enabled":false,"allow_all_users":true,"is_enabled":true}),
        StatusCode::CREATED,
    )
    .await?;
    let sub = call(
        Method::POST,
        "subscriptions",
        json!({"username":"bob","traffic_limit_gb":20,"expire_days":15,"ip_limit":2}),
        StatusCode::CREATED,
    )
    .await?;
    let user_id = sub["id"].as_str().ok_or("missing user id")?;
    let active_host_id = uuid::Uuid::new_v4();
    let disabled_host_id = uuid::Uuid::new_v4();
    let expired_host_id = uuid::Uuid::new_v4();
    call(
        Method::PUT,
        "hosts",
        json!({
            "version": 0,
            "hosts": [
                {
                    "id": active_host_id,
                    "inbound_id": ib["id"],
                    "profile": {
                        "remark": "EU · {USERNAME} · {DATA_LEFT}",
                        "addresses": ["eu1.example.com", "eu2.example.com"],
                        "port": 8443,
                        "allow_insecure": true,
                        "xhttp_mode": "packet-up",
                        "statuses": ["active"]
                    }
                },
                {
                    "id": disabled_host_id,
                    "inbound_id": ib["id"],
                    "profile": {
                        "remark": "Disabled Host",
                        "addresses": ["off.example.com"],
                        "disabled": true
                    }
                },
                {
                    "id": expired_host_id,
                    "inbound_id": ib["id"],
                    "profile": {
                        "remark": "Renew Notice · {USERNAME}",
                        "addresses": ["renew.example.com"],
                        "statuses": ["expired"]
                    }
                }
            ]
        }),
        StatusCode::OK,
    )
    .await?;

    let preview = call(
        Method::GET,
        &format!("hosts/preview/{user_id}"),
        Value::Null,
        StatusCode::OK,
    )
    .await?;
    assert_eq!(preview["effective_status"], "active");
    assert_eq!(preview["published"].as_array().map(Vec::len), Some(1));
    let published_uri = preview["published"][0]["uri"].as_str().ok_or("missing uri")?;
    assert!(published_uri.contains("mode=packet-up"));
    assert!(published_uri.contains("allowInsecure=1"));
    let excluded = preview["excluded"].as_array().ok_or("missing excluded")?;
    assert_eq!(excluded.len(), 2);
    assert!(excluded.iter().any(|e| e["reason"] == "disabled_host"));
    assert!(excluded.iter().any(|e| e["reason"] == "status_mismatch"));

    call(
        Method::PUT,
        &format!("users/{user_id}"),
        json!({"status":"expired"}),
        StatusCode::OK,
    )
    .await?;
    let token = sub["sub_token"].as_str().ok_or("missing token")?;
    let exp_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/sub/{token}?format=raw"))
                .header(header::HOST, "panel.example")
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(exp_resp.status(), StatusCode::OK);
    let exp_body = String::from_utf8(
        axum::body::to_bytes(exp_resp.into_body(), usize::MAX)
            .await?
            .to_vec(),
    )?;
    assert!(exp_body.contains("renew.example.com"));
    assert!(!exp_body.contains("eu1.example.com"));

    call(
        Method::POST,
        "users/bulk",
        json!({"ids":[user_id],"action":"extend_expire","delta_days":30}),
        StatusCode::NO_CONTENT,
    )
    .await?;
    call(
        Method::POST,
        "users/bulk",
        json!({"ids":[user_id],"action":"add_data","delta_gb":10}),
        StatusCode::NO_CONTENT,
    )
    .await?;
    let old_token = token.to_owned();
    call(
        Method::POST,
        "users/bulk",
        json!({"ids":[user_id],"action":"revoke_sub"}),
        StatusCode::NO_CONTENT,
    )
    .await?;
    let users = call(Method::GET, "users", Value::Null, StatusCode::OK).await?;
    let bob = users
        .as_array()
        .and_then(|arr| arr.iter().find(|u| u["username"] == "bob"))
        .ok_or("missing bob")?;
    assert_eq!(bob["status"], "active");
    assert_eq!(bob["traffic_limit_bytes"], 30_i64 << 30);
    assert_ne!(bob["sub_token"].as_str(), Some(old_token.as_str()));

    let operator = call(
        Method::POST,
        "admins",
        json!({"username":"hostops","password":"Password123!","role":"admin"}),
        StatusCode::CREATED,
    )
    .await?;
    let profile_id = uuid::Uuid::new_v4();
    call(
        Method::PUT,
        "access-profiles",
        json!({
            "id": profile_id,
            "name": "Host Editor",
            "permissions": {"hosts": "read", "monitoring": "read"},
            "admins": [operator["id"]]
        }),
        StatusCode::NO_CONTENT,
    )
    .await?;
    let op_login = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({"username":"hostops","password":"Password123!"}).to_string(),
                ))?,
        )
        .await?;
    assert_eq!(op_login.status(), StatusCode::OK);
    let op_cookie = op_login
        .headers()
        .get(header::SET_COOKIE)
        .ok_or("missing op cookie")?
        .to_str()?
        .split(';')
        .next()
        .ok_or("bad cookie")?
        .to_owned();
    let op_login_body: Value = serde_json::from_slice(
        &axum::body::to_bytes(op_login.into_body(), usize::MAX).await?,
    )?;
    let op_csrf = op_login_body["csrf_token"].as_str().ok_or("missing csrf")?;

    let op_hosts = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/hosts")
                .header(header::COOKIE, &op_cookie)
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(op_hosts.status(), StatusCode::OK);

    let op_hosts_write = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/v1/hosts")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &op_cookie)
                .header("x-csrf-token", op_csrf)
                .body(Body::from(json!({"version":1,"hosts":[]}).to_string()))?,
        )
        .await?;
    assert_eq!(op_hosts_write.status(), StatusCode::FORBIDDEN);

    let perms = call(Method::GET, "auth/permissions", Value::Null, StatusCode::OK).await?;
    assert_eq!(perms["is_super_admin"], true);

    let probes = call(Method::POST, "nodes/probe", Value::Null, StatusCode::OK).await?;
    assert!(!probes.as_array().is_none_or(Vec::is_empty));

    let logs = call(Method::GET, "zurvan/logs", Value::Null, StatusCode::OK).await?;
    assert!(logs.is_array());
    let geo = call(Method::GET, "zurvan/geofiles", Value::Null, StatusCode::OK).await?;
    assert!(geo["rule_sets"].is_array());

    call(
        Method::POST,
        "inbound-groups",
        json!({"name":"VIP","description":"VIP group","is_disabled":false,"inbound_ids":[ib["id"]]}),
        StatusCode::CREATED,
    )
    .await?;
    let backup = call(Method::POST, "system/backups", Value::Null, StatusCode::CREATED).await?;
    assert!(backup["encrypted_payload"].as_str().is_some_and(|s| !s.is_empty()));
    Ok(())
}

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn local_node_assignment_split_ip_hosts_and_sub_branding()
-> Result<(), Box<dyn std::error::Error>> {
    use serde_json::{Value, json};
    let app = test_app().await;
    let (cookie, login) = admin_session(&app).await?;
    let call = async |method: Method,
                      path: &str,
                      data: Value,
                      status: StatusCode|
           -> Result<Value, Box<dyn std::error::Error>> {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(format!("/api/v1/{path}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::COOKIE, &cookie)
                    .header("x-csrf-token", &login.csrf_token)
                    .body(Body::from(data.to_string()))?,
            )
            .await?;
        let actual = response.status();
        let body = axum::body::to_bytes(response.into_body(), usize::MAX).await?;
        assert_eq!(actual, status, "{path}: {}", String::from_utf8_lossy(&body));
        Ok(if body.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&body)?
        })
    };

    let inbound = call(
        Method::POST,
        "inbounds",
        json!({
            "tag": "split-host-test",
            "remark": "Split Test",
            "protocol": "vless",
            "listen": "0.0.0.0",
            "port": 18443,
            "sniff_enabled": false,
            "is_enabled": true,
            "allow_all_users": true,
            "share_address_strategy": "custom",
            "share_host_override": "198.51.100.10",
            "settings_json": "{\"encryption\":\"none\",\"decryption\":\"none\"}",
            "tls_json": json!({
                "security": "tls",
                "enabled": true,
                "certificate_path": "/tmp/cert.pem",
                "key_path": "/tmp/key.pem",
                "server_names": ["www.microsoft.com"],
                "alpn": ["h2"],
                "fingerprint": "chrome"
            }).to_string(),
            "transport_json": json!({
                "type": "xhttp",
                "path": "/splitpath",
                "mode": "stream-up",
                "download_settings": {
                    "server": "198.51.100.20",
                    "server_name": "www.microsoft.com"
                }
            }).to_string()
        }),
        StatusCode::CREATED,
    )
    .await?;

    let inbound_id = inbound["id"].as_str().ok_or("missing split id")?;
    let user = call(
        Method::POST,
        "users",
        json!({"username":"splituser","traffic_limit_bytes":0,"ip_limit":0,"reset_strategy":"no_reset","inbound_ids":[inbound_id]}),
        StatusCode::CREATED,
    )
    .await?;
    let token = user["sub_token"].as_str().ok_or("missing token")?;

    let initial_assignments =
        call(Method::GET, "nodes/assignments", Value::Null, StatusCode::OK).await?;
    let local_id = initial_assignments["nodes"]
        .as_array()
        .and_then(|arr| arr.iter().find(|n| n["is_local"] == true))
        .and_then(|n| n["node_id"].as_str())
        .ok_or("missing local node id")?
        .to_owned();

    call(
        Method::PATCH,
        "nodes/assignments",
        json!([{"node_id": local_id, "inbound_id": inbound_id, "enabled": false}]),
        StatusCode::NO_CONTENT,
    )
    .await?;
    let assignments = call(Method::GET, "nodes/assignments", Value::Null, StatusCode::OK).await?;
    let local_row = assignments["nodes"]
        .as_array()
        .and_then(|arr| arr.iter().find(|n| n["is_local"] == true))
        .ok_or("missing local row")?;
    assert!(
        !local_row["inbound_ids"]
            .as_array()
            .is_some_and(|ids| ids.iter().any(|v| v == inbound_id))
    );
    call(
        Method::PATCH,
        "nodes/assignments",
        json!([{"node_id": local_id, "inbound_id": inbound_id, "enabled": true}]),
        StatusCode::NO_CONTENT,
    )
    .await?;

    let host_id = uuid::Uuid::new_v4();
    let catalog = call(Method::GET, "hosts", Value::Null, StatusCode::OK).await?;
    call(
        Method::PUT,
        "hosts",
        json!({
            "version": catalog["version"],
            "hosts": [{
                "id": host_id,
                "inbound_id": inbound_id,
                "legacy_node_id": null,
                "profile": {
                    "remark": "Split Custom · {USERNAME}",
                    "addresses": ["203.0.113.10"],
                    "port": 20443,
                    "download_addresses": ["203.0.113.20"],
                    "download_sni": "cdn.example.com",
                    "download_port": 24443
                }
            }]
        }),
        StatusCode::OK,
    )
    .await?;

    call(
        Method::PUT,
        "subscriptions/settings",
        json!({
            "profile_title": "گذر VIP",
            "support_url": "https://t.me/gozar_support",
            "profile_web_page_url": "https://gozar.example",
            "announce": "خوش آمدید",
            "update_interval_hours": 6,
            "shuffle_configs": true
        }),
        StatusCode::OK,
    )
    .await?;

    let xray_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/sub/{token}?format=xray"))
                .header(header::HOST, "panel.example")
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(xray_resp.status(), StatusCode::OK);
    assert!(
        xray_resp
            .headers()
            .get("profile-title")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("base64:"))
    );
    assert_eq!(
        xray_resp
            .headers()
            .get("support-url")
            .and_then(|v| v.to_str().ok()),
        Some("https://t.me/gozar_support")
    );
    assert_eq!(
        xray_resp
            .headers()
            .get("profile-update-interval")
            .and_then(|v| v.to_str().ok()),
        Some("6")
    );
    let xray_body: Value = serde_json::from_slice(
        &axum::body::to_bytes(xray_resp.into_body(), usize::MAX).await?,
    )?;
    assert_eq!(xray_body["remarks"], "Split Custom · splituser");
    assert_eq!(xray_body["outbounds"][0]["settings"]["address"], "203.0.113.10");
    assert_eq!(xray_body["outbounds"][0]["settings"]["port"], 20443);
    assert_eq!(
        xray_body["outbounds"][0]["streamSettings"]["xhttpSettings"]["downloadSettings"]["address"],
        "203.0.113.20"
    );
    assert_eq!(
        xray_body["outbounds"][0]["streamSettings"]["xhttpSettings"]["downloadSettings"]["port"],
        24443
    );
    assert_eq!(
        xray_body["outbounds"][0]["streamSettings"]["xhttpSettings"]["downloadSettings"]["tlsSettings"]["serverName"],
        "cdn.example.com"
    );

    let no_host_ib = call(
        Method::POST,
        "inbounds",
        json!({
            "tag": "no-host-inbound",
            "remark": "Hidden Without Host",
            "protocol": "vless",
            "listen": "0.0.0.0",
            "port": 19443,
            "sniff_enabled": false,
            "is_enabled": true,
            "allow_all_users": true,
            "settings_json": "{}",
            "tls_json": "{\"security\":\"none\",\"enabled\":false}",
            "transport_json": "{\"type\":\"tcp\"}"
        }),
        StatusCode::CREATED,
    )
    .await?;
    assert!(no_host_ib["id"].is_string());

    let catalog2 = call(Method::GET, "hosts", Value::Null, StatusCode::OK).await?;
    call(
        Method::PUT,
        "hosts",
        json!({
            "version": catalog2["version"],
            "hosts": [{
                "id": host_id,
                "inbound_id": inbound_id,
                "legacy_node_id": null,
                "profile": {
                    "remark": "ExactLabelOnly",
                    "addresses": ["203.0.113.10"],
                    "port": 20443
                }
            }]
        }),
        StatusCode::OK,
    )
    .await?;
    let raw_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/sub/{token}?format=raw"))
                .header(header::HOST, "panel.example")
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(raw_resp.status(), StatusCode::OK);
    let raw_body = String::from_utf8(
        axum::body::to_bytes(raw_resp.into_body(), usize::MAX)
            .await?
            .to_vec(),
    )?;
    assert_eq!(raw_body.lines().count(), 1, "{raw_body}");
    assert!(raw_body.trim().ends_with("#ExactLabelOnly"), "{raw_body}");
    assert!(!raw_body.contains("splituser"), "{raw_body}");
    assert!(!raw_body.contains("Hidden"), "{raw_body}");
    Ok(())
}
