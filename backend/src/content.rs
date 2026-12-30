use crate::{http::Input, *};

fn check(s: &str, max: usize) -> bool {
    !s.is_empty() && s.chars().count() <= max
}
fn missing(table: &str) -> Error {
    Error::new(
        404,
        match table {
            "posts" => "Post not found",
            "logs" => "Log not found",
            "projects" => "Project not found",
            _ => "Comment not found",
        },
    )
}

// PostgreSQL columns mix camelCase and snake_case. Never expose the joined auth row.
fn dto(mut v: Value) -> Value {
    let obj = v.as_object_mut().unwrap();
    for (db, wire) in [
        ("is_pinned", "isPinned"),
        ("is_published", "isPublished"),
        ("user_id", "userId"),
        ("website_link", "websiteLink"),
        ("github_link", "githubLink"),
        ("youtube_link", "youtubeLink"),
    ] {
        if let Some(x) = obj.remove(db) {
            obj.insert(wire.to_owned(), x);
        }
    }
    // New database columns remain private until explicitly added to the wire contract.
    obj.retain(|k, _| {
        matches!(
            k.as_str(),
            "id" | "name"
                | "role"
                | "avatar"
                | "greeting"
                | "content"
                | "title"
                | "category"
                | "image"
                | "description"
                | "isPinned"
                | "isPublished"
                | "websiteLink"
                | "githubLink"
                | "youtubeLink"
                | "userId"
                | "user"
                | "createdAt"
                | "updatedAt"
                | "publishedAt"
        )
    });
    for k in ["createdAt", "updatedAt", "publishedAt"] {
        if let Some(Value::String(t)) = obj.get_mut(k) {
            t.push('Z')
        }
    }
    v
}
pub async fn handle(app: &App, resource: &str, i: &Input<'_>) -> Result {
    let table = match resource {
        "guestbook" => "comments",
        "logs" => "logs",
        "posts" => "posts",
        "projects" => "projects",
        "bio" => return bio(app, i).await,
        _ => unreachable!(),
    };
    if i.method == "GET" {
        if i.id.is_empty() {
            return list(app, table, i).await;
        }
        let v = sqlx::query_scalar::<_, Value>(
            "SELECT to_jsonb(p) FROM posts p WHERE id=$1 AND (is_published OR $2)",
        )
        .bind(i.id)
        .bind(i.user.admin)
        .fetch_optional(&app.pool)
        .await?;
        return v.map(dto).ok_or_else(|| missing(table));
    }
    if table == "comments" {
        return comment(app, i).await;
    }
    let row = match i.method {
        "DELETE" => {
            if table == "projects" {
                i.optional("imageUrl")?;
            }
            let sql = format!("DELETE FROM {table} t WHERE id=$1 RETURNING to_jsonb(t)");
            sqlx::query_scalar(&sql)
                .bind(i.id)
                .fetch_optional(&app.pool)
                .await?
        }
        "PATCH" => {
            // Toggle in one statement so two concurrent clicks cannot overwrite one another.
            let change = if i.path.ends_with("/pin") {
                "is_pinned=NOT COALESCE(is_pinned,false)"
            } else if table == "posts" {
                r#"is_published=NOT COALESCE(is_published,false),
                   "publishedAt"=CASE WHEN NOT COALESCE(is_published,false)
                   THEN COALESCE("publishedAt",now()) ELSE "publishedAt" END"#
            } else {
                "is_published=NOT COALESCE(is_published,false)"
            };
            let sql = format!(
                r#"UPDATE {table} t SET {change}, "updatedAt"=now()
                                 WHERE id=$1 RETURNING to_jsonb(t)"#
            );
            sqlx::query_scalar(&sql)
                .bind(i.id)
                .fetch_optional(&app.pool)
                .await?
        }
        _ if table == "projects" => project(app, i).await?,
        _ => article(app, table, i).await?,
    }
    .map(dto)
    .ok_or_else(|| missing(table))?;
    let deleted = i.method == "DELETE";
    if table == "projects" {
        media::after_project(app, &row, deleted).await;
    }
    if deleted {
        Ok(json!({"success":true}))
    } else {
        Ok(row)
    }
}

