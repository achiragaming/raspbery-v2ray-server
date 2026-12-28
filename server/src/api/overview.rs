use super::Res;
use crate::{
    app::App,
    clash::now,
    state::{VPN, node_name},
};
use gateway_runtime::{join, timeout};
use serde_json::{Value, json};
use std::{future::Future, time::Duration};

/// One slow part must not hold up the others.
async fn soon(part: impl Future<Output = Result<Value, String>>) -> Result<Value, String> {
    timeout(Duration::from_secs(3), part).await.unwrap_or_else(|_| Err("No answer".into()))
}

pub async fn overview(app: &App) -> Res {
    let clash = join(join(soon(app.clash.get(&["proxies"])), soon(app.clash.get(&["connections"]))), soon(app.clash.get(&["version"])));
    let pihole = join(soon(app.pihole.get(&["stats", "summary"])), soon(app.pihole.get(&["dns", "blocking"])));
    let ((((proxies, conns), version), (summary, block)), containers) = join(join(clash, pihole), app.docker.status()).await;
    let mut containers = containers;
    app.engine.describe(&mut containers);
    let st = app.state();
    let proxies = proxies.unwrap_or(Value::Null);
    let nodes: Vec<Value> = st
        .nodes
        .iter()
        .map(|n| {
            let p = &proxies["proxies"][node_name(n)];
            let history: Vec<u64> = p["history"].as_array().into_iter().flatten().filter_map(|h| h["delay"].as_u64()).collect();
            json!({"name": node_name(n), "alive": p["alive"], "history": history})
        })
        .collect();
    let conns = conns.unwrap_or(Value::Null);
    let problems = app.clash.problems.borrow();
    let recent: Vec<Value> = problems.iter().rev().take(20).map(|(t, m)| json!({"time": t, "text": m})).collect();
    let hour = problems.iter().filter(|(t, _)| now() - t < 3600).count();
    let mut internet = app.monitor.internet.describe();
    if let Some(ip) = internet["culprit"]["ip"].as_str().map(String::from) {
        internet["culprit"]["name"] = json!(st.devices.get(&ip).map(|d| &d.name).filter(|n| !n.is_empty()));
    }
    Ok(json!({
        "internet": internet,
        "clash": {"up": version.is_ok(), "version": version.ok().map(|v| v["version"].clone())},
        "active": proxies["proxies"][VPN]["now"], "default": st.default_target, "nodes": nodes,
        "connections": conns["connections"].as_array().map(Vec::len).unwrap_or(0),
        "down_total": conns["downloadTotal"], "up_total": conns["uploadTotal"],
        "pihole": {"up": summary.is_ok(), "queries": summary.as_ref().ok().map(|s| s["queries"].clone()), "blocking": block.ok()},
        "containers": containers, "card": app.cfg.card, "sync_error": *app.sync_error.borrow(),
        "events": app.monitor.events.borrow().iter().take(50).collect::<Vec<_>>(),
        "problems": {"hour": hour, "recent": recent}
    }))
}
