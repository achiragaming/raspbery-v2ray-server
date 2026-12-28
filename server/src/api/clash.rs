//! What Clash is doing right now.
use super::{Fail, Res, done};
use crate::app::App;
use serde::Deserialize;
use serde_json::{Map, Value, json};

/// Bytes down and up in each of the last seconds.
pub fn traffic(app: &App) -> Res {
    Ok(json!(*app.clash.traffic.borrow()))
}

/// Nodes and groups by name, with what each group uses at the moment.
pub async fn proxies(app: &App) -> Res {
    let all = app.clash.get(&["proxies"]).await?;
    let state = app.state();
    let mut out = Map::new();
    for name in state.targets() {
        let p = &all["proxies"][&name];
        let delay = p["history"].as_array().and_then(|h| h.last()).map(|h| h["delay"].clone());
        out.insert(
            name,
            json!({"alive": p["alive"], "delay": delay, "now": p["now"], "pinned": p["fixed"].as_str().filter(|f| !f.is_empty())}),
        );
    }
    Ok(Value::Object(out))
}

#[derive(Deserialize)]
pub struct Pick {
    target: Option<String>,
}

/// Make a group use one member, or let it choose again.
pub async fn pick(app: &App, group: &str, pick: Pick) -> Res {
    let state = app.state();
    let known = state.group(group).ok_or("That group no longer exists")?;
    match &pick.target {
        Some(t) if !known.members.contains(t) => return Err("That isn't in the group".into()),
        Some(t) => app.clash.pick(group, Some(t)).await?,
        None => app.clash.pick(group, None).await?,
    }
    done(None)
}

pub async fn delay(app: &App, name: &str) -> Res {
    let state = app.state();
    if !state.targets().iter().any(|t| t == name) {
        return Err(Fail(404, "That no longer exists".into()));
    }
    let url = state.group(name).map(|g| g.url.as_str()).filter(|u| !u.is_empty()).unwrap_or(&state.clash.health_url);
    Ok(json!({"ms": app.clash.delay(name, url, 8000).await?}))
}

pub async fn speed(app: &App, name: &str) -> Res {
    if name == "REJECT" || !app.state().targets().iter().any(|t| t == name) {
        return Err(Fail(404, "That no longer exists".into()));
    }
    let (bytes, seconds) = app.clash.speed(name).await?;
    Ok(json!({"mbps": bytes as f64 * 8e-6 / seconds, "bytes": bytes}))
}

pub async fn connections(app: &App) -> Res {
    let all = app.clash.get(&["connections"]).await?;
    let state = app.state();
    // What Clash asks for itself comes from nowhere.
    let own = |ip: &str| match ip {
        "" => Some("Clash"),
        _ if ip == app.cfg.clash_ip => Some("Clash"),
        _ if ip == app.cfg.pihole_ip => Some("Pi-hole"),
        _ => None,
    };
    let list: Vec<Value> = all["connections"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|c| {
            let m = &c["metadata"];
            let host = [&m["host"], &m["sniffHost"], &m["destinationIP"]].into_iter().find(|h| h.as_str().is_some_and(|h| !h.is_empty()));
            let source = m["sourceIP"].as_str().unwrap_or("");
            let path: Vec<&str> = c["chains"].as_array().into_iter().flatten().rev().filter_map(Value::as_str).collect();
            json!({
                "id": c["id"], "host": host, "port": m["destinationPort"], "ip": m["destinationIP"], "network": m["network"],
                "source": source, "device": own(source).or(state.devices.get(source).map(|d| d.name.as_str()).filter(|n| !n.is_empty())),
                "rule": c["rule"], "value": c["rulePayload"], "path": path,
                "down": c["download"], "up": c["upload"], "start": c["start"]
            })
        })
        .collect();
    Ok(json!({"connections": list, "down_total": all["downloadTotal"], "up_total": all["uploadTotal"], "memory": all["memory"]}))
}

pub async fn close(app: &App, id: Option<&str>) -> Res {
    app.clash.close(id).await?;
    done(None)
}

pub async fn rule_sets(app: &App) -> Res {
    let all = app.clash.get(&["providers", "rules"]).await?;
    Ok(json!(all["providers"]))
}

pub async fn refresh_rule_set(app: &App, name: &str) -> Res {
    app.clash.refresh_rule_set(name).await?;
    done(None)
}