async fn list(app: &App, t: &str, i: &Input<'_>) -> Result {
    let limit = match i.param("limit").trim() {
        "" if t == "logs" => 6,
        "" => 10,
        n => n
            .parse::<usize>()
            .ok()
            .filter(|n| (1..=100).contains(n))
            .ok_or_else(|| Error::bad("Invalid limit parameter"))?,
    };
    let cursor = i.param("cursor");
    if cursor.chars().count() > 64 {
        return Err(Error::bad("Invalid cursor parameter"));
    }
    let comments = t == "comments";
    let pinned = matches!(t, "posts" | "projects");
    let category = i.param("category");
    let published = i.param("published");
    if t == "logs" {
        if category.chars().count() > 50 {
            return Err(Error::bad("Invalid category parameter"));
        }
        if !matches!(published, "" | "all" | "published") {
            return Err(Error::bad("Invalid published parameter"));
        }
    }
    let (dir, op) = match if comments { "" } else { i.param("sort") } {
        "oldest" => ("ASC", ">"),
        "newest" => ("DESC", "<"),
        s if s.trim().is_empty() => ("DESC", "<"),
        _ => return Err(Error::bad("Invalid sort parameter")),
    };
    let all = comments || i.user.admin && (t != "logs" || published == "all");
    let visible = if all { "true" } else { "t.is_published=true" };
    let cursor_visible = if comments || i.user.admin {
        "true"
    } else {
        "is_published=true"
    };
    let pin = if pinned {
        "COALESCE(is_pinned,false)"
    } else {
        "false"
    };
    let current = if pinned {
        "COALESCE(t.is_pinned,false)"
    } else {
        "(false::boolean)"
    };
    let projection = if comments {
        r#"(to_jsonb(t)-'user_id') || jsonb_build_object('user',CASE WHEN u.id IS NULL THEN NULL ELSE jsonb_build_object('id',u.id,'name',u.name,'image',u.image) END)"#
    } else {
        "to_jsonb(t)"
    };
    let join = if comments {
        r#"LEFT JOIN "user" u ON u.id=t.user_id"#
    } else {
        ""
    };
    let filter = t == "logs" && !matches!(category, "" | "all");
    let category_pred = if filter { "AND t.category=$3" } else { "" };
    // A hidden or missing cursor is the first page. The pin group always descends.
    let sql = format!(
        r#"WITH c AS (SELECT id,"createdAt",{pin} AS pinned FROM {t} WHERE id=$1 AND {cursor_visible})
 SELECT {projection} FROM {t} t {join} LEFT JOIN c ON true
 WHERE {visible} {category_pred} AND (c.id IS NULL OR {current}<c.pinned OR
 ({current}=c.pinned AND (t."createdAt",t.id) {op} (c."createdAt",c.id)))
 ORDER BY {current} DESC,t."createdAt" {dir},t.id {dir} LIMIT $2"#
    );
    let mut q = sqlx::query_scalar::<_, Value>(&sql)
        .bind(cursor)
        .bind((limit + 1) as i64);
    if filter {
        q = q.bind(category)
    }
    let mut rows = q.fetch_all(&app.pool).await?;
    let more = rows.len() > limit;
    rows.truncate(limit);
    let mut out = json!({"items":rows.into_iter().map(dto).collect::<Vec<_>>()});
    if more {
        out["nextCursor"] = out["items"][limit - 1]["id"].clone()
    }
    Ok(out)
}

