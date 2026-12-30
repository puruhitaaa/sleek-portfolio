use crate::{
    security::{self, User},
    *,
};
use axum::{
    body::to_bytes,
    extract::{MatchedPath, Path, Request},
    http::{HeaderMap, StatusCode, header},
    response::Response,
    routing::any,
};
use std::collections::HashMap;

pub type Result<T = Value> = std::result::Result<T, Error>;
#[derive(Debug, thiserror::Error)]
#[error("{1}")]
pub struct Error(pub u16, pub String, pub Option<u64>);
impl Error {
    pub fn new(code: u16, msg: &str) -> Self {
        Self(code, msg.into(), None)
    }
    pub fn bad(msg: &str) -> Self {
        Self::new(400, msg)
    }
    pub fn limited(msg: &str, secs: u64) -> Self {
        Self(429, msg.into(), Some(secs.max(1)))
    }
}
impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        tracing::error!(kind=?std::mem::discriminant(&e),"database operation failed");
        Self::new(500, "Internal server error")
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let mut r = (
            StatusCode::from_u16(self.0).unwrap(),
            Json(json!({"message":self.1})),
        )
            .into_response();
        if let Some(t) = self.2 {
            r.headers_mut().insert(header::RETRY_AFTER, t.into());
        }
        r
    }
}
const ROUTES: &[(&str, &str)] = &[
    ("/api/health", "GET, HEAD, OPTIONS"),
    ("/api/bio", "GET, HEAD, OPTIONS, PUT"),
    ("/api/guestbook", "GET, HEAD, OPTIONS, POST"),
    ("/api/guestbook/{id}", "DELETE, OPTIONS, PUT"),
    ("/api/logs", "GET, HEAD, OPTIONS, POST"),
    ("/api/logs/{id}", "DELETE, OPTIONS, PUT"),
    ("/api/logs/{id}/publish", "OPTIONS, PATCH"),
    ("/api/posts", "GET, HEAD, OPTIONS, POST"),
    ("/api/posts/{id}", "DELETE, GET, HEAD, OPTIONS, PUT"),
    ("/api/posts/{id}/pin", "OPTIONS, PATCH"),
    ("/api/posts/{id}/publish", "OPTIONS, PATCH"),
    ("/api/projects", "GET, HEAD, OPTIONS, POST"),
    ("/api/projects/{id}", "DELETE, OPTIONS, PUT"),
    ("/api/projects/{id}/pin", "OPTIONS, PATCH"),
    ("/api/projects/{id}/publish", "OPTIONS, PATCH"),
    ("/api/cloudinary/sign", "OPTIONS, POST"),
    ("/api/cloudinary/upload", "OPTIONS, POST"),
    ("/api/cloudinary/delete", "OPTIONS, POST"),
    ("/api/spotify/now-playing", "GET, HEAD, OPTIONS"),
    ("/api/chat", "OPTIONS, POST"),
];
pub fn router(app: Shared) -> Router {
    let mut routes = Router::new();
    for &(path, allow) in ROUTES {
        routes = routes.route(
            path,
            any(move |state, params, req| handle(state, params, req, path, allow)),
        );
    }
    let api = routes
        .route("/_ready", axum::routing::get(ready))
        .fallback(|| async { Error::new(404, "Not found") })
        .layer(tower_http::catch_panic::CatchPanicLayer::custom(|_| {
            Error::new(500, "Internal server error").into_response()
        }))
        .layer(axum::middleware::from_fn_with_state(app.clone(), cors))
        .with_state(app);
    // Normalize before route selection, keeping the query and encoded path intact.
    Router::new()
        .fallback_service(api)
        .layer(axum::middleware::from_fn(
            |mut req: Request, next: axum::middleware::Next| async move {
                let path = req.uri().path().trim_end_matches('/');
                if !path.is_empty() && path.len() != req.uri().path().len() {
                    let mut raw = path.to_owned();
                    if let Some(query) = req.uri().query() {
                        raw.push('?');
                        raw.push_str(query);
                    }
                    *req.uri_mut() = raw.parse().unwrap();
                }
                next.run(req).await
            },
        ))
}

