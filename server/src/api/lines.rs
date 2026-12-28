use super::{Res, done};
use crate::{
    app::App,
    lines,
    state::{Line, MAIN_LINE, node_name},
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
        json!({"name": name, "delay": delay, "error": errors.get(name)})
    };
    let mut rows = vec![row(MAIN_LINE)];
    rows[0]["router"] = json!(app.cfg.lan_gateway);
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
    Ok(json!({"backup": state.lines_backup, "lines": rows}))
}

#[derive(Deserialize)]
pub struct Wanted {
    backup: bool,
    lines: Vec<Line>,
}

pub async fn set(app: &App, wanted: Wanted) -> Res {
    app.update(|s| {
        s.lines = wanted.lines;
        s.lines_backup = wanted.backup;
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
