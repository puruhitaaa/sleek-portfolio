use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use portfolio_api::{Config, app};
use serde_json::{Value, json};
use std::collections::HashMap;
use tower::ServiceExt;
use wiremock::{Mock, MockServer, ResponseTemplate, matchers::path};

fn config() -> Config {
    let env = HashMap::from([
        (
            "DATABASE_URL".into(),
            "postgres://127.0.0.1:1/unused".into(),
        ),
        ("BETTER_AUTH_SECRET".into(), "x".repeat(32)),
        ("NODE_ENV".into(), "production".into()),
        ("CORS_ALLOWED_ORIGINS".into(), "https://site.test".into()),
        ("LISTENBRAINZ_USERNAME".into(), "demo".into()),
    ]);
    Config::from_vars(&env).unwrap()
}
async fn get(router: Router, path: &str, code: u16) -> Value {
    let response = router
        .oneshot(Request::get(path).body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), code);
    serde_json::from_slice(&to_bytes(response.into_body(), 1024 * 1024).await.unwrap()).unwrap()
}
#[tokio::test]
async fn health_and_routing_are_independent_of_database() {
    let api = app(config()).unwrap();
    assert_eq!(
        get(api.clone(), "/api/health///?q=1", 200).await["runtime"],
        "rust"
    );
    assert_eq!(
        get(api.clone(), "/api/unknown", 404).await["message"],
        "Not found"
    );
    let req = Request::builder()
        .method("OPTIONS")
        .uri("/api/posts/a")
        .header("Origin", "https://site.test")
        .body(Body::empty())
        .unwrap();
    let r = api.clone().oneshot(req).await.unwrap();
    assert_eq!(r.status(), StatusCode::NO_CONTENT);
    assert_eq!(r.headers()["allow"], "DELETE, GET, HEAD, OPTIONS, PUT");
    assert_eq!(
        r.headers()["access-control-allow-origin"],
        "https://site.test"
    );
    let req = Request::post("/api/health").body(Body::empty()).unwrap();
    let r = api.oneshot(req).await.unwrap();
    assert_eq!(r.status(), 405);
    assert_eq!(r.headers()["allow"], "GET, HEAD, OPTIONS");
}
#[tokio::test]
async fn production_chat_rejection_order() {
    let api = app(config()).unwrap();
    for (site, body, code) in [
        ("", "{}", 403),
        ("cross-site", "{}", 403),
        ("same-origin", "{", 400),
        (
            "same-origin",
            r#"{"message":"hello","turnstileToken":"test"}"#,
            503,
        ),
    ] {
        let r = api
            .clone()
            .oneshot(
                Request::post("/api/chat")
                    .header("sec-fetch-site", site)
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), code);
        assert_eq!(r.headers()["cache-control"], "no-store");
    }
    let r = api
        .oneshot(
            Request::post("/api/chat")
                .header("origin", "https://site.test")
                .body(Body::from("x".repeat(8193)))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r.status(), 413);
}
const SONG: &str = "/api/spotify/now-playing";
async fn music(
    primary: ResponseTemplate,
    second: Option<ResponseTemplate>,
) -> (Router, MockServer) {
    let server = MockServer::start().await;
    Mock::given(path("/1/user/demo/playing-now"))
        .respond_with(primary)
        .expect(1)
        .mount(&server)
        .await;
    if let Some(s) = second {
        Mock::given(path("/1/user/demo/listens"))
            .respond_with(s)
            .expect(1)
            .mount(&server)
            .await
    }
    let mut cfg = config();
    cfg.providers.music = server.uri();
    (app(cfg).unwrap(), server)
}
#[tokio::test]
async fn simultaneous_widget_requests_share_fetch() {
    let meta = json!({"track_name":"Song","artist_name":"Artist","mbid_mapping":{"caa_release_mbid":"11111111-aaaa-bbbb-cccc-123456789012","caa_id":123},"additional_info":{"origin_url":"javascript:bad","spotify_id":"https://example.org/song"}});
    let response = ResponseTemplate::new(200)
        .set_body_json(json!({"payload":{"listens":[{"track_metadata":meta}]}}))
        .set_delay(std::time::Duration::from_millis(30));
    let (api, server) = music(response, None).await;
    let (a, b) = tokio::join!(get(api.clone(), SONG, 200), get(api.clone(), SONG, 200));
    assert_eq!(a, b);
    assert_eq!(a["isPlaying"], true);
    assert_eq!(a["songURL"], "https://example.org/song");
    assert_eq!(
        a["imageURL"],
        "https://coverartarchive.org/release/11111111-aaaa-bbbb-cccc-123456789012/123-250.jpg"
    );
    for _ in 2..30 {
        get(api.clone(), SONG, 200).await;
    }
    get(api, SONG, 429).await;
    server.verify().await;
}
#[tokio::test]
async fn idle_degraded_and_hard_failure() {
    let idle = ResponseTemplate::new(200).set_body_json(json!({"payload":{"listens":[]}}));
    for fallback in [idle.clone(), ResponseTemplate::new(500)] {
        let (api, server) = music(idle.clone(), Some(fallback)).await;
        assert_eq!(get(api, SONG, 200).await, json!({"isPlaying":false}));
        server.verify().await;
    }
    let (api, server) = music(ResponseTemplate::new(500), None).await;
    get(api, SONG, 502).await;
    server.verify().await;
}
