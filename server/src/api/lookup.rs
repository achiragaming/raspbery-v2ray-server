//! What happens to a site: does Pi-hole block it, which rule catches it, and how fast each way out is.
use super::{Fail, Res};
use crate::{app::App, state::node_name};
use gateway_runtime::{join, join_all};
use serde_json::{Value, json};

/// The entries that decide, and whether they block. An allowed domain wins over any list.
fn verdict(found: &Value) -> Value {
    let list = |key: &str| found["search"][key].as_array().into_iter().flatten().filter(|e| e["enabled"] != false);
    let (domains, lists): (Vec<_>, Vec<_>) = (list("domains").collect(), list("gravity").collect());
    let named = |kind: &str| domains.iter().find(|d| d["type"] == kind).map(|d| d["domain"].clone());
    if let Some(by) = named("allow") {
        return json!({"blocked": false, "by": by});
    }
    let by = named("deny").or_else(|| lists.iter().find(|g| g["type"] == "block").map(|g| g["address"].clone()));
    json!({"blocked": by.is_some(), "by": by})
}

pub async fn lookup(app: &App, site: &str) -> Res {
    let site = site.trim();
    let url = if site.contains("://") { site.to_string() } else { format!("https://{site}") };
    let parsed = url::Url::parse(&url).ok().filter(|u| ["http", "https"].contains(&u.scheme()));
    let host = parsed.as_ref().and_then(|u| u.host_str()).ok_or(Fail::from("That isn't a valid address"))?;
    let port = parsed.as_ref().and_then(|u| u.port_or_known_default()).unwrap_or(443);

    let state = app.state();
    let checks = state.nodes.iter().map(node_name).chain(["DIRECT"]).map(async |node| match app.clash.delay(node, &url, 8000).await {
        Ok(ms) => json!({"node": node, "ms": ms}),
        Err(e) => json!({"node": node, "error": e}),
    });
    let ways = join(app.clash.route(host, port), join_all(checks));
    let dns = async { app.pihole.call("GET", &["search", host], &[("partial", "false")], None).await };
    let (dns, (route, results)) = join(dns, ways).await;
    let route = route.map(|(rule, path)| json!({"rule": rule, "path": path}));
    Ok(json!({"host": host, "dns": dns.ok().map(|v| verdict(&v)), "route": route, "results": results}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowed_domains_win_over_lists() {
        let list = json!([{"type": "block", "enabled": true, "address": "https://l.com/x"}]);
        let found = |domains: Value| json!({"search": {"domains": domains, "gravity": list}});
        assert_eq!(verdict(&found(json!([]))), json!({"blocked": true, "by": "https://l.com/x"}));
        assert_eq!(verdict(&found(json!([{"type": "allow", "enabled": true, "domain": "a.com"}])))["blocked"], false);
        assert_eq!(verdict(&found(json!([{"type": "allow", "enabled": false, "domain": "a.com"}])))["blocked"], true);
    }
}
