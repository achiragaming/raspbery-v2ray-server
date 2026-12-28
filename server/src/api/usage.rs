use super::{done, Res};
use crate::{app::App, state::Plan, usage::Filter};
use gateway_http::server::Request;
use jiff::Zoned;
use serde::Deserialize;
use serde_json::json;

pub fn usage(app: &App, request: &Request) -> Res {
    let days = request.url.param("days").and_then(|d| d.parse().ok()).unwrap_or(1).clamp(1, 90);
    let param = |name| request.url.param(name).filter(|v| !v.is_empty());
    let filter = Filter { device: param("device"), node: param("node"), line: param("line") };
    let state = app.state();
    let mut report = app.monitor.usage.borrow().report(&Zoned::now(), days, &filter, state.plan.day);
    for row in report["devices"].as_array_mut().into_iter().flatten() {
        let ip = row["name"].as_str().unwrap_or("").to_string();
        row["ip"] = ip.clone().into();
        row["name"] = state.devices.get(&ip).map(|d| d.name.clone()).unwrap_or_default().into();
    }
    report["plan"] = json!(state.plan);
    report["history_days"] = json!(state.history_days);
    Ok(report)
}

pub fn live(app: &App) -> Res {
    Ok(app.monitor.usage.borrow().live())
}

#[derive(Deserialize)]
pub struct Change {
    plan: Plan,
    history_days: u16,
}

pub async fn set_usage(app: &App, change: Change) -> Res {
    done(
        app.update(|s| {
            s.plan = change.plan;
            s.history_days = change.history_days;
            Ok(())
        })
        .await?,
    )
}
