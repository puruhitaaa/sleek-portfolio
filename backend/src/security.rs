use crate::{http::header_text, *};
use axum::http::HeaderMap;
use base64::{Engine, engine::general_purpose::STANDARD};
use hmac::{Hmac, Mac};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    net::IpAddr,
    sync::{LazyLock, Mutex},
    time::Instant,
};
use url::Url;
pub type Hmac256 = Hmac<sha2::Sha256>;
pub fn mac(key: &[u8], data: &str) -> Hmac256 {
    let mut m = Hmac256::new_from_slice(key).unwrap();
    m.update(data.as_bytes());
    m
}
#[derive(Default)]
pub struct User {
    pub id: String,
    pub admin: bool,
}
fn token(headers: &HeaderMap, secret: &str) -> Option<String> {
    let find = |name: &str| {
        headers
            .get_all("cookie")
            .iter()
            .filter_map(|c| c.to_str().ok())
            .flat_map(|c| c.split(';'))
            .filter_map(|p| p.trim().split_once('='))
            .find(|(k, v)| *k == name && !v.is_empty())
            .map(|(_, v)| v)
    };
    let raw =
        find("__Secure-better-auth.session_token").or_else(|| find("better-auth.session_token"))?;
    let decoded = percent_encoding::percent_decode_str(raw)
        .decode_utf8()
        .ok()?;
    let (id, sig) = decoded.rsplit_once('.')?;
    if id.is_empty() || sig.len() != 44 || secret.is_empty() {
        return None;
    }
    mac(secret.as_bytes(), id)
        .verify_slice(&STANDARD.decode(sig).ok()?)
        .ok()?;
    Some(id.to_owned())
}
pub async fn resolve(app: &App, h: &HeaderMap) -> User {
    let Some(token) = token(h, &app.cfg.secret) else {
        return User::default();
    };
    let row = sqlx::query_as::<_, (String, String, String)>(
        r#"SELECT u.id,u.email,u.role::text
           FROM "session" s JOIN "user" u ON u.id=s.user_id
           WHERE s.token=$1 AND s.expires_at>NOW() LIMIT 1"#,
    )
    .bind(token)
    .fetch_optional(&app.pool)
    .await;
    match row {
        Ok(Some((id, email, role))) => User {
            id,
            admin: role == "admin"
                && (app.cfg.admin.is_empty() || email.eq_ignore_ascii_case(&app.cfg.admin)),
        },
        Ok(None) => User::default(),
        Err(_) => {
            tracing::warn!("session lookup failed");
            User::default()
        }
    }
}
fn parse(s: &str) -> Option<Url> {
    let s = s.trim();
    if s.chars().any(char::is_control) || !s.contains("://") {
        return None;
    }
    Url::parse(s)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
}
pub fn http_url(s: &str) -> bool {
    parse(s).is_some()
}
pub fn avatar(s: &str) -> bool {
    let s = s.trim();
    s.starts_with("/assets/") && !s.contains("..") && !s.chars().any(char::is_control)
        || parse(s).is_some_and(|u| {
            u.scheme() == "https"
                && matches!(
                    u.host_str(),
                    Some("lh3.googleusercontent.com" | "res.cloudinary.com")
                )
        })
}
pub fn origin(s: &str) -> Option<String> {
    parse(s).map(|u| u.origin().ascii_serialization())
}
pub fn guard(cfg: &Config, h: &HeaderMap, chat: bool) -> Result<()> {
    let valid = |k| origin(header_text(h, k)).is_some_and(|o| cfg.origins.contains(&o));
    let site = header_text(h, "sec-fetch-site");
    let err = if h.contains_key("origin") {
        (!valid("origin")).then_some("Untrusted origin")
    } else if site.eq_ignore_ascii_case("cross-site") {
        Some("Cross-site request blocked")
    } else if h.contains_key("referer") {
        (!valid("referer")).then_some("Untrusted referer")
    } else {
        (chat && cfg.production() && !site.eq_ignore_ascii_case("same-origin"))
            .then_some("Untrusted origin")
    };
    match err {
        Some(msg) => Err(Error::new(
            403,
            &format!("Forbidden: {}", if chat { "Untrusted origin" } else { msg }),
        )),
        None => Ok(()),
    }
}
pub fn ip(cfg: &Config, h: &HeaderMap) -> String {
    let addr = |s: &str| {
        s.trim()
            .parse::<IpAddr>()
            .ok()
            .map(|a| a.to_canonical().to_string())
    };
    match cfg.proxy.as_str() {
        "cloudflare" => addr(header_text(h, "cf-connecting-ip")),
        "vercel" => addr(
            header_text(h, "x-vercel-forwarded-for")
                .split(',')
                .next()
                .unwrap_or(""),
        )
        .or_else(|| addr(header_text(h, "x-real-ip"))),
        _ => None,
    }
    .unwrap_or_else(|| "unknown".into())
}
#[derive(Default)]
pub struct Windows(Mutex<HashMap<String, VecDeque<Instant>>>);
impl Windows {
    pub fn check(&self, key: String, max: usize) -> Result<()> {
        let mut map = self.0.lock().unwrap();
        let now = Instant::now();
        let window = Duration::from_secs(60);
        if map.len() >= 10000 && !map.contains_key(&key) {
            map.retain(|_, v| v.back().is_some_and(|t| now.duration_since(*t) < window));
            if map.len() >= 10000 {
                let k = map.iter().min_by_key(|(_, v)| v.front()).unwrap().0.clone();
                map.remove(&k);
            }
        }
        let times = map.entry(key).or_default();
        while times
            .front()
            .is_some_and(|t| now.duration_since(*t) >= window)
        {
            times.pop_front();
        }
        if times.len() >= max {
            return Err(Error::limited(
                "Too many requests. Please try again later.",
                (window - now.duration_since(times[0])).as_secs_f64().ceil() as u64,
            ));
        }
        times.push_back(now);
        Ok(())
    }
}
pub fn plain(raw: &str) -> String {
    let text = ammonia::Builder::new()
        .tags(HashSet::new())
        .clean(raw)
        .to_string();
    scraper::Html::parse_fragment(&text)
        .root_element()
        .text()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}
