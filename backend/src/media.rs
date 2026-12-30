use crate::{http::Input, *};
use regex::Regex;
use sha1::{Digest, Sha1};
use std::sync::LazyLock;

static PUBLIC: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(projects|posts|profile)/[A-Za-z0-9_-]{1,128}$").unwrap());
fn validate(image: &str) -> Result<()> {
    static DATA: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^data:image/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$")
            .unwrap()
    });
    let m = DATA.captures(image.trim()).ok_or_else(|| {
        Error::bad("Image must be a base64-encoded PNG, JPEG, WEBP, or GIF data URL")
    })?;
    let payload = &m[2];
    if !payload.len().is_multiple_of(4) {
        return Err(Error::bad("Malformed base64 image encoding"));
    }
    let len = payload.len() / 4 * 3 - (payload.len() - payload.trim_end_matches('=').len());
    if len > 5 * 1024 * 1024 {
        return Err(Error::bad("Image exceeds maximum allowed size of 5MB"));
    }
    Ok(())
}
pub async fn handle(app: &App, i: &Input<'_>) -> Result {
    if i.path.ends_with("/delete") {
        return cloud(app, i.field("publicId"), None, 15).await;
    }
    let (folder, image) = (i.field("folder"), i.field("image"));
    if i.path.ends_with("/sign") {
        return sign_upload(&app.cfg, folder, i.body["bytes"].as_u64().unwrap_or(0));
    }
    if !matches!(folder, "projects" | "posts" | "profile")
        || image.is_empty()
        || image.len() > 7500000
    {
        return Err(Error::bad("Invalid image upload payload"));
    }
    validate(image)?;
    cloud(app, folder, Some(image), 15).await
}
// Large uploads bypass the function body limit. Sign only server-selected
// parameters and bind the signature to a new asset that cannot be overwritten.
fn sign_upload(cfg: &Config, folder: &str, bytes: u64) -> Result {
    if !matches!(folder, "projects" | "posts" | "profile")
        || !(1..=5 * 1024 * 1024).contains(&bytes)
    {
        return Err(Error::bad("Invalid image upload payload"));
    }
    if cfg.cloud.is_empty() || cfg.key.is_empty() || cfg.cloud_secret.is_empty() {
        return Err(Error::new(500, "Cloudinary is not configured"));
    }
    let mut fields = std::collections::BTreeMap::from([
        ("allowed_formats", "gif,jpg,jpeg,png,webp".to_owned()),
        ("folder", folder.to_owned()),
        ("overwrite", "false".to_owned()),
        ("public_id", cuid2::create_id()),
        ("timestamp", chrono::Utc::now().timestamp().to_string()),
    ]);
    let params = fields
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&");
    let signature = format!(
        "{:x}",
        Sha1::digest(format!("{params}{}", cfg.cloud_secret))
    );
    fields.insert("signature", signature);
    fields.insert("api_key", cfg.key.clone());
    Ok(json!({"cloud":cfg.cloud,"fields":fields}))
}
async fn cloud(app: &App, value: &str, image: Option<&str>, timeout: u64) -> Result {
    let cfg = &app.cfg;
    if image.is_none() && !PUBLIC.is_match(value) {
        return Err(Error::bad("Invalid image publicId"));
    }
    if cfg.cloud.is_empty() || cfg.key.is_empty() || cfg.cloud_secret.is_empty() {
        return Err(Error::new(500, "Cloudinary is not configured"));
    }
    let (action, key, verb) = if image.is_some() {
        ("upload", "folder", "upload")
    } else {
        ("destroy", "public_id", "delete")
    };
    let ts = chrono::Utc::now().timestamp().to_string();
    let signature = format!(
        "{:x}",
        Sha1::digest(format!("{key}={value}&timestamp={ts}{}", cfg.cloud_secret))
    );
    let mut form = vec![
        (key, value),
        ("api_key", &cfg.key),
        ("timestamp", &ts),
        ("signature", &signature),
    ];
    if let Some(file) = image {
        form.push(("file", file))
    }
    let endpoint = format!("{}/v1_1/{}/image/{action}", cfg.providers.cloud, cfg.cloud);
    let failure = || Error::new(500, &format!("Failed to {verb} image"));
    let res = upstream(
        app.client
            .post(endpoint)
            .form(&form)
            .timeout(Duration::from_secs(timeout)),
    )
    .await
    .map_err(|_| failure())?;
    if image.is_some() {
        if ["secure_url", "public_id"]
            .iter()
            .any(|k| res[k].as_str().unwrap_or("").is_empty())
        {
            return Err(failure());
        }
        Ok(json!({"secure_url":res["secure_url"],"public_id":res["public_id"]}))
    } else if res["result"] == "ok" {
        Ok(json!({"success":true}))
    } else {
        Err(failure())
    }
}
fn project_image(image: &str) -> Option<String> {
    let u = url::Url::parse(image.trim()).ok()?;
    if u.scheme() != "https" || u.host_str() != Some("res.cloudinary.com") {
        return None;
    }
    let file = u.path_segments()?.rfind(|v| !v.is_empty())?;
    let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
    let id = format!("projects/{stem}");
    PUBLIC.is_match(&id).then_some(id)
}

