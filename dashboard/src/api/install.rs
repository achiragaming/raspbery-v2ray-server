//! The first run: what is about to be set up, and how far it is.
use super::{done, routing, Fail, Res};
use crate::{app::App, engine, links};
use serde::Deserialize;
use serde_json::json;

pub async fn show(app: &App) -> Res {
    let mut containers = app.docker.status().await;
    app.engine.describe(&mut containers);
    let c = &app.cfg;
    Ok(json!({
        "started": engine::started(app), "ready": engine::ready(app), "containers": containers,
        "network": {"subnet": c.lan_subnet, "router": c.lan_gateway, "pihole": c.pihole_ip, "clash": c.clash_ip, "card": c.card}
    }))
}

#[derive(Deserialize)]
pub struct Wanted {
    /// One node to begin with.
    link: String,
}

pub async fn start(app: &App, wanted: Wanted) -> Res {
    if engine::started(app) {
        return Err(Fail(409, "It has already started".into()));
    }
    let link = wanted.link.trim();
    if !link.is_empty() {
        let node = links::parse(link)?;
        app.preset(|s| {
            routing::push_node(s, node);
            Ok(())
        })
        .await?;
    }
    engine::start(app);
    done(None)
}