async fn ready(State(app): State<Shared>) -> StatusCode {
    if matches!(
        tokio::time::timeout(
            Duration::from_secs(2),
            sqlx::query("SELECT 1").execute(&app.pool)
        )
        .await,
        Ok(Ok(_))
    ) {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    }
}
async fn cors(State(app): State<Shared>, req: Request, next: axum::middleware::Next) -> Response {
    let start = std::time::Instant::now();
    let id = cuid2::create_id();
    let method = req.method().clone();
    let path = req
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str().to_owned())
        .unwrap_or_else(|| "unknown".into());
    let origin = req
        .headers()
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .and_then(security::origin)
        .filter(|o| app.cfg.origins.contains(o));
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.insert("x-request-id", id.parse().unwrap());
    h.append(header::VARY, "Origin".parse().unwrap());
    if let Some(o) = origin {
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o.parse().unwrap());
        h.insert(
            header::ACCESS_CONTROL_ALLOW_CREDENTIALS,
            "true".parse().unwrap(),
        );
        h.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            "GET, POST, PUT, PATCH, DELETE, OPTIONS".parse().unwrap(),
        );
        h.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            "Content-Type, Authorization".parse().unwrap(),
        );
        h.insert(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Retry-After".parse().unwrap(),
        );
    }
    tracing::info!(
        request_id=id,method=%method,route = path,
        status = res.status().as_u16(),
        elapsed_ms = start.elapsed().as_millis() as u64,
        "request"
    );
    res
}

async fn handle(
    State(app): State<Shared>,
    Path(params): Path<HashMap<String, String>>,
    req: Request,
    path: &'static str,
    allow: &'static str,
) -> Response {
    let verb = req.method().as_str().to_owned();
    if verb == "OPTIONS" || !allow.split(", ").any(|v| v == verb) {
        let mut res = if verb == "OPTIONS" {
            StatusCode::NO_CONTENT.into_response()
        } else {
            Error::new(405, "Method not allowed").into_response()
        };
        res.headers_mut()
            .insert(header::ALLOW, allow.parse().unwrap());
        return res;
    }
    let method = if verb == "HEAD" { "GET" } else { &verb };
    let mut res = process(
        &app,
        method,
        path,
        params.get("id").map_or("", String::as_str),
        req,
    )
    .await
    .map(Json)
    .into_response();
    if matches!(path, "/api/chat" | "/api/cloudinary/sign")
        || method == "GET"
            && matches!(
                path,
                "/api/health" | "/api/logs" | "/api/posts" | "/api/posts/{id}" | "/api/projects"
            )
    {
        res.headers_mut()
            .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    }
    res
}

