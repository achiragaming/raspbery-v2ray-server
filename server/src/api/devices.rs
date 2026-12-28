use super::{Res, done};
use crate::{
    app::App,
    clash::now,
    state::{self, Access, Clock, DEFAULT, Device, Protect, Schedule},
};
use gateway_runtime::join;
use serde::Deserialize;
use serde_json::{Value, json};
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
        e["sites_only"] = json!(d.sites_only);
        if d.paused_until > clock.time {
            e["paused_until"] = json!(d.paused_until);
        }
        if d.dns_paused_until > clock.time {
            e["dns_paused_until"] = json!(d.dns_paused_until);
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
    for (ip, e) in &mut all {
        let approved = st.devices.get(ip).is_some_and(|d| d.access == Access::Approved);
        e["access"] = json!(if is_own(app, ip) {
            "always"
        } else if approved {
            "approved"
        } else if st.waits(ip) {
            "waiting"
        } else {
            "undecided"
        });
        if let Some(about) = app.monitor.about.get(ip) {
            e["about"] = json!(about);
        }
    }
    let mut list: Vec<Value> = all.into_values().collect();
    list.sort_by_key(|d| d["ip"].as_str().and_then(|i| i.parse::<std::net::Ipv4Addr>().ok()));
    Ok(
        json!({"devices": list, "targets": st.targets(), "schedules": st.schedules, "ask_first": st.ask_first, "protect": st.protect, "error": seen.err()}),
    )
}

/// The computer this runs on never has to wait.
fn is_own(app: &App, ip: &str) -> bool {
    [&app.cfg.machine_ip, &app.cfg.web_ip].iter().any(|own| *own == ip)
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
    pub minutes: u64,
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

#[derive(Deserialize)]
pub struct SitesOnly {
    on: bool,
}

pub async fn sites_only(app: &App, ip: &str, to: SitesOnly) -> Res {
    let device = identify(app, ip).await?;
    done(
        app.update(|s| {
            s.devices.entry(ip.into()).or_insert(device).sites_only = to.on;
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
            let old = s.devices.get(ip).cloned().unwrap_or_default();
            (d.paused_until, d.sites_only, d.access) = (old.paused_until, old.sites_only, old.access);
            (d.dns_paused_until, d.dns_groups) = (old.dns_paused_until, old.dns_groups);
            let empty = Device { target: DEFAULT.into(), ..Device::default() };
            if d == empty {
                s.devices.remove(ip);
            } else {
                s.devices.insert(ip.to_string(), d);
            }
            Ok(())
        })
        .await?,
    )
}

pub async fn protect(app: &App, to: Protect) -> Res {
    let state = app.state();
    let turned_on = to.approved_only && !state.protect.approved_only;
    if turned_on && !state.devices.values().any(|d| d.access == Access::Approved) {
        return Err("Approve your own devices first, or nobody gets online".into());
    }
    if to.vpn_only && state.nodes.is_empty() {
        return Err("Add a VPN server first, or nothing gets online".into());
    }
    done(
        app.update(|s| {
            s.protect = to;
            Ok(())
        })
        .await?,
    )
}

#[derive(Deserialize)]
pub struct Approval {
    devices: Vec<String>,
    approved: bool,
}

pub async fn approve(app: &App, to: Approval) -> Res {
    let state = app.state();
    let mut found = vec![];
    for ip in to.devices {
        let known = state.devices.get(&ip).cloned();
        let device = match known {
            Some(device) => device,
            None => identify(app, &ip).await?,
        };
        found.push((ip, device));
    }
    done(
        app.update(|s| {
            for (ip, device) in found {
                s.devices.entry(ip).or_insert(device).access = if to.approved { Access::Approved } else { Access::Undecided };
            }
            Ok(())
        })
        .await?,
    )
}

#[derive(Deserialize)]
pub struct AskFirst {
    on: bool,
}

pub async fn ask_first(app: &App, ask: AskFirst) -> Res {
    done(
        app.update(|s| {
            s.ask_first = ask.on;
            Ok(())
        })
        .await?,
    )
}

/// Keep a new device offline until someone allows it.
pub async fn hold(app: &App, ip: &str, mac: &str) -> bool {
    if on_network(app, ip).is_err() || app.state().devices.contains_key(ip) || is_own(app, ip) {
        return false;
    }
    let device = Device { mac: mac.into(), target: DEFAULT.into(), access: Access::Waiting, ..Device::default() };
    let held = app.update(|s| {
        s.devices.entry(ip.into()).or_insert(device);
        Ok(())
    });
    held.await.inspect_err(|e| eprintln!("[dashboard] holding {ip}: {e}")).is_ok()
}
