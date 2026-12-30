//! Started exclusively by tests/parity/run.ts. No provider overrides in the application binary.
use portfolio_api::{Config, app};
#[tokio::test]
#[ignore = "requires a disposable database and the Bun provider fixture"]
async fn serve_fixture() {
    let mut cfg = Config::load().unwrap();
    assert_eq!(cfg.mode, "test");
    let base = std::env::var("MOCK_URL").unwrap();
    assert!(base.starts_with("http://127.0.0.1:"));
    cfg.providers.profanity = format!("{base}/");
    cfg.providers.cloud = base.clone();
    cfg.providers.turnstile = format!("{base}/turnstile/v0/siteverify");
    cfg.providers.gemini = base.clone();
    cfg.providers.music = base;
    let listener = tokio::net::TcpListener::bind(&cfg.bind).await.unwrap();
    axum::serve(listener, app(cfg).unwrap())
        .with_graceful_shutdown(async {
            use tokio::io::AsyncReadExt;
            let _ = tokio::io::stdin().read_u8().await;
        })
        .await
        .unwrap()
}
