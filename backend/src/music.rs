use crate::*;
use std::{collections::HashMap, sync::LazyLock, time::Instant};
use tokio::sync::Mutex;
#[derive(Default)]
pub struct Cache {
    current: Mutex<Option<(Instant, Value)>>,
    metadata: Mutex<HashMap<String, (Instant, Value)>>,
}
fn uuid(s: &str) -> bool {
    static ID: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new("(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
            .unwrap()
    });
    ID.is_match(s)
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default().trim()
}
fn cover(v: &Value) -> Option<String> {
    let id = text(v, "caa_release_mbid");
    let n = v["caa_id"].as_i64()?;
    (uuid(id) && n > 0).then(|| format!("https://coverartarchive.org/release/{id}/{n}-250.jpg"))
}
fn get(app: &App, path: &str) -> reqwest::RequestBuilder {
    let mut req = app
        .client
        .get(format!("{}/1/{path}", app.cfg.providers.music))
        .header("Accept", "application/json")
        .header(
            "User-Agent",
            "sleek-portfolio/1.0 (+https://baiqueee.vercel.app)",
        )
        .timeout(Duration::from_secs(10));
    if !app.cfg.listen_token.is_empty() {
        req = req.header("Authorization", format!("Token {}", app.cfg.listen_token))
    }
    req
}
async fn lookup(app: &App, m: &Value) -> Value {
    let (artist, track, release) = (
        text(m, "artist_name"),
        text(m, "track_name"),
        text(m, "release_name"),
    );
    if app.cfg.listen_token.is_empty()
        || artist.is_empty()
        || track.is_empty()
        || cover(&m["mbid_mapping"]).is_some()
    {
        return Value::Null;
    }
    let key = format!("{artist}::{track}::{release}").to_lowercase();
    let mut cache = app.music.metadata.lock().await;
    if let Some((time, v)) = cache.get(&key)
        && time.elapsed() < Duration::from_secs(3600)
    {
        return v.clone();
    }
    let mut req = get(app, "metadata/lookup/")
        .query(&[
            ("artist_name", artist),
            ("recording_name", track),
            ("metadata", "true"),
        ])
        .timeout(Duration::from_millis(3500));
    if !release.is_empty() {
        req = req.query(&[("release_name", release)])
    }
    let Ok(data) = upstream(req).await else {
        return Value::Null;
    };
    if cache.len() >= 100 {
        let oldest = cache.iter().min_by_key(|(_, v)| v.0).unwrap().0.clone();
        cache.remove(&oldest);
    }
    cache.insert(key, (Instant::now(), data.clone()));
    data
}
fn track(m: &Value, lookup: &Value, user: &str, playing: bool) -> Value {
    let map = &m["mbid_mapping"];
    let extra = &m["additional_info"];
    let first = |k: &str| {
        [map, extra, lookup]
            .into_iter()
            .map(|v| text(v, k))
            .find(|s| uuid(s))
    };
    let image = cover(map).or_else(|| cover(lookup)).or_else(|| {
        first("release_mbid")
            .map(|id| format!("https://coverartarchive.org/release/{id}/front-250"))
    });
    let url = ["origin_url", "spotify_id"]
        .into_iter()
        .map(|k| text(extra, k))
        .find(|s| security::http_url(s))
        .map(str::to_owned)
        .or_else(|| {
            first("recording_mbid").map(|id| format!("https://musicbrainz.org/recording/{id}"))
        })
        .unwrap_or_else(|| format!("https://listenbrainz.org/user/{user}/"));
    let mut v = json!({"isPlaying":playing,"songURL":url});
    for (key, src) in [("songName", "track_name"), ("artistName", "artist_name")] {
        if !text(m, src).is_empty() {
            v[key] = json!(text(m, src))
        }
    }
    if let Some(image) = image {
        v["imageURL"] = json!(image)
    }
    v
}
pub async fn handle(app: &App) -> Result {
    let mut current = app.music.current.lock().await;
    if let Some((expires, v)) = &*current
        && *expires > Instant::now()
    {
        return Ok(v.clone());
    }
    let stale = current
        .as_ref()
        .map(|(_, v)| v)
        .filter(|v| v.get("songName").is_some() || v.get("artistName").is_some())
        .cloned();
    let user = percent_encoding::utf8_percent_encode(
        &app.cfg.username,
        percent_encoding::NON_ALPHANUMERIC,
    )
    .to_string();
    let error = || Error::new(502, "Unable to fetch now-playing track");
    if user.is_empty() {
        return Err(error());
    }
    let Ok(mut data) = upstream(get(app, &format!("user/{user}/playing-now"))).await else {
        return stale.ok_or_else(error);
    };
    let playing = data.pointer("/payload/listens/0").is_some();
    if !playing {
        match upstream(get(app, &format!("user/{user}/listens?count=1"))).await {
            Ok(v) => data = v,
            Err(_) => {
                let mut v = stale.unwrap_or_else(|| json!({}));
                v["isPlaying"] = json!(false);
                *current = Some((Instant::now() + Duration::from_secs(5), v.clone()));
                return Ok(v);
            }
        }
    }
    let v = if let Some(m) = data
        .pointer("/payload/listens/0/track_metadata")
        .filter(|v| v.is_object())
    {
        track(m, &lookup(app, m).await, &user, playing)
    } else {
        json!({"isPlaying":false})
    };
    *current = Some((Instant::now() + Duration::from_secs(15), v.clone()));
    Ok(v)
}
