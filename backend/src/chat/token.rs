use super::*;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use hmac::Mac;
use security::mac;
use serde::{Deserialize, Serialize};
#[derive(Serialize, Deserialize, Debug)]
pub struct Turn {
    pub u: String,
    pub a: String,
}
#[derive(Serialize, Deserialize)]
struct Token {
    ip: String,
    exp: i64,
    turns: Vec<Turn>,
}
fn trim(mut turns: Vec<Turn>) -> Vec<Turn> {
    turns.drain(..turns.len().saturating_sub(4));
    for t in &mut turns {
        t.u = t.u.chars().take(300).collect();
        t.a = t.a.chars().take(500).collect();
    }
    turns
}
fn sign(secret: &str, data: &str) -> security::Hmac256 {
    let key = mac(secret.as_bytes(), "chat-token-v1")
        .finalize()
        .into_bytes();
    mac(&key, data)
}
pub fn issue(ip: &str, secret: &str, turns: Vec<Turn>, now: i64) -> String {
    let t = Token {
        ip: ip.into(),
        exp: now + 1800000,
        turns: trim(turns),
    };
    let input = format!("v1.{}", B64.encode(serde_json::to_vec(&t).unwrap()));
    format!(
        "{input}.{}",
        B64.encode(sign(secret, &input).finalize().into_bytes())
    )
}
pub fn verify(ip: &str, secret: &str, s: &str, now: i64) -> Option<Vec<Turn>> {
    if s.len() > 6144 {
        return None;
    }
    let (input, sig) = s.rsplit_once('.')?;
    let payload = input.strip_prefix("v1.")?;
    sign(secret, input)
        .verify_slice(&B64.decode(sig).ok()?)
        .ok()?;
    let data: Token = serde_json::from_slice(&B64.decode(payload).ok()?).ok()?;
    (data.ip == ip && now < data.exp).then(|| trim(data.turns))
}
pub fn identity(ip: &str, cfg: &Config) -> String {
    let normalized = if let Ok(v) = ip.parse::<std::net::Ipv6Addr>() {
        let [a, b, c, d, ..] = v.segments();
        format!("{a:x}:{b:x}:{c:x}:{d:x}::/64")
    } else if ip == "unknown" && !cfg.production() {
        "local".into()
    } else {
        ip.into()
    };
    let bytes = mac(cfg.secret.as_bytes(), &format!("chat-ip-v1:{normalized}"))
        .finalize()
        .into_bytes();
    format!("{bytes:x}")[..32].to_string()
}

#[test]
fn go_interop() {
    let fixture = "v1.eyJpcCI6ImlwIiwiZXhwIjoxMjUyNTY3ODksInR1cm5zIjpbeyJ1IjoiQWJvdXQgeW91PyIsImEiOiJCYWlxIn1dfQ.XqO06H6ojmq5CyT8C7Qg0-cudOPi9HBukKzRuDeX-gY";
    let turns = verify("ip", "secret", fixture, 123456789).unwrap();
    assert_eq!(turns[0].a, "Baiq");
    assert_eq!(issue("ip", "secret", turns, 123456789), fixture);
    assert!(verify("other", "secret", fixture, 123456789).is_none());
    assert!(verify("ip", "secret", fixture, 125256789).is_none());
    assert!(verify("ip", "changed", fixture, 123456789).is_none());
}
#[test]
fn bounds_history() {
    let turns = (0..6)
        .map(|i| Turn {
            u: format!("{i}"),
            a: "x".repeat(501),
        })
        .collect();
    let token = issue("a", "key", turns, 0);
    let turns = verify("a", "key", &token, 1).unwrap();
    assert_eq!(turns.len(), 4);
    assert_eq!(turns[0].u, "2");
    assert_eq!(turns[3].a.len(), 500);
}
