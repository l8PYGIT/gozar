use std::time::Duration;

use clap::Parser;
use didvan_shared::{AgentHeartbeatRequest, AgentSyncResponse, AgentTrafficReportRequest};
use sysinfo::System;
use tracing::{info, warn};

#[derive(Debug, Parser)]
#[command(
    name = "didvan-agent",
    version,
    about = "Gozar edge node daemon for thehole"
)]
struct AgentArgs {
    #[arg(
        long,
        env = "DIDVAN_CONTROLLER_URL",
        default_value = "http://127.0.0.1:8443"
    )]
    controller_url: String,
    #[arg(long, env = "DIDVAN_NODE_NAME", default_value = "edge-node")]
    node_name: String,
    #[arg(long, env = "DIDVAN_API_KEY")]
    api_key: Option<String>,
    #[arg(
        long,
        env = "DIDVAN_ZURVAN_API_URL",
        default_value = "http://127.0.0.1:9090"
    )]
    zurvan_api_url: String,
    #[arg(long, env = "DIDVAN_ZURVAN_TOKEN")]
    zurvan_token: Option<String>,
    #[arg(long, env = "DIDVAN_ZURVAN_CONFIG", default_value = "./zurvan.toml")]
    zurvan_config_path: String,
    #[arg(long, env = "DIDVAN_HEARTBEAT_SECS", default_value_t = 15)]
    heartbeat_secs: u64,
}

#[tokio::main]
#[allow(clippy::too_many_lines)]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let args = AgentArgs::parse();
    let ok_url = reqwest::Url::parse(&args.controller_url).is_ok_and(|url| {
        url.scheme() == "https"
            || (url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
    });
    if !ok_url
        || args.api_key.as_deref().is_none_or(str::is_empty)
        || args
            .zurvan_token
            .as_deref()
            .is_none_or(|t| t.trim().len() < 32)
        || !(5..=30).contains(&args.heartbeat_secs)
    {
        tracing::error!(
            "use a node key, private core token, HTTPS controller or loopback, and heartbeat interval of 5 to 30 seconds"
        );
        std::process::exit(1);
    }
    let base = args.controller_url.trim_end_matches('/');
    let heartbeat_url = format!("{base}/api/v1/agent/heartbeat");
    let sync_url = format!("{base}/api/v1/agent/sync");
    let traffic_url = format!("{base}/api/v1/agent/traffic/snapshot");
    let core = match didvan_zurvan::ZurvanApiClient::new(
        &args.zurvan_api_url,
        args.zurvan_token.as_deref(),
    ) {
        Ok(api) => api,
        Err(err) => {
            tracing::error!(%err, "invalid local API configuration");
            std::process::exit(1);
        }
    };
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut sys = System::new();
    let mut last_config = String::new();
    let mut ticker = tokio::time::interval(Duration::from_secs(args.heartbeat_secs.max(5)));
    info!(node = %args.node_name, controller = %heartbeat_url, "didvan-agent started");

    loop {
        ticker.tick().await;
        sys.refresh_cpu_usage();
        sys.refresh_memory();

        let (ledger, previous_lease) = match core.snapshot().await {
            Ok(snapshot) => {
                if !snapshot.durable {
                    warn!("durable core required");
                    continue;
                }
                let Some(parent) = snapshot.applied_lease else {
                    warn!("matching managed core version required");
                    continue;
                };
                let id = snapshot.runtime_id;
                let report = AgentTrafficReportRequest {
                    node_name: args.node_name.clone(),
                    snapshot,
                };
                let mut request = client.post(&traffic_url).json(&report);
                if let Some(key) = args.api_key.as_deref().filter(|s| !s.trim().is_empty()) {
                    request = request.bearer_auth(key.trim());
                }
                if let Err(err) = request
                    .send()
                    .await
                    .and_then(reqwest::Response::error_for_status)
                {
                    warn!(%err, "snapshot rejected, withholding renewal");
                    continue;
                }
                (id, parent)
            }
            Err(err) => {
                warn!(%err, "cannot read cumulative traffic snapshot");
                continue;
            }
        };

        let mut sync_req = client
            .get(&sync_url)
            .query(&[("ledger", ledger), ("previous_lease", previous_lease)]);
        if let Some(key) = args.api_key.as_deref().filter(|s| !s.trim().is_empty()) {
            sync_req = sync_req.bearer_auth(key.trim());
        }
        if let Ok(resp) = sync_req.send().await
            && resp.status().is_success()
            && let Ok(mut sync_data) = resp.json::<AgentSyncResponse>().await
            && sync_data.ledger == ledger
            && sync_data.previous_lease == previous_lease
        {
            let path = std::path::Path::new(&args.zurvan_config_path);
            let dir = path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or_else(|| std::path::Path::new("."));
            let result = async {
                use std::io::Write;
                let config = core
                    .local_config(&sync_data.config_toml, true)
                    .map_err(std::io::Error::other)?;
                sync_data.config_toml = config;
                core.apply_policy(&sync_data)
                    .await
                    .map_err(std::io::Error::other)?;
                if last_config != sync_data.config_toml {
                    let mut file = tempfile::NamedTempFile::new_in(dir)?;
                    file.write_all(sync_data.config_toml.as_bytes())?;
                    file.as_file().sync_all()?;
                    file.persist(path).map_err(|e| e.error)?;
                    last_config.clone_from(&sync_data.config_toml);
                }
                Ok::<_, std::io::Error>(())
            }
            .await;
            match result {
                Ok(()) => {
                    let (active_connections, online_users) = match core.health().await {
                        Ok(health) => (health.active_connections, health.online_users),
                        Err(err) => {
                            warn!(%err, "local core unavailable");
                            (0, std::collections::BTreeMap::new())
                        }
                    };

                    let payload = AgentHeartbeatRequest {
                        applied_lease: Some(sync_data.lease_id),
                        node_name: args.node_name.clone(),
                        active_connections,
                        cpu_percent: sys.global_cpu_usage(),
                        memory_used_bytes: sys.used_memory(),
                        online_users,
                    };
                    let mut req = client.post(&heartbeat_url).json(&payload);
                    if let Some(key) = args.api_key.as_deref().filter(|s| !s.trim().is_empty()) {
                        req = req.bearer_auth(key.trim());
                    }
                    if let Err(err) = req
                        .send()
                        .await
                        .and_then(reqwest::Response::error_for_status)
                    {
                        warn!(error = %err, "controller heartbeat failed; retrying next interval");
                    }
                }
                Err(err) => warn!(%err, "configuration sync failed, will retry"),
            }
        } else {
            warn!("no valid node policy, lease will expire");
        }
    }
}
