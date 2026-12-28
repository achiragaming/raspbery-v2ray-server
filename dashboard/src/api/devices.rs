use super::{done, Res};
use crate::{
    app::App,
    clash::now,
    state::{self, Clock, Device, Schedule, DEFAULT},
};
use gateway_runtime::join;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;

pub async fn devices(app: &App) -> Res {
    let pihole = join(
        app.pihole.get(&["dhcp", "leases"]),
        app.pihole.call("GET", &["network", "devices"], &[("max_devices", "200"), ("max_addresses", "5")], None),
    );
    let ((leases, seen), conns) = join(pihole, app.clash.get(&["connections"])).await;
    let st = app.state();
    let mut all: HashMap<String, Value> = HashMap::new();
    let fixed = [&app.cfg.clash_ip, &app.cfg.pihole_ip, &app.cfg.lan_gateway];
    for d in seen.as_ref().ok().and_then(|v| v["devices"].as_array()).into_iter().flatten() {
        for a in d["ips"].as_array().into_iter().flatten() {
            let Some(ip) = a["ip"].as_str().filter(|ip| ip.parse().is_ok_and(|i| state::in_subnet(i, &app.cfg.lan_subnet))) else {
                continue;
            };
            if now().saturating_sub(a["lastSeen"].as_u64().unwrap_or(0)) < 7 * 86400 && !fixed.iter().any(|f| *f == ip) {
                all.insert(
                    ip.into(),
                    json!({"ip": ip, "name": a["name"], "mac": d["hwaddr"], "vendor": d["macVendor"], "seen": a["lastSeen"]}),
                );
            }
        }
    }
    for l in leases.as_ref().ok().and_then(|v| v["leases"].as_array()).into_iter().flatten() {
        if let Some(ip) = l["ip"].as_str() {
            let e = all.entry(ip.into()).or_insert_with(|| json!({"ip": ip}));
            e["mac"] = l["hwaddr"].clone();
            if l["name"].as_str().is_some_and(|n| n != "*") {
                e["name"] = l["name"].clone();
            }
        }
    }
    let clock = Clock::now();
    for (ip, d) in &st.devices {
        let e = all.entry(ip.clone()).or_insert_with(|| json!({"ip": ip, "mac": d.mac}));
        e["target"] = json!(d.target);
        if d.paused_until > clock.time {
            e["paused_until"] = json!(d.paused_until);
        }
        if !d.name.is_empty() {
            e["name"] = json!(d.name);
        }
    }
    for s in st.schedules.iter().rev().filter(|s| s.active(clock)) {
        for ip in &s.devices {
            all.entry(ip.clone()).or_insert_with(|| json!({"ip": ip}))["schedule"] = json!({"name": s.name, "target": s.target});
        }
    }
    for c in conns.as_ref().ok().and_then(|v| v["connections"].as_array()).into_iter().flatten() {
        if let Some(e) = c["metadata"]["sourceIP"].as_str().and_then(|ip| all.get_mut(ip)) {
            for (k, add) in [("connections", 1), ("down", c["download"].as_u64().unwrap_or(0)), ("up", c["upload"].as_u64().unwrap_or(0))] {
                e[k] = json!(e[k].as_u64().unwrap_or(0) + add);
            }
        }
    }
    let mut list: Vec<Value> = all.into_values().collect();
    list.sort_by_key(|d| d["ip"].as_str().and_then(|i| i.parse::<std::net::Ipv4Addr>().ok()));
    Ok(json!({"devices": list, "targets": st.targets(), "schedules": st.schedules, "error": seen.err()}))
}

fn on_network(app: &App, ip: &str) -> Result<(), String> {
    let inside = ip.parse().is_ok_and(|i| state::in_subnet(i, &app.cfg.lan_subnet));
    if inside { Ok(()) } else { Err("That address isn't on your network".into()) }
}

/// A device whose route may change needs a fixed address, which takes its hardware address.
async fn identify(app: &App, ip: &str) -> Result<Device, String> {
    on_network(app, ip)?;
    let seen = app.pihole.call("GET", &["network", "devices"], &[("max_devices", "500"), ("max_addresses", "5")], None).await?;
    let has = |d: &&Value| d["ips"].as_array().is_some_and(|ips| ips.iter().any(|a| a["ip"] == ip));
    let mac = seen["devices"].as_array().into_iter().flatten().find(has).and_then(|d| d["hwaddr"].as_str()).filter(|m| m.len() == 17);
    Ok(Device { mac: mac.unwrap_or("").into(), target: DEFAULT.into(), ..Device::default() })
}

/// Remember the device, which reserves its address.
pub async fn keep(app: &App, ip: &str) -> Result<(), String> {
    if app.state().devices.contains_key(ip) {
        return Ok(());
    }
    let device = identify(app, ip).await?;
    app.update(|s| {
        s.devices.entry(ip.into()).or_insert(device);
        Ok(())
    })
    .await
    .map(|_| ())
}

#[derive(Deserialize)]
pub struct Pause {
    /// 0 ends it.
    minutes: u64,
}

pub async fn pause(app: &App, ip: &str, p: Pause) -> Res {
    if p.minutes > 7 * 24 * 60 {
        return Err("Pause for a week at most".into());
    }
    let device = identify(app, ip).await?;
    done(
        app.update(|s| {
            let until = if p.minutes == 0 { 0 } else { now() + p.minutes * 60 };
            s.devices.entry(ip.into()).or_insert(device).paused_until = until;
            Ok(())
        })
        .await?,
    )
}

pub async fn set_schedules(app: &App, schedules: Vec<Schedule>) -> Res {
    let state = app.state();
    let mut found = vec![];
    for ip in schedules.iter().flat_map(|s| &s.devices).filter(|ip| !state.devices.contains_key(*ip)) {
        found.push((ip.clone(), identify(app, ip).await?));
    }
    done(
        app.update(|s| {
            for (ip, device) in found {
                s.devices.entry(ip).or_insert(device);
            }
            s.schedules = schedules;
            Ok(())
        })
        .await?,
    )
}

pub async fn set_device(app: &App, ip: &str, mut d: Device) -> Res {
    on_network(app, ip)?;
    let mac_ok =
        d.mac.is_empty() || (d.mac.len() == 17 && d.mac.split(':').all(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_hexdigit())));
    if !mac_ok || d.name.chars().count() > 60 {
        return Err("That name or hardware address isn't valid".into());
    }
    done(
        app.update(|s| {
            d.paused_until = s.devices.get(ip).map_or(0, |old| old.paused_until);
            if d.target == DEFAULT && d.name.is_empty() && d.mac.is_empty() && d.paused_until == 0 {
                s.devices.remove(ip);
            } else {
                s.devices.insert(ip.to_string(), d);
            }
            Ok(())
        })
        .await?,
    )
}