async fn deliver(app: &App, id: &str, project: Option<&Value>) -> std::result::Result<(), String> {
    let body = match project {
        Some(p) => json!({"action":"upsert","project":p}),
        None => json!({"action":"delete","id":id}),
    };
    let res = app
        .client
        .post(&app.cfg.sync)
        .header("x-sync-secret", &app.cfg.sync_secret)
        .timeout(Duration::from_secs(5))
        .json(&body)
        .send()
        .await
        .map_err(|_| "cv-site sync failed: transport error".to_owned())?;
    if !res.status().is_success() {
        return Err(format!("cv-site sync failed: {}", res.status()));
    }
    Ok(())
}
async fn retry(app: &App) -> Result<()> {
    let rows=sqlx::query_as::<_,(String,String,String,Option<Value>)>("SELECT id,action,project_id,project FROM cv_site_sync_outbox WHERE attempts < 10 ORDER BY created_at ASC LIMIT 5").fetch_all(&app.pool).await?;
    for (id, action, pid, project) in rows {
        let payload = match action.as_str() {
            "delete" => Some(None),
            "upsert" => project
                .as_ref()
                .filter(|p| {
                    ["id", "name"]
                        .iter()
                        .all(|k| p[k].as_str().is_some_and(|v| !v.is_empty()))
                })
                .map(Some),
            _ => None,
        };
        if let Some(p) = payload
            && let Err(reason) = deliver(app, &pid, p).await
        {
            sqlx::query("UPDATE cv_site_sync_outbox SET attempts=attempts+1,last_error=$2,updated_at=now() WHERE id=$1").bind(id).bind(reason).execute(&app.pool).await?;
        } else {
            sqlx::query("DELETE FROM cv_site_sync_outbox WHERE id=$1")
                .bind(id)
                .execute(&app.pool)
                .await?;
        }
    }
    Ok(())
}
async fn sync(app: &App, row: &Value, deleted: bool) -> Result<()> {
    if app.cfg.sync.is_empty()
        || app.cfg.sync_secret.is_empty()
        || app.cfg.production() && !app.cfg.sync.starts_with("https://")
    {
        return Ok(());
    }
    if retry(app).await.is_err() {
        tracing::warn!("outbox retry failed")
    }
    let id = row["id"].as_str().unwrap();
    let payload = (!deleted).then(|| {
        let mut v = json!({});
        for k in [
            "id",
            "name",
            "description",
            "image",
            "websiteLink",
            "githubLink",
            "youtubeLink",
        ] {
            v[k] = row[k].clone()
        }
        for k in ["isPinned", "isPublished"] {
            v[k] = json!(row[k] == true)
        }
        v
    });
    if let Err(reason) = deliver(app, id, payload.as_ref()).await {
        let mut tx = app.pool.begin().await?;
        sqlx::query("DELETE FROM cv_site_sync_outbox WHERE project_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT INTO cv_site_sync_outbox(id,action,project_id,project,attempts,last_error) VALUES($1,$2,$3,$4,1,$5)").bind(cuid2::create_id()).bind(if deleted{"delete"}else{"upsert"}).bind(id).bind(payload).bind(reason).execute(&mut *tx).await?;
        tx.commit().await?;
        tracing::warn!("CV delivery queued");
    }
    Ok(())
}
// The data mutation is already committed. Hook failures cannot be returned as retryable writes.
pub async fn after_project(app: &App, row: &Value, deleted: bool) {
    if sync(app, row, deleted).await.is_err() {
        tracing::error!("failed to queue CV delivery")
    }
    if deleted
        && let Some(id) = row["image"].as_str().and_then(project_image)
        && cloud(app, &id, None, 5).await.is_err()
    {
        tracing::warn!("project image cleanup failed")
    }
}

#[test]
fn upload_types_and_size() {
    for kind in ["png", "jpeg", "jpg", "webp", "gif"] {
        assert!(validate(&format!("data:image/{kind};base64,YQ==")).is_ok())
    }
    for bad in [
        "data:image/svg+xml;base64,YQ==",
        "data:image/png;base64,YQ=",
        "bad",
    ] {
        assert!(validate(bad).is_err())
    }
    assert!(validate(&format!("data:image/png;base64,{}", "AAAA".repeat(1747627))).is_err());
    assert!(project_image("https://example.com/foo.png").is_none());
    assert!(!PUBLIC.is_match("projects/../demo"));
    assert_eq!(
        project_image("https://res.cloudinary.com/cloud/image/upload/v123/projects/demo.png?tag=2")
            .unwrap(),
        "projects/demo"
    );
}
