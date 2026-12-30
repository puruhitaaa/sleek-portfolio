use super::*;
use guard::escape;
use token::Turn;
async fn call(app: &App, path: &str, body: Value, seconds: u64) -> Result {
    let req = app
        .client
        .post(format!("{}/v1beta/{path}", app.cfg.providers.gemini))
        .timeout(Duration::from_secs(seconds))
        .header("x-goog-api-key", &app.cfg.gemini)
        .json(&body);
    upstream(req).await.map_err(|code| {
        if code == 429 {
            Error::limited("Chat is busy right now. Please try again shortly.", 60)
        } else {
            unavailable()
        }
    })
}
pub async fn classify(
    app: &App,
    owner: &str,
    message: &str,
    last: Option<&Turn>,
) -> Result<Option<Value>> {
    if app.cfg.decision == "off" {
        return Ok(None);
    }
    let mut input = String::new();
    if let Some(last) = last {
        input.push_str(&format!("Previous visitor question: {}\n", escape(&last.u)))
    }
    input.push_str(&format!("Current visitor message: {}", escape(message)));
    let mut questions: Value = serde_json::from_str(include_str!("questions.json")).unwrap();
    let instruction = &mut questions["is_about_owner"]["instructions"];
    *instruction = json!(instruction.as_str().unwrap().replace("{owner}", owner));
    let response = call(
        app,
        "decisions",
        json!({"model":app.cfg.decision,"input":input,"questions":questions}),
        4,
    )
    .await?;
    let score = |k: &str| {
        let v = &response["answers"][k];
        if v["type"] != "noul" {
            return Err(unavailable());
        }
        v["noul"].as_f64().ok_or_else(unavailable)
    };
    let about = score("is_about_owner")?;
    let injection = score("is_prompt_injection")?;
    Ok(if injection > 0.3 {
        Some(reply("policy"))
    } else if about < 0.7 {
        Some(reply("off_topic"))
    } else {
        None
    })
}
fn texts(value: &Value) -> impl DoubleEndedIterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}
fn extract(v: &Value) -> String {
    let mut parts = vec![];
    'outer: for step in texts(&v["steps"]).rev() {
        match step["type"].as_str() {
            Some("user_input") => break,
            Some("thought") => continue,
            Some("model_output") => {}
            _ if !parts.is_empty() => break,
            _ => continue,
        }
        for item in texts(&step["content"]).rev() {
            if item["type"] == "text" {
                parts.push(item["text"].as_str().unwrap_or(""))
            } else if !parts.is_empty() {
                break 'outer;
            }
        }
    }
    parts.reverse();
    let joined = parts.concat();
    if !joined.trim().is_empty() {
        return joined.trim().into();
    }
    let out = v["output_text"].as_str().unwrap_or("").trim();
    if !out.is_empty() {
        return out.into();
    }
    texts(&v["outputs"])
        .filter(|v| v["type"] == "text")
        .filter_map(|v| v["text"].as_str())
        .collect::<String>()
        .trim()
        .into()
}
pub async fn generate(
    app: &App,
    ctx: &context::Context,
    history: &[Turn],
    message: &str,
) -> Result<Option<String>> {
    let canary = cuid2::create_id();
    let prompt = format!(
        include_str!("prompt.txt"),
        owner = ctx.name,
        canary = canary,
        context = ctx.text
    );
    let mut input = String::new();
    if !history.is_empty() {
        input.push_str("<conversation_history>\n");
        for turn in history {
            input.push_str(&format!(
                "Visitor: {}\nAssistant: {}\n",
                escape(&turn.u),
                escape(&turn.a)
            ))
        }
        input.push_str("</conversation_history>\n\n");
    }
    input.push_str(&format!(
        "<visitor_message>\n{}\n</visitor_message>",
        escape(message)
    ));
    let level = match app.cfg.model.as_str() {
        "gemini-3.8-flash" | "gemini-4-hydrogen" => "low",
        _ => "minimal",
    };
    let body = json!({
        "model":app.cfg.model, "store":false, "system_instruction":prompt.trim_end(),
        "input":input, "generation_config":{"max_output_tokens":400,"thinking_level":level}
    });
    let res = call(app, "interactions", body, 12).await?;
    let text = extract(&res);
    if text.is_empty() {
        return Err(unavailable());
    }
    Ok(guard::sanitize(&text, &app.cfg, &canary))
}

#[test]
fn interaction_shapes() {
    let v = json!({"steps":[{"type":"user_input"},{"type":"thought","content":[{"type":"text","text":"hidden"}]},{"type":"model_output","content":[{"type":"text","text":"Hello "},{"type":"text","text":"world!"}]}]});
    assert_eq!(extract(&v), "Hello world!");
    assert_eq!(extract(&json!({"output_text":" fallback "})), "fallback");
    assert_eq!(
        extract(
            &json!({"outputs":[{"type":"thought","text":"hidden"},{"type":"text","text":"shown"}]})
        ),
        "shown"
    );
}
