use super::*;
use guard::{clamp, escape};
use security::plain;

#[derive(Default)]
pub struct Context {
    pub name: String,
    pub text: String,
    pub keywords: String,
    pub links: Vec<String>,
}
fn link(s: &str) -> bool {
    !s.chars().any(char::is_control)
        && (security::http_url(s)
            || s.starts_with('/') && !s.starts_with("//")
            || s.split_once(':')
                .is_some_and(|(scheme, v)| matches!(scheme, "tel" | "mailto") && !v.is_empty()))
}
impl Context {
    fn keyword(&mut self, s: &str) {
        self.keywords.push(' ');
        self.keywords.push_str(s)
    }
    fn link(&mut self, s: &str) {
        if link(s) && !self.links.iter().any(|l| l == s) {
            self.links.push(s.into())
        }
    }
}
pub async fn load(pool: &PgPool) -> std::result::Result<Context, sqlx::Error> {
    type Article = (String, String, String, String);
    type Project = (
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
    );
    let bio = sqlx::query_as::<_, Article>(
        "SELECT name,role,greeting,content FROM bio WHERE id='default'",
    )
    .fetch_optional(pool);
    let projects = sqlx::query_as::<_, Project>(
        r#"SELECT name,description,website_link,github_link,youtube_link
           FROM projects WHERE is_published
           ORDER BY COALESCE(is_pinned,false) DESC,"createdAt" DESC LIMIT 20"#,
    )
    .fetch_all(pool);
    let posts = sqlx::query_as::<_, Article>(
        r#"SELECT title,content,id,to_char("createdAt",'YYYY-MM-DD')
           FROM posts WHERE is_published
           ORDER BY COALESCE(is_pinned,false) DESC,"createdAt" DESC LIMIT 10"#,
    )
    .fetch_all(pool);
    let logs = sqlx::query_as::<_, Article>(
        r#"SELECT title,content,category,to_char("createdAt",'YYYY-MM-DD')
           FROM logs WHERE is_published ORDER BY "createdAt" DESC LIMIT 10"#,
    )
    .fetch_all(pool);
    let (bio, projects, posts, logs) = tokio::try_join!(bio, projects, posts, logs)?;
    let mut ctx = Context::default();
    let mut sections = vec![];
    if let Some((name, role, greeting, html)) = bio {
        ctx.name = name.trim().into();
        let mut lines = vec!["BIO:".to_string()];
        for (label, s) in [
            ("Name", name),
            ("Role", role),
            ("Greeting", greeting),
            ("About", plain(&html)),
        ] {
            if !s.trim().is_empty() {
                ctx.keyword(&s);
                lines.push(format!("{label}: {}", escape(s.trim())))
            }
        }
        if lines.len() > 1 {
            let dom = scraper::Html::parse_fragment(&html);
            for a in dom.select(&scraper::Selector::parse("a[href]").unwrap()) {
                ctx.link(a.attr("href").unwrap().trim())
            }
            sections.push(lines.join("\n"));
        }
    }
    if !projects.is_empty() {
        let mut lines = vec!["PROJECTS:".to_owned()];
        for (name, desc, w, g, y) in projects {
            let desc = plain(&desc);
            ctx.keyword(&name);
            ctx.keyword(&desc);
            let mut line = format!("- {}", escape(name.trim()));
            if !desc.is_empty() {
                line.push_str(&format!(": {}", escape(&desc)))
            }
            let mut links = vec![];
            for url in [w, g, y].into_iter().flatten() {
                let s = url.trim();
                if link(s) {
                    ctx.link(s);
                    links.push(escape(s))
                }
            }
            if !links.is_empty() {
                line.push_str(&format!(" (Links: {})", links.join(", ")))
            }
            lines.push(line)
        }
        sections.push(lines.join("\n"));
    }
    for (is_post, rows) in [(true, posts), (false, logs)] {
        if rows.is_empty() {
            continue;
        }
        let mut lines = vec![if is_post { "POSTS:" } else { "LOGS:" }.to_string()];
        for (title, content, extra, date) in rows {
            let excerpt = clamp(&plain(&content), if is_post { 350 } else { 200 });
            ctx.keyword(&title);
            ctx.keyword(&excerpt);
            let title = escape(title.trim());
            let text = escape(&excerpt);
            if is_post {
                let path = format!("/posts/{extra}");
                ctx.link(&path);
                lines.push(format!("- {title} [{date}] ({path}): {text}"))
            } else {
                ctx.keyword(&extra);
                let category = if extra.trim().is_empty() {
                    String::new()
                } else {
                    format!(" ({})", escape(extra.trim()))
                };
                lines.push(format!("- {title}{category} [{date}]: {text}"))
            }
        }
        sections.push(lines.join("\n"))
    }
    ctx.text = clamp(&sections.join("\n\n"), 10000);
    if ctx.name.is_empty() {
        ctx.name = "the portfolio owner".into()
    }
    Ok(ctx)
}
