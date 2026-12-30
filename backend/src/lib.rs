mod chat;
mod config;
mod content;
mod http;
mod media;
mod music;
mod security;
use axum::{Json, Router, extract::State, response::IntoResponse};
pub use config::Config;
use http::{Error, Result};
use serde_json::{Value, json};
use sqlx::{
    PgPool,
    postgres::{PgConnectOptions, PgPoolOptions},
};
use std::{sync::Arc, time::Duration};

pub struct App {
    cfg: Config,
    pool: PgPool,
    client: reqwest::Client,
    limits: security::Windows,
    music: music::Cache,
    chat: chat::Limits,
}
type Shared = Arc<App>;

pub fn app(cfg: Config) -> std::result::Result<Router, Box<dyn std::error::Error>> {
    Ok(http::router(state(cfg)?))
}

fn state(cfg: Config) -> std::result::Result<Shared, Box<dyn std::error::Error>> {
    let mut url = url::Url::parse(&cfg.database)?;
    let mut simple = cfg.simple;
    let params = url
        .query_pairs()
        .filter(|(name, v)| {
            if name == "pgbouncer" {
                simple |= v.eq_ignore_ascii_case("true");
                false
            } else {
                true
            }
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect::<Vec<_>>();
    url.set_query(None);
    if !params.is_empty() {
        url.query_pairs_mut().extend_pairs(params);
    }
    let mut options = url
        .as_str()
        .parse::<PgConnectOptions>()?
        .options([("timezone", "UTC")]);
    if simple {
        options = options.statement_cache_capacity(0);
    }
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .min_connections(0)
        .idle_timeout(Duration::from_secs(120))
        .max_lifetime(Duration::from_secs(900))
        .acquire_timeout(Duration::from_secs(5))
        .connect_lazy_with(options);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("portfolio-api/0.1")
        .build()?;
    Ok(Arc::new(App {
        cfg,
        pool,
        client,
        limits: Default::default(),
        music: Default::default(),
        chat: Default::default(),
    }))
}

pub async fn serve() -> std::result::Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter("portfolio_api=info")
        .init();
    let cfg = Config::load()?;
    let listener = tokio::net::TcpListener::bind(&cfg.bind).await?;
    tracing::info!(address=%listener.local_addr()?,"backend listening");
    let state = state(cfg)?;
    axum::serve(listener, http::router(state.clone()))
        .with_graceful_shutdown(shutdown())
        .await?;
    state.pool.close().await;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        let mut term =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).unwrap();
        tokio::select! {_=tokio::signal::ctrl_c()=>{},_=term.recv()=>{}}
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}

// Provider replies have small JSON bodies. Never buffer arbitrary upstream data.
async fn upstream(req: reqwest::RequestBuilder) -> std::result::Result<Value, u16> {
    let start = std::time::Instant::now();
    let mut r = req.send().await.map_err(|_| {
        tracing::warn!("provider unavailable");
        502u16
    })?;
    tracing::info!(
        provider = r.url().host_str(),
        status = r.status().as_u16(),
        elapsed_ms = start.elapsed().as_millis() as u64,
        "provider response"
    );
    if !r.status().is_success() {
        return Err(r.status().as_u16());
    }
    let mut bytes = Vec::new();
    while let Some(c) = r.chunk().await.map_err(|_| 502u16)? {
        if bytes.len() + c.len() > 2 * 1024 * 1024 {
            return Err(502);
        }
        bytes.extend_from_slice(&c);
    }
    serde_json::from_slice(&bytes).map_err(|_| 502)
}

#[cfg(test)]
fn test_cfg() -> Config {
    Config::from_vars(
        &[
            ("NODE_ENV".into(), "test".into()),
            (
                "DATABASE_URL".into(),
                "postgres://127.0.0.1:1/unused".into(),
            ),
            ("BETTER_AUTH_SECRET".into(), "x".repeat(32)),
            ("CORS_ALLOWED_ORIGINS".into(), "https://site.test".into()),
        ]
        .into(),
    )
    .unwrap()
}
#[test]
fn service_port_and_preview_origins() {
    let mut vars = std::collections::HashMap::from([
        ("DATABASE_URL".into(), "postgres://localhost/test".into()),
        ("BETTER_AUTH_SECRET".into(), "x".repeat(32)),
        ("CORS_ALLOWED_ORIGINS".into(), "https://site.test".into()),
        ("VERCEL_ENV".into(), "preview".into()),
        ("VERCEL_URL".into(), "preview.vercel.app".into()),
        ("VERCEL_BRANCH_URL".into(), "branch.vercel.app".into()),
        ("PORT".into(), "80".into()),
    ]);
    let cfg = Config::from_vars(&vars).unwrap();
    assert_eq!(cfg.bind, "0.0.0.0:80");
    assert!(cfg.origins.contains("https://preview.vercel.app"));
    assert!(cfg.origins.contains("https://branch.vercel.app"));
    vars.insert("VERCEL_ENV".into(), "production".into());
    assert_eq!(Config::from_vars(&vars).unwrap().origins.len(), 1);
    vars.insert("PORT".into(), "0".into());
    assert!(Config::from_vars(&vars).is_err());
    vars.insert("RUST_BIND".into(), "127.0.0.1:3001".into());
    assert_eq!(Config::from_vars(&vars).unwrap().bind, "127.0.0.1:3001");
}

#[test]
fn config_inference() {
    let mut vars = std::collections::HashMap::from([
        ("DATABASE_URL".into(), "postgres://localhost/test".into()),
        ("BETTER_AUTH_SECRET".into(), "x".repeat(32)),
        ("CORS_ALLOWED_ORIGINS".into(), "https://site.test".into()),
        ("VERCEL_ENV".into(), "preview".into()),
        (
            "TURNSTILE_HOSTNAMES".into(),
            "localhost,127.0.0.1,site.test".into(),
        ),
        ("CHAT_IP_RPM".into(), "900".into()),
    ]);
    let cfg = Config::from_vars(&vars).unwrap();
    assert!(cfg.production());
    assert_eq!(cfg.hosts.len(), 1);
    assert_eq!(cfg.quotas, [12, 60, 5, 25, 10, 250]);
    vars.remove("BETTER_AUTH_SECRET");
    assert!(Config::from_vars(&vars).is_err());
}
