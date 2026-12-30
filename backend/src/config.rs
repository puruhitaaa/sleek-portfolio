use crate::security::origin;
use std::collections::{HashMap, HashSet};

pub struct Config {
    pub database: String,
    pub bind: String,
    pub simple: bool,
    pub mode: String,
    pub origins: HashSet<String>,
    pub secret: String,
    pub admin: String,
    pub proxy: String,
    pub cloud: String,
    pub key: String,
    pub cloud_secret: String,
    pub sync: String,
    pub sync_secret: String,
    pub username: String,
    pub listen_token: String,
    pub gemini: String,
    pub model: String,
    pub decision: String,
    pub turnstile: String,
    pub hosts: HashSet<String>,
    pub quotas: [i32; 6],
    // Injected in tests only. No client or environment controlled endpoint overrides.
    pub providers: Providers,
}
pub struct Providers {
    pub profanity: String,
    pub cloud: String,
    pub music: String,
    pub turnstile: String,
    pub gemini: String,
}
impl Config {
    pub fn load() -> Result<Self, String> {
        Self::from_vars(&std::env::vars().collect())
    }
    pub fn production(&self) -> bool {
        self.mode == "production"
    }
    pub fn from_vars(vars: &HashMap<String, String>) -> Result<Self, String> {
        let get = |k: &str| vars.get(k).map(|v| v.trim().to_owned()).unwrap_or_default();
        let choice = |k: &str, choices: &[&str]| {
            let s = get(k);
            if choices.contains(&s.as_str()) {
                s
            } else {
                choices[0].to_string()
            }
        };
        let mode = match get("NODE_ENV").as_str() {
            "test" | "development" | "production" => get("NODE_ENV"),
            _ if matches!(get("VERCEL_ENV").as_str(), "production" | "preview")
                || get("VERCEL") == "1" =>
            {
                "production".into()
            }
            _ if cfg!(debug_assertions) => "development".into(),
            _ => return Err("Set NODE_ENV explicitly".into()),
        };
        let secret = get("BETTER_AUTH_SECRET");
        if secret.len() < 32 {
            return Err("BETTER_AUTH_SECRET must have at least 32 characters".into());
        }
        let database = get("DATABASE_URL");
        if database.is_empty() {
            return Err("DATABASE_URL required".into());
        }
        let mut origins = HashSet::new();
        for k in [
            "NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT",
            "NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION",
            "NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT",
            "NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION",
            "CORS_ALLOWED_ORIGINS",
        ] {
            origins.extend(get(k).split(',').filter_map(origin));
        }
        if mode == "production" && origins.is_empty() {
            return Err("Set allowed site origins".into());
        }
        if get("VERCEL_ENV") == "preview" {
            for key in ["VERCEL_URL", "VERCEL_BRANCH_URL"] {
                if let Some(url) = origin(&format!("https://{}", get(key))) {
                    origins.insert(url);
                }
            }
        }
        let hosts = get("TURNSTILE_HOSTNAMES")
            .split(',')
            .map(|h| h.trim().to_lowercase())
            .filter(|h| {
                !(h.is_empty()
                    || mode == "production" && matches!(h.as_str(), "localhost" | "127.0.0.1"))
            })
            .collect();
        let quotas = [
            ("CHAT_ENDPOINT_IP_RPM", 12, 120),
            ("CHAT_ENDPOINT_IP_RPD", 60, 1000),
            ("CHAT_IP_RPM", 5, 60),
            ("CHAT_IP_RPD", 25, 500),
            ("CHAT_GLOBAL_RPM", 10, 200),
            ("CHAT_GLOBAL_RPD", 250, 5000),
        ]
        .map(|(k, d, max)| {
            get(k)
                .parse()
                .ok()
                .filter(|n| (1..=max).contains(n))
                .unwrap_or(d)
        });
        let bind = match (get("RUST_BIND"), get("PORT")) {
            (explicit, _) if !explicit.is_empty() => explicit,
            (_, port) if !port.is_empty() => {
                let port = port
                    .parse::<u16>()
                    .ok()
                    .filter(|n| *n > 0)
                    .ok_or("Invalid PORT")?;
                format!("0.0.0.0:{port}")
            }
            _ => "127.0.0.1:3001".into(),
        };
        Ok(Self {
            database,
            mode,
            bind,
            simple: matches!(
                get("PGX_SIMPLE_PROTOCOL").to_lowercase().as_str(),
                "1" | "true"
            ),
            origins,
            secret,
            admin: get("ADMIN_EMAIL"),
            proxy: choice("TRUSTED_PROXY_PROVIDER", &["vercel", "cloudflare", "none"]),
            cloud: get("CLOUDINARY_CLOUD_NAME"),
            key: get("CLOUDINARY_API_KEY"),
            cloud_secret: get("CLOUDINARY_API_SECRET"),
            sync: get("CV_SITE_SYNC_URL"),
            sync_secret: get("CV_SITE_SYNC_SECRET"),
            username: get("LISTENBRAINZ_USERNAME"),
            listen_token: get("LISTENBRAINZ_TOKEN"),
            gemini: get("GEMINI_API_KEY"),
            model: choice(
                "GEMINI_MODEL",
                &[
                    "gemini-3.5-flash-lite",
                    "gemini-3.1-flash-lite",
                    "gemini-helium",
                    "gemini-3.6-flash",
                    "gemini-3.8-flash",
                    "gemini-4-hydrogen",
                ],
            ),
            decision: choice(
                "GEMINI_DECISION_MODEL",
                &["gemini-decision-2", "gemini-decision-1", "off"],
            ),
            turnstile: get("TURNSTILE_SECRET"),
            hosts,
            quotas,
            providers: Providers {
                profanity: "https://vector.profanity.dev".into(),
                cloud: "https://api.cloudinary.com".into(),
                music: "https://api.listenbrainz.org".into(),
                turnstile: "https://challenges.cloudflare.com/turnstile/v0/siteverify".into(),
                gemini: "https://generativelanguage.googleapis.com".into(),
            },
        })
    }
}