pub fn sanitize(raw: &str, posts: bool) -> String {
    let mut tags: HashSet<_> =
        "p br strong b em i u s del code pre blockquote ul ol li h1 h2 h3 h4 h5 h6 hr a span"
            .split_whitespace()
            .collect();
    if posts {
        tags.insert("img");
    }
    let mut builder = ammonia::Builder::new();
    builder
        .tags(tags)
        .generic_attributes(["class"].into())
        .tag_attributes(
            [
                ("a", ["href", "target", "rel"].into()),
                ("img", ["src", "alt", "title", "width", "height"].into()),
            ]
            .into(),
        )
        .link_rel(None)
        .url_schemes(["http", "https", "mailto"].into())
        .url_relative(ammonia::UrlRelative::Deny)
        .attribute_filter(|el, k, v| match (el, k) {
            ("a", "target") if v != "_blank" => None,
            ("img", "src") if !parse(v).is_some_and(|u| u.scheme() == "https") => None,
            ("a", "href")
                if !(http_url(v)
                    || v.to_ascii_lowercase().starts_with("mailto:") && v.len() > 7) =>
            {
                None
            }
            _ => Some(v.into()),
        });
    // Normalize only serialized anchor attributes, after the HTML parser has escaped markup.
    static ANCHOR: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r#"<a(?:\s+[a-z]+="[^"]*")*>"#).unwrap());
    static REL: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r#" rel="[^"]*""#).unwrap());
    let safe = builder.clean(raw).to_string().replace('\'', "&#39;");
    ANCHOR
        .replace_all(&safe, |m: &regex::Captures| {
            let tag = &m[0];
            if tag.contains(" target=\"_blank\"") {
                REL.replace(tag, "").replace(
                    " target=\"_blank\"",
                    " target=\"_blank\" rel=\"noopener noreferrer\"",
                )
            } else {
                tag.to_owned()
            }
        })
        .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cookies() {
        let signature = STANDARD.encode(mac(b"key", "a.b").finalize().into_bytes());
        let mut h = HeaderMap::new();
        h.insert(
            "cookie",
            format!("better-auth.session_token=a.b.{signature}")
                .parse()
                .unwrap(),
        );
        assert_eq!(token(&h, "key").unwrap(), "a.b");
        assert!(token(&h, "other").is_none());
        h.append(
            "cookie",
            "__Secure-better-auth.session_token=invalid"
                .parse()
                .unwrap(),
        );
        assert!(token(&h, "key").is_none());
    }
    #[test]
    fn html_policy() {
        let html = r#"<p>Hello <script>alert(1)</script><img src="https://res.cloudinary.com/x.png"><a href="https://example.com" target="_blank">Link</a><a href="javascript:alert(1)">Bad</a><a href="https://ok.example" target="_top">Top</a></p>"#;
        let out = sanitize(html, false);
        for s in ["script", "alert(", "img", "javascript:", "_top"] {
            assert!(!out.contains(s), "{out}")
        }
        assert!(out.contains(r#"rel="noopener noreferrer""#));
        let post = sanitize(
            r#"<img src="https://example.org/img" onerror="run()"><img src="http://example.org/img">"#,
            true,
        );
        assert!(
            post.contains("https://example.org/img")
                && !post.contains("onerror")
                && !post.contains("http:")
        );
        assert_eq!(
            plain("<p>I'm   <b>Baiq</b> &amp; friends!</p>"),
            "I'm Baiq & friends!"
        );
    }
    #[test]
    fn urls() {
        assert!(http_url("http://localhost:3000"));
        assert!(avatar("/assets/images/pic.webp"));
        assert!(avatar("https://lh3.googleusercontent.com/pic"));
        assert!(!avatar("/assets/../private") && !avatar("http://res.cloudinary.com/image"));
        assert!(!http_url("javascript:alert(1)") && !http_url("//evil.org"));
    }
    #[test]
    fn origin_guards() {
        let mut cfg = test_cfg();
        cfg.mode = "production".into();
        let mut h = HeaderMap::new();
        assert!(guard(&cfg, &h, false).is_ok());
        assert!(guard(&cfg, &h, true).is_err());
        h.insert("sec-fetch-site", "same-origin".parse().unwrap());
        assert!(guard(&cfg, &h, true).is_ok());
        h.insert("referer", "https://other.test/path".parse().unwrap());
        assert!(guard(&cfg, &h, true).is_err());
        h.insert("origin", "https://SITE.test:443".parse().unwrap());
        assert!(guard(&cfg, &h, false).is_ok());
        h.insert("origin", "null".parse().unwrap());
        assert!(guard(&cfg, &h, false).is_err());
    }
    #[test]
    fn proxy_selection() {
        let mut cfg = test_cfg();
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "192.0.2.1".parse().unwrap());
        assert_eq!(ip(&cfg, &h), "unknown");
        h.insert("x-real-ip", "::ffff:192.0.2.5".parse().unwrap());
        assert_eq!(ip(&cfg, &h), "192.0.2.5");
        h.insert(
            "x-vercel-forwarded-for",
            "192.0.2.9, 192.0.2.10".parse().unwrap(),
        );
        assert_eq!(ip(&cfg, &h), "192.0.2.9");
        cfg.proxy = "cloudflare".into();
        assert_eq!(ip(&cfg, &h), "unknown");
        h.insert("cf-connecting-ip", "2001:db8::1".parse().unwrap());
        assert_eq!(ip(&cfg, &h), "2001:db8::1");
    }
    #[test]
    fn concurrent_limit() {
        let windows = Arc::new(Windows::default());
        let jobs: Vec<_> = (0..20)
            .map(|_| {
                let w = windows.clone();
                std::thread::spawn(move || w.check("shared".into(), 5))
            })
            .collect();
        assert_eq!(
            jobs.into_iter()
                .map(|j| j.join().unwrap())
                .filter(Result::is_ok)
                .count(),
            5
        );
        assert!(windows.check("different".into(), 5).is_ok());
    }
}
