//! The addresses of the dashboard, Pi-hole and Clash. Setup chose them, and they can be changed here.
use super::{done, Fail, Res};
use crate::{
    app::App,
    state::{in_subnet, write_atomic},
    Addresses,
};
use gateway_runtime::{sleep, spawn};
use serde_json::json;
use std::{net::Ipv4Addr, rc::Rc, time::Duration};

pub fn show(app: &App) -> Res {
    let c = &app.cfg;
    Ok(json!({"now": c.addresses(), "machine": c.machine_ip, "subnet": c.lan_subnet, "router": c.lan_gateway, "card": c.card}))
}

/// Whether all three can be used, next to the addresses that are given out to devices.
pub async fn check(app: &App, new: &Addresses, dhcp: [&str; 2]) -> Result<(), Fail> {
    let (c, old) = (&app.cfg, app.cfg.addresses());
    let there = app.engine.installed(app);
    let all = [&new.web, &new.pihole, &new.clash];
    let range = (dhcp[0].parse::<Ipv4Addr>(), dhcp[1].parse::<Ipv4Addr>());
    for (i, ip) in all.into_iter().enumerate() {
        let Ok(parsed) = ip.parse::<Ipv4Addr>() else { return Err(format!("\"{ip}\" isn't an address").into()) };
        if !in_subnet(parsed, &c.lan_subnet) {
            return Err(format!("{ip} isn't in your network, {}", c.lan_subnet).into());
        }
        if *ip == c.lan_gateway || (i > 0 && *ip == c.machine_ip) || all[..i].contains(&ip) {
            return Err(format!("{ip} is already used").into());
        }
        if *ip != c.machine_ip && matches!(range, (Ok(a), Ok(b)) if (a..=b).contains(&parsed)) {
            return Err(format!("{ip} is in the DHCP range, so a device could get it too").into());
        }
        let ours = *ip == old.web || *ip == c.machine_ip || (there && [&old.pihole, &old.clash].contains(&ip));
        if !ours
            && app.docker.on_host("ping -c 1 -W 1 $IP >/dev/null && echo taken; true", &[format!("IP={ip}")]).await?.contains("taken")
        {
            return Err(format!("{ip} is taken by another device").into());
        }
    }
    Ok(())
}

/// Everything else reads the addresses once, so start over. Docker brings the dashboard back at once.
pub fn keep(app: &Rc<App>, new: &Addresses) -> Result<(), String> {
    let text = format!("WEB_IP={}\nPIHOLE_IP={}\nCLASH_IP={}\n", new.web, new.pihole, new.clash);
    write_atomic(&app.cfg.data_dir.join("addresses"), text.as_bytes()).map_err(|e| e.to_string())?;
    let app = app.clone();
    spawn(async move {
        sleep(Duration::from_millis(500)).await;
        app.restart.notify();
    });
    Ok(())
}

pub async fn change(app: &Rc<App>, new: Addresses) -> Res {
    let _g = app.change.lock().await;
    let (c, old) = (&app.cfg, app.cfg.addresses());
    if new == old {
        return done(None);
    }
    if ["clash", "pihole"].iter().any(|n| app.engine.busy(n)) {
        return Err(Fail(409, "An update is running. Try again in a minute".into()));
    }
    let settings = app.state().pihole.clone();
    check(app, &new, [&settings.dhcp_start, &settings.dhcp_end]).await?;
    if new.web != old.web && old.web != c.machine_ip {
        app.docker.on_host("ip addr del $IP/32 dev $CARD; true", &[format!("IP={}", old.web), format!("CARD={}", c.card)]).await?;
    }
    keep(app, &new)?;
    done(None)
}
