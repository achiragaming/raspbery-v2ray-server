//! The addresses of the dashboard, Pi-hole and Clash. The installer chose them, and they can be changed here.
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

pub async fn change(app: &Rc<App>, new: Addresses) -> Res {
    let _g = app.change.lock().await;
    let (c, old) = (&app.cfg, app.cfg.addresses());
    if new == old {
        return done(None);
    }
    if ["clash", "pihole"].iter().any(|n| app.engine.busy(n)) {
        return Err(Fail(409, "An update is running. Try again in a minute".into()));
    }
    let all = [&new.web, &new.pihole, &new.clash];
    let settings = &app.state().pihole;
    let range = (settings.dhcp_start.parse::<Ipv4Addr>(), settings.dhcp_end.parse::<Ipv4Addr>());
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
        if ![&old.web, &old.pihole, &old.clash, &c.machine_ip].contains(&ip)
            && app.docker.on_host("ping -c 1 -W 1 $IP >/dev/null && echo taken; true", &[format!("IP={ip}")]).await?.contains("taken")
        {
            return Err(format!("{ip} is taken by another device").into());
        }
    }
    if new.web != old.web && old.web != c.machine_ip {
        app.docker.on_host("ip addr del $IP/32 dev $CARD; true", &[format!("IP={}", old.web), format!("CARD={}", c.card)]).await?;
    }
    let text = format!("WEB_IP={}\nPIHOLE_IP={}\nCLASH_IP={}\n", new.web, new.pihole, new.clash);
    write_atomic(&c.data_dir.join("addresses"), text.as_bytes()).map_err(|e| e.to_string())?;
    // Everything else reads the addresses once, so start over. Docker brings the dashboard back at once.
    let app = app.clone();
    spawn(async move {
        sleep(Duration::from_millis(500)).await;
        app.restart.notify();
    });
    done(None)
}
