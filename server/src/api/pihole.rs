//! Pi-hole's own API behind the dashboard's login. What the dashboard manages itself can't be changed through it.
use super::{done, Fail, Res};
use crate::app::App;
use gateway_http::server::{Request, Response};
use gateway_runtime::spawn;
use serde_json::Value;
use std::rc::Rc;

const OPEN: [&str; 14] = [
    "action", "clients", "config", "dhcp", "dns", "domains", "groups", "history", "info", "lists", "logs", "network", "queries", "search",
];
const MANAGED: [&str; 8] = [
    "dns.upstreams", "dns.listeningMode", "dhcp.active", "dhcp.start", "dhcp.end", "dhcp.router", "dhcp.leaseTime", "misc.readOnly",
];
const WEB_ALLOWED: [&str; 5] = ["excludeClients", "excludeDomains", "maxHistory", "maxClients", "temp"];

fn editable(config: &Value) -> bool {
    let sections = config.as_object().into_iter().flatten();
    sections.into_iter().all(|(section, keys)| match section.as_str() {
        "files" => false,
        "webserver" => keys.as_object().is_some_and(|k| {
            k.iter().all(|(name, v)| name == "api" && v.as_object().is_some_and(|v| v.keys().all(|k| WEB_ALLOWED.contains(&k.as_str()))))
        }),
        _ => keys.as_object().is_some_and(|k| k.keys().all(|key| !MANAGED.contains(&format!("{section}.{key}").as_str()))),
    })
}

fn check(request: &Request, path: &[&str]) -> Result<(), Fail> {
    let first = path.first().and_then(|p| p.split(':').next()).unwrap_or("");
    let known = OPEN.contains(&first) || ["stats", "teleporter"].contains(&first);
    if !known || path.iter().any(|p| [".", ".."].contains(p)) || path == ["action", "gravity"] {
        return Err(Fail(404, "Not found".into()));
    }
    if request.method == "GET" || first != "config" {
        return Ok(());
    }
    let allowed = match path {
        ["config"] => serde_json::from_slice::<Value>(&request.body).is_ok_and(|v| editable(&v["config"])),
        ["config", "dns", "hosts" | "cnameRecords" | "revServers", _] | ["config", "dhcp", "hosts", _] => true,
        _ => false,
    };
    if allowed { Ok(()) } else { Err("The dashboard manages that setting".into()) }
}

pub async fn forward(app: &App, request: &Request, path: &[&str]) -> Result<Response, Fail> {
    check(request, path)?;
    let method = match request.method.as_str() {
        "GET" => "GET",
        "POST" => "POST",
        "PUT" => "PUT",
        "PATCH" => "PATCH",
        "DELETE" => "DELETE",
        _ => return Err(Fail(405, "Not allowed".into())),
    };
    let target = request.url.target.replacen("/api/pihole", "/api", 1);
    let kind = request.headers.get("content-type").unwrap_or("application/json");
    let answer = app.pihole.forward(method, target, kind, &request.body).await?;
    if !answer.is_ok() {
        let v: Value = serde_json::from_slice(&answer.body).unwrap_or(Value::Null);
        return Err(Fail(if answer.status == 401 { 502 } else { answer.status }, crate::pihole::refusal(&v)));
    }
    if method != "GET" {
        // Lists report bad entries inside a successful answer.
        let v: Value = serde_json::from_slice(&answer.body).unwrap_or(Value::Null);
        if let Some(e) = v["processed"]["errors"][0]["error"].as_str() {
            return Err(e.into());
        }
        if ["config", "teleporter"].contains(&path[0]) {
            let _ = app.sync_now().await;
        }
    }
    let mut response = Response::new(answer.status, answer.headers.get("content-type").unwrap_or(""), answer.body);
    if let Some(name) = answer.headers.get("content-disposition") {
        response.headers.set("content-disposition", name);
    }
    Ok(response)
}

/// Download the block lists again. This takes minutes, so it runs on its own and `lists_state` tells how it went.
pub fn update_lists(app: &Rc<App>) -> Res {
    if app.gravity.replace("running".into()) == "running" {
        return done(None);
    }
    let app = app.clone();
    spawn(async move {
        let result = app.docker.update_lists().await;
        app.gravity.replace(match result {
            Ok(()) => "done".into(),
            Err(e) => format!("failed: {e}"),
        });
    });
    done(None)
}