async fn article(app: &App, table: &str, i: &Input<'_>) -> Result<Option<Value>> {
    let create = i.method == "POST";
    let id = if create {
        cuid2::create_id()
    } else {
        i.id.to_string()
    };
    let title = i.optional("title")?.unwrap_or_default();
    let content = i.optional("content")?.unwrap_or_default();
    if table == "logs" {
        let cat = i.optional("category")?.unwrap_or_default();
        if !check(title, 200) || !check(content, 10000) || !check(cat, 50) {
            return Err(Error::bad("Invalid log payload"));
        }
        let sql = if create {
            "INSERT INTO logs AS t(id,title,content,category,is_published) VALUES($1,$2,$3,$4,true) RETURNING to_jsonb(t)"
        } else {
            r#"UPDATE logs t SET title=$2,content=$3,category=$4,"updatedAt"=now() WHERE id=$1 RETURNING to_jsonb(t)"#
        };
        Ok(sqlx::query_scalar(sql)
            .bind(id)
            .bind(title)
            .bind(content)
            .bind(cat)
            .fetch_optional(&app.pool)
            .await?)
    } else {
        if !check(title, 200) || !check(content, 100000) {
            return Err(Error::bad("Invalid post payload"));
        }
        let clean = security::sanitize(content, true);
        if clean.trim().is_empty() {
            return Err(Error::bad("Content cannot be empty"));
        }
        let sql = if create {
            r#"INSERT INTO posts AS t(id,title,content,is_published,is_pinned,"publishedAt") VALUES($1,$2,$3,true,false,now()) RETURNING to_jsonb(t)"#
        } else {
            r#"UPDATE posts t SET title=$2,content=$3,"updatedAt"=now() WHERE id=$1 RETURNING to_jsonb(t)"#
        };
        Ok(sqlx::query_scalar(sql)
            .bind(id)
            .bind(title)
            .bind(clean)
            .fetch_optional(&app.pool)
            .await?)
    }
}

async fn project(app: &App, i: &Input<'_>) -> Result<Option<Value>> {
    let invalid = || Error::bad("Invalid project payload");
    let (name, description, image) = (i.field("name"), i.field("description"), i.field("image"));
    if !check(name, 150)
        || !check(description, 2000)
        || !check(image, 2048)
        || i.optional("imageUrl")?
            .is_some_and(|s| s.chars().count() > 2048)
    {
        return Err(invalid());
    }
    if !security::http_url(image) {
        return Err(Error::bad("Image URL must use http or https protocol"));
    }
    for (k, label) in [
        ("websiteLink", "Website"),
        ("githubLink", "GitHub"),
        ("youtubeLink", "YouTube"),
    ] {
        if let Some(link) = i.optional(k)? {
            if !check(link, 2048) {
                return Err(invalid());
            }
            if !security::http_url(link) {
                return Err(Error::bad(&format!(
                    "{label} link must use http or https protocol"
                )));
            }
        }
    }
    let (id, sql) = if i.method == "POST" {
        (
            cuid2::create_id(),
            "INSERT INTO projects AS t(id,name,description,image,website_link,github_link,youtube_link,is_pinned,is_published) VALUES($1,$2,$3,$4,$5,$6,$7,false,true) RETURNING to_jsonb(t)",
        )
    } else {
        (
            i.id.into(),
            r#"UPDATE projects t SET name=$2,description=$3,image=$4,website_link=$5,github_link=$6,youtube_link=$7,"updatedAt"=now() WHERE id=$1 RETURNING to_jsonb(t)"#,
        )
    };
    Ok(sqlx::query_scalar(sql)
        .bind(id)
        .bind(name)
        .bind(description)
        .bind(image)
        .bind(i.optional("websiteLink")?)
        .bind(i.optional("githubLink")?)
        .bind(i.optional("youtubeLink")?)
        .fetch_optional(&app.pool)
        .await?)
}

