//! The first run: download Clash and Pi-hole, ask how they should be set up, and start them.
use super::{Fail, Res, addresses, done, routing};
use crate::{
    Addresses, Home,
    app::App,
    engine, links,
    state::{Line, State},
};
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
    let s = app.state();
    Ok(json!({
        "step": engine::step(app), "containers": containers, "addresses": addresses::show(app)?, "dhcp": [s.pihole.dhcp_start, s.pihole.dhcp_end], "servers": s.clash.dns
    }))
}

pub fn download(app: &App) -> Res {
    if engine::step(app) == "new" {
        engine::download(app);
    }
    done(None)
}

#[derive(Deserialize)]
pub struct Network {
    /// Internet connections on other cards.
    lines: Vec<Line>,
    /// The card of the devices, unless they are at the router too.
    home: Option<Home>,
    /// Where the dashboard is. On the devices' card it moves along when they get another range.
    web: String,
    /// Clash's address, which devices use as their gateway.
    gateway: String,
    /// Pi-hole's address, which devices use for DNS.
    dns: String,
    dhcp: [String; 2],
}

impl Network {
    async fn check(&self, app: &App) -> Result<Addresses, Fail> {
        let mut new = Addresses {
            web: self.web.clone(),
            web_card: app.cfg.web_card.clone(),
            pihole: self.dns.clone(),
            clash: self.gateway.clone(),
            home: self.home.clone(),
        };
        let mut state = (*app.state()).clone();
        self.fill(&mut state);
        state.validate(&app.cfg.at(&new))?;
        addresses::check(app, &mut new, [&self.dhcp[0], &self.dhcp[1]], &self.lines).await?;
        Ok(new)
    }

    fn fill(&self, s: &mut State) {
        s.lines = self.lines.clone();
        [s.pihole.dhcp_start, s.pihole.dhcp_end] = self.dhcp.clone();
    }
}

/// Before the next question, so that a mistake shows up where it was made.
pub async fn check(app: &App, network: Network) -> Res {
    network.check(app).await?;
    done(None)
}

#[derive(Deserialize)]
pub struct Wanted {
    #[serde(flatten)]
    network: Network,
    /// The servers that Clash asks.
    servers: Vec<String>,
    /// One node to begin with, or nothing.
    link: String,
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
    let new = wanted.network.check(app).await?;
    app.preset(&app.cfg.at(&new), |s| {
        if let Some(node) = node {
            routing::push_node(s, node);
        }
        wanted.network.fill(s);
        s.clash.dns = wanted.servers;
        Ok(())
    })
    .await?;
    engine::start(app);
    addresses::keep(app, &new)?;
    done(None)
}
