mod context;
mod gemini;
mod guard;
mod limits;
mod token;
use crate::{http::Input, *};
use axum::http::HeaderMap;
pub use limits::Limits;
use std::collections::HashSet;
fn unavailable() -> Error {
    Error::new(
        503,
        "Chat is unavailable right now. Please try again later.",
    )
}
fn reply(reason: &str) -> Value {
    let message = match reason {
        "greeting" => "Hey! Ask me about my bio, projects, posts, or logs.",
        "empty" => {
            "I do not have any published profile details loaded right now. Please check back later."
        }
        "policy" => {
            "I can only answer straightforward questions about myself and my public portfolio."
        }
        _ => {
            "I only answer questions about myself and what is published on this site. Try asking about my projects, posts, logs, or background."
        }
    };
    json!({"reply":message,"reason":reason,"refused":reason!="greeting"})
}
async fn verify(app: &App, ip: &str, token: &str) -> Result<()> {
    let mut form = vec![("secret", app.cfg.turnstile.as_str()), ("response", token)];
    if ip != "unknown" {
        form.push(("remoteip", ip))
    }
    let fail = || Error::new(403, "Verification failed. Please try again.");
    let res = upstream(
        app.client
            .post(&app.cfg.providers.turnstile)
            .timeout(Duration::from_secs(5))
            .form(&form),
    )
    .await
    .map_err(|_| fail())?;
    if res["success"] != true
        || res["action"] != "chat"
        || !app
            .cfg
            .hosts
            .contains(&res["hostname"].as_str().unwrap_or("").to_lowercase())
    {
        return Err(fail());
    }
    Ok(())
}
pub async fn handle(app: &App, h: &HeaderMap, i: &Input<'_>) -> Result {
    let cfg = &app.cfg;
    let invalid = || Error::bad("Please enter a valid question.");
    let message = i.optional("message")?.unwrap_or("");
    let challenge = i.optional("turnstileToken")?.unwrap_or("");
    let history = i.optional("conversationToken")?.unwrap_or("");
    let honey = i.optional("website")?.unwrap_or("");
    if !(1..=500).contains(&message.chars().count())
        || !(1..=2048).contains(&challenge.len())
        || history.len() > 6144
        || honey.chars().count() > 100
    {
        return Err(invalid());
    }
    if cfg.gemini.is_empty() || cfg.turnstile.is_empty() || cfg.hosts.is_empty() {
        return Err(unavailable());
    }
    if !honey.trim().is_empty() {
        return Ok(reply("policy"));
    }
    let q = guard::clean(message).ok_or_else(invalid)?;
    let ip = security::ip(cfg, h);
    let hash = token::identity(&ip, cfg);
    let now = chrono::Utc::now().timestamp_millis();
    let mut quotas = cfg.quotas;
    if ip == "unknown" && cfg.production() {
        quotas[0] = quotas[0].min(5);
        quotas[1] = quotas[1].min(20);
    }
    let endpoint = [format!("chat:ep:rpm:{hash}"), format!("chat:ep:rpd:{hash}")];
    app.chat.warm(&endpoint)?;
    let _slot = app.chat.acquire(&hash)?;
    verify(app, &ip, challenge).await?;
    let quota = app.chat.consume(&app.pool, &endpoint, &quotas[..2]).await;
    app.chat.cleanup(&app.pool).await;
    quota?;
    if guard::injection(&q) {
        return Ok(reply("policy"));
    }
    if guard::greeting(&q) {
        return Ok(reply("greeting"));
    }
    let ctx = context::load(&app.pool).await.map_err(|_| unavailable())?;
    if ctx.text.is_empty() {
        return Ok(reply("empty"));
    }
    let mut turns = token::verify(&hash, &cfg.secret, history, now).unwrap_or_default();
    if !guard::topic(&q, &ctx.keywords, !turns.is_empty()) {
        return Ok(reply("off_topic"));
    }
    if let Some(reason) = gemini::classify(app, &ctx.name, &q, turns.last()).await? {
        return Ok(reason);
    }
    let keys = [
        format!("chat:llm:rpm:{hash}"),
        format!("chat:llm:rpd:{hash}"),
        "chat:llm:global:rpm".into(),
        "chat:llm:global:rpd".into(),
    ];
    app.chat.warm(&keys)?;
    app.chat.consume(&app.pool, &keys, &quotas[2..]).await?;
    let Some(answer) = gemini::generate(app, &ctx, &turns, &q).await? else {
        return Ok(reply("policy"));
    };
    if answer == reply("policy")["reply"] {
        return Ok(reply("policy"));
    }
    let links = ctx
        .links
        .iter()
        .filter(|l| answer.contains(l.as_str()))
        .collect::<Vec<_>>();
    turns.push(token::Turn {
        u: q,
        a: answer.clone(),
    });
    let mut out = json!({"reply":answer,"refused":false,"conversationToken":token::issue(&hash,&cfg.secret,turns,now)});
    if !links.is_empty() {
        out["links"] = json!(links)
    }
    Ok(out)
}