pub struct Input<'a> {
    pub method: &'a str,
    pub path: &'a str,
    pub id: &'a str,
    pub user: User,
    pub query: HashMap<String, String>,
    pub body: Value,
}
impl Input<'_> {
    pub fn param(&self, k: &str) -> &str {
        self.query.get(k).map_or("", String::as_str)
    }
    pub fn field(&self, k: &str) -> &str {
        self.body[k].as_str().unwrap_or_default()
    }
    pub fn optional(&self, k: &str) -> Result<Option<&str>> {
        match &self.body[k] {
            Value::Null => Ok(None),
            Value::String(s) => Ok(Some(s)),
            _ => Err(Error::bad("Invalid JSON request body")),
        }
    }
}
async fn process(app: &App, method: &str, path: &str, id: &str, req: Request) -> Result {
    let (parts, body) = req.into_parts();
    let h = &parts.headers;
    let write = method != "GET";
    let chat = path == "/api/chat";
    if write {
        security::guard(&app.cfg, h, chat)?;
    }
    let user = if chat || matches!(path, "/api/health" | "/api/bio" | "/api/guestbook") && !write {
        User::default()
    } else {
        security::resolve(app, h).await
    };
    let resource = path.split('/').nth(2).unwrap();
    if write && !chat {
        if user.id.is_empty() {
            return Err(Error::new(401, "Unauthorized"));
        }
        if resource != "guestbook" && !user.admin {
            return Err(Error::new(403, "Forbidden"));
        }
    }
    if !chat && (write || resource == "spotify") {
        let (key, max) = match (resource, method) {
            ("guestbook", "POST") => ("guestbook:create", 5),
            ("guestbook", "PUT") => ("guestbook:update", 10),
            ("guestbook", _) => ("guestbook:delete", 20),
            ("cloudinary", _) if !path.ends_with("/delete") => ("/api/cloudinary/upload", 20),
            ("bio", _) => (path, 20),
            _ => (resource, 30),
        };
        let subject = if user.id.is_empty() {
            format!("ip:{}", security::ip(&app.cfg, h))
        } else {
            format!("user:{}", user.id)
        };
        app.limits.check(format!("{key}:{subject}"), max)?;
    }
    if path.contains("{id}") && !(1..=64).contains(&id.chars().count()) {
        return Err(Error::bad(match resource {
            "guestbook" => "Invalid comment ID",
            "posts" => "Invalid post ID",
            "logs" => "Invalid log ID",
            _ => "Invalid project ID",
        }));
    }
    let cap = match (resource, method) {
        ("chat", _) => 8192,
        ("projects", "DELETE") => 16384,
        (_, "GET" | "DELETE" | "PATCH") => 0,
        ("cloudinary", _) if path.ends_with("/upload") => 8 * 1024 * 1024,
        ("cloudinary", _) => 16384,
        ("bio", _) => 1024 * 1024,
        ("guestbook", _) => 65536,
        ("posts", _) => 512 * 1024,
        _ => 128 * 1024,
    };
    let body = if cap == 0 {
        Value::Null
    } else {
        let too_big = || Error::new(413, "Request payload too large.");
        if header_text(h, "content-length")
            .parse::<usize>()
            .is_ok_and(|n| n > cap)
        {
            return Err(too_big());
        }
        let bytes = tokio::time::timeout(Duration::from_secs(30), to_bytes(body, cap))
            .await
            .map_err(|_| Error::new(408, "Request body timed out"))?
            .map_err(|_| too_big())?;
        if method == "DELETE" && bytes.iter().all(u8::is_ascii_whitespace) {
            json!({})
        } else {
            let v: Value = serde_json::from_slice(&bytes)
                .map_err(|_| Error::bad("Invalid JSON request body"))?;
            if !(v.is_object() || v.is_null()) {
                return Err(Error::bad("Invalid JSON request body"));
            }
            v
        }
    };
    let mut query = HashMap::new();
    for (k, v) in url::form_urlencoded::parse(parts.uri.query().unwrap_or("").as_bytes()) {
        query
            .entry(k.into_owned())
            .or_insert_with(|| v.into_owned());
    }
    let input = Input {
        method,
        path,
        id,
        user,
        query,
        body,
    };
    match resource {
        "health" => Ok(
            json!({"ok":true,"env":app.cfg.mode,"runtime":"rust","build":option_env!("BUILD_ID").unwrap_or(env!("CARGO_PKG_VERSION")),"sanitized":security::plain("<p>ok</p>")}),
        ),
        "cloudinary" => media::handle(app, &input).await,
        "spotify" => music::handle(app).await,
        "chat" => chat::handle(app, h, &input).await,
        _ => content::handle(app, resource, &input).await,
    }
}
pub fn header_text<'a>(h: &'a HeaderMap, k: &str) -> &'a str {
    h.get(k).and_then(|s| s.to_str().ok()).unwrap_or("")
}
