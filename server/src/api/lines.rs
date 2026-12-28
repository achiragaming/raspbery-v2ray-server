use super::{Res, done};
use crate::{
    app::App,
    lines,
    state::{Line, LineUse, MAIN_LINE, Sharing, node_name},
};
use serde::Deserialize;
use serde_json::{Value, json};

/// A line works when any node answers through it.
pub async fn lines(app: &App) -> Res {
    let state = app.state();
    let proxies = app.clash.get(&["proxies"]).await.unwrap_or(Value::Null);
    let errors = app.lines.errors.borrow();
    let alone = app.lines.ready().is_empty();
    let row = |name: &str| {
        let through = state.nodes.iter().map(|n| if alone { node_name(n).to_string() } else { format!("{}/{name}", node_name(n)) });
        let seen: Vec<Value> = through.map(|p| proxies["proxies"][p].clone()).collect();
        let delay = seen
            .iter()
            .filter(|p| p["alive"] == true)
            .filter_map(|p| p["history"].as_array()?.last()?["delay"].as_u64())
            .filter(|d| *d > 0)
            .min();
        // Only these ways of sharing settle on one line. Clash says which.
        let picks = matches!(state.line_use.mode, Sharing::Fastest | Sharing::Backup) && !alone;
        let used =
            picks.then(|| state.nodes.iter().map(node_name).any(|n| proxies["proxies"][n]["now"].as_str() == Some(&format!("{n}/{name}"))));
        json!({"name": name, "delay": delay, "error": errors.get(name), "used": used, "share": state.line_use.share(name)})
    };
    let mut rows = vec![row(MAIN_LINE)];
    rows[0]["router"] = json!(app.cfg.lan_gateway);
    rows[0]["address"] = json!(app.cfg.clash_ip);
    for l in &state.lines {
        let mut r = row(&l.name);
        r["card"] = json!(l.card);
        r["address"] = json!(l.address);
        r["router"] = json!(l.router);
        if alone {
            r["delay"] = Value::Null;
        }
        rows.push(r);
    }
    let first = Some(state.line_use.first.as_str()).filter(|f| !f.is_empty()).unwrap_or(MAIN_LINE);
    Ok(json!({"mode": state.line_use.mode, "first": first, "lines": rows}))
}

#[derive(Deserialize)]
pub struct Wanted {
    #[serde(flatten)]
    line_use: LineUse,
    lines: Vec<Line>,
}

pub async fn set(app: &App, wanted: Wanted) -> Res {
    app.update(|s| {
        s.lines = wanted.lines;
        s.line_use = wanted.line_use;
        // What was set for a line goes with it.
        let known = |name: &str| name == MAIN_LINE || s.lines.iter().any(|l| l.name == name);
        s.line_use.shares.retain(|name, _| known(name));
        if !known(&s.line_use.first) {
            s.line_use.first.clear();
        }
        Ok(())
    })
    .await?;
    // Attaching the card comes after saving, and Clash's config once more after that.
    app.sync_now().await?;
    let errors = app.lines.errors.borrow();
    done((!errors.is_empty()).then(|| errors.iter().map(|(name, e)| format!("{name}: {e}")).collect::<Vec<_>>().join("; ")))
}

pub async fn detect(app: &App, card: &str) -> Res {
    if !card.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
        return Err("That isn't a network card".into());
    }
    Ok(lines::detect(&app.docker, card).await?)
}