async fn comment(app: &App, i: &Input<'_>) -> Result {
    let content = i.optional("content")?.unwrap_or("");
    if i.method != "DELETE" && !check(content, 1000) {
        return Err(Error::bad("Content must be between 1 and 1000 characters"));
    }
    let author = &i.user.id;
    if i.method != "POST" {
        let owner = sqlx::query_scalar::<_, String>("SELECT user_id FROM comments WHERE id=$1")
            .bind(i.id)
            .fetch_optional(&app.pool)
            .await?
            .ok_or_else(|| missing("comments"))?;
        if i.method == "DELETE" {
            if &owner != author && !i.user.admin {
                return Err(Error::new(
                    403,
                    "Forbidden: You are not authorized to delete this comment",
                ));
            }
            sqlx::query("DELETE FROM comments WHERE id=$1 AND (user_id=$2 OR $3)")
                .bind(i.id)
                .bind(author)
                .bind(i.user.admin)
                .execute(&app.pool)
                .await?;
            return Ok(json!({"success":true}));
        }
        if &owner != author {
            return Err(Error::new(
                403,
                "Forbidden: You are not the author of this comment",
            ));
        }
    }
    let res = upstream(
        app.client
            .post(&app.cfg.providers.profanity)
            .timeout(Duration::from_secs(3))
            .json(&json!({"message":content})),
    )
    .await;
    match res.ok().and_then(|v| v["isProfanity"].as_bool()) {
        Some(true) => return Err(Error::bad("Message contains profanity!")),
        None => {
            return Err(Error::new(
                503,
                "Unable to verify message right now. Please try again.",
            ));
        }
        _ => {}
    }
    let (id, sql) = if i.method == "POST" {
        (
            cuid2::create_id(),
            "INSERT INTO comments AS t(id,user_id,content) VALUES($1,$2,$3) RETURNING to_jsonb(t)",
        )
    } else {
        (
            i.id.to_owned(),
            "UPDATE comments t SET content=$3 WHERE id=$1 AND user_id=$2 RETURNING to_jsonb(t)",
        )
    };
    sqlx::query_scalar(sql)
        .bind(id)
        .bind(author)
        .bind(content)
        .fetch_optional(&app.pool)
        .await?
        .map(dto)
        .ok_or_else(|| missing("comments"))
}

async fn bio(app: &App, i: &Input<'_>) -> Result {
    for (k, label, max) in [
        ("name", "Name", 100),
        ("role", "Role", 150),
        ("avatar", "Avatar", 500),
        ("greeting", "Greeting", 150),
        ("content", "Content", 20000),
    ] {
        if let Some(s) = i.optional(k)?
            && !check(s, max)
        {
            return Err(Error::bad(&format!(
                "{label} must be between 1 and {max} characters"
            )));
        }
    }
    if i.optional("avatar")?.is_some_and(|s| !security::avatar(s)) {
        return Err(Error::bad("Invalid avatar URL"));
    }
    let now = chrono::Utc::now().naive_utc();
    let mut row =
        sqlx::query_scalar::<_, Value>("SELECT to_jsonb(t) FROM bio t WHERE id='default'")
            .fetch_optional(&app.pool)
            .await?
            .unwrap_or_else(|| {
                json!({
                    "id":"default", "name":"Baiq", "role":"Student • Developer",
                    "avatar":"/assets/images/home-pic.webp", "greeting":"Hello ~",
                    "content":include_str!("bio.html").trim(), "createdAt":now, "updatedAt":now
                })
            });
    for k in ["name", "role", "avatar", "greeting", "content"] {
        if let Some(s) = i.optional(k)? {
            row[k] = json!(s)
        }
    }
    let safe = security::sanitize(row["content"].as_str().unwrap_or(""), false);
    if i.optional("content")?.is_some() && safe.trim().is_empty() {
        return Err(Error::bad("Bio content cannot be empty"));
    }
    row["content"] = json!(safe);
    if i.method == "GET" {
        return Ok(dto(row));
    }
    let mut query = sqlx::query_scalar(
        r#"INSERT INTO bio AS t(id,name,role,avatar,greeting,content) VALUES('default',$1,$2,$3,$4,$5)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,role=excluded.role,avatar=excluded.avatar,greeting=excluded.greeting,content=excluded.content,"updatedAt"=now() RETURNING to_jsonb(t)"#,
    );
    for k in ["name", "role", "avatar", "greeting", "content"] {
        query = query.bind(row[k].as_str().unwrap())
    }
    Ok(dto(query.fetch_one(&app.pool).await?))
}
