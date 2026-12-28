//! The first run: download Clash and Pi-hole, ask how they should be set up, and start them.
use super::{addresses, done, routing, Fail, Res};
use crate::{app::App, engine, links, Addresses};
use gateway_runtime::join;
use serde::Deserialize;
use serde_json::json;
use std::rc::Rc;

pub async fn show(app: &App) -> Res {
    let mut containers = app.docker.status().await;
    app.engine.describe(&mut containers);
    let (clash, pihole) = join(engine::downloaded(app, "clash"), engine::downloaded(app, "pihole")).await;
    for c in containers.as_array_mut().into_iter().flatten() {
        c["downloaded"] = json!(if c["name"] == "clash" { clash } else { pihole });
    }
    let (c, s) = (&app.cfg, app.state());
    Ok(json!({
        "step": engine::step(app), "containers": containers, "card": c.card, "subnet": c.lan_subnet, "router": c.lan_gateway,
        "gateway": c.clash_ip, "dns": c.pihole_ip, "dhcp": [s.pihole.dhcp_start, s.pihole.dhcp_end], "servers": s.clash.dns
    }))
}

pub fn download(app: &App) -> Res {
    if engine::step(app) == "new" {
        engine::download(app);
    }
    done(None)
}

#[derive(Deserialize)]
pub struct Wanted {
    /// Clash's address, which devices use as their gateway.
    gateway: String,
    /// The servers that Clash asks.
    servers: Vec<String>,
    /// One node to begin with, or nothing.
    link: String,
    /// Pi-hole's address, which devices use for DNS.
    dns: String,
    dhcp: [String; 2],
}

pub async fn start(app: &Rc<App>, wanted: Wanted) -> Res {
    if !["new", "download"].contains(&engine::step(app).as_str()) {
        return Err(Fail(409, "It has already started".into()));
    }
    if !engine::downloaded(app, "clash").await || !engine::downloaded(app, "pihole").await {
        return Err("Clash and Pi-hole aren't downloaded yet".into());
    }
    let link = wanted.link.trim();
    let node = if link.is_empty() { None } else { Some(links::parse(link)?) };
    let new = Addresses { web: app.cfg.web_ip.clone(), pihole: wanted.dns, clash: wanted.gateway };
    let [start, end] = &wanted.dhcp;
    addresses::check(app, &new, [start, end]).await?;
    app.preset([&new.clash, &new.pihole], |s| {
        if let Some(node) = node {
            routing::push_node(s, node);
        }
        (s.pihole.dhcp_start, s.pihole.dhcp_end) = (start.clone(), end.clone());
        s.clash.dns = wanted.servers;
        Ok(())
    })
    .await?;
    engine::start(app);
    addresses::keep(app, &new)?;
    done(None)
}
