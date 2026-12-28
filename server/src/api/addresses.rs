//! The home network: which card the devices are on, their range, and the addresses of the dashboard, Pi-hole and Clash in it.
use super::{Fail, Res, device_dns, done};
use crate::{
    Addresses, Config, Home,
    app::App,
    lines,
    state::{self, Line, in_subnet, write_atomic},
};
use gateway_runtime::{sleep, spawn};
use serde_json::json;
use std::{
    future::pending,
    net::{AddrParseError, Ipv4Addr},
    rc::Rc,
    time::Duration,
};

/// Docker's own network on the machine.
const DOCKER: &str = "172.17.0.0/16";
/// Clash and Pi-hole in a new range.
const PLACES: [u32; 2] = [1, 2];

/// A range that no router uses, for devices with a card of their own.
fn free_range(c: &Config, lines: &[Line]) -> &'static str {
    let free =
        |net: &&str| !overlap(net, &c.router_subnet) && !overlap(net, &c.lan_subnet) && !lines.iter().any(|l| overlap(net, &l.subnet()));
    ["192.168.50.0/24", "192.168.60.0/24", "10.50.0.0/24", "10.60.0.0/24"].into_iter().find(free).unwrap_or("10.70.0.0/24")
}

pub fn show(app: &App) -> Res {
    let c = &app.cfg;
    let (range, now) = (free_range(c, &app.state().lines), c.addresses());
    let [clash, pihole] = PLACES.map(|part| state::address_at(range, part).unwrap_or_default());
    let at_router = |part| state::address_at(&c.router_subnet, part).unwrap_or_default();
    // What the form starts with after switching between one card and two.
    let own = Addresses {
        clash,
        pihole,
        home: Some(Home { card: String::new(), line: at_router(206), inner: String::new(), mac: String::new() }),
        ..now.clone()
    };
    let shared = Addresses { web: c.outer_ip.clone(), web_card: c.card.clone(), pihole: at_router(202), clash: at_router(206), home: None };
    Ok(json!({
        "now": now, "subnet": c.lan_subnet, "router": c.lan_gateway, "router_subnet": c.router_subnet, "card": c.card,
        "machine": c.outer_ip,
        "suggested": {"shared": if c.home.is_none() { now.clone() } else { shared }, "own": if c.home.is_some() { now } else { own }}
    }))
}

fn overlap(a: &str, b: &str) -> bool {
    let start = |cidr: &str| cidr.split('/').next().and_then(|ip| ip.parse::<Ipv4Addr>().ok());
    start(a).is_some_and(|ip| in_subnet(ip, b)) || start(b).is_some_and(|ip| in_subnet(ip, a))
}

/// Whether all addresses can be used, next to the ones that are given out to devices. Fills in what only the machine knows.
pub async fn check(app: &App, new: &mut Addresses, dhcp: [&str; 2], lines: &[Line]) -> Result<(), Fail> {
    let c = &app.cfg;
    let subnet = new.subnet(&c.router_subnet);
    if let Some(home) = &mut new.home {
        if home.card == c.card || lines.iter().any(|l| l.card == home.card) {
            return Err(format!("{} is used for the internet", home.card).into());
        }
        home.inner = if new.web_card == home.card { new.web.clone() } else { inner(c, &subnet, [&new.clash, &new.pihole]) };
    }
    let range = (dhcp[0].parse::<Ipv4Addr>(), dhcp[1].parse::<Ipv4Addr>());
    let inside: Vec<&String> = [&new.clash, &new.pihole].into_iter().chain(new.home.as_ref().map(|h| &h.inner)).collect();
    for (i, ip) in inside.iter().enumerate() {
        let parsed = address(ip)?;
        if !in_subnet(parsed, &subnet) {
            return Err(format!("{ip} isn't in your network, {subnet}").into());
        }
        if inside[..i].contains(ip) || [&c.lan_gateway, &c.outer_ip].contains(ip) || (new.home.is_none() && **ip == new.web) {
            return Err(format!("{ip} is already used").into());
        }
        if new.home.is_some() && [0, 255].contains(&parsed.octets()[3]) {
            return Err(format!("{ip} can't be used").into());
        }
        if matches!(range, (Ok(a), Ok(b)) if (a..=b).contains(&parsed)) {
            return Err(format!("{ip} is in the DHCP range, so a device could get it too").into());
        }
    }
    if let Some(home) = new.home.clone() {
        let mac = check_card(app, &home, new, lines).await?;
        if let Some(home) = &mut new.home {
            home.mac = mac;
        }
    } else {
        free_at_router(app, &[&new.pihole, &new.clash]).await?;
    }
    check_dashboard(app, new, &subnet, range, lines).await
}

fn address(ip: &str) -> Result<Ipv4Addr, Fail> {
    ip.parse().map_err(|_| format!("\"{ip}\" isn't an address").into())
}

/// The machine needs an address among the devices to reach Clash and Pi-hole, even when the dashboard is elsewhere.
fn inner(c: &Config, subnet: &str, taken: [&String; 2]) -> String {
    let old = c.home.iter().map(|h| h.inner.clone()).filter(|ip| ip.parse().is_ok_and(|i| in_subnet(i, subnet)));
    old.chain((3..10).filter_map(|part| state::address_at(subnet, part))).find(|ip| !taken.contains(&ip)).unwrap_or_default()
}

/// That no other device has them.
async fn free_at_router(app: &App, ips: &[&str]) -> Result<(), Fail> {
    let c = &app.cfg;
    let old = c.addresses();
    let mut ours = vec![&c.outer_ip, &old.web];
    if app.engine.installed(app) {
        ours.extend([&old.pihole, &old.clash]);
        ours.extend(c.home.as_ref().map(|h| &h.line));
    }
    for ip in ips.iter().filter(|ip| !ours.iter().any(|o| o == *ip)) {
        if app.docker.on_host("ping -c 1 -W 1 $IP >/dev/null && echo taken; true", &[format!("IP={ip}")]).await?.contains("taken") {
            return Err(format!("{ip} is taken by another device").into());
        }
    }
    Ok(())
}

/// Where the dashboard goes. Among the devices it was checked with them.
async fn check_dashboard(
    app: &App,
    new: &Addresses,
    subnet: &str,
    dhcp: (Result<Ipv4Addr, AddrParseError>, Result<Ipv4Addr, AddrParseError>),
    lines: &[Line],
) -> Result<(), Fail> {
    let (c, card, web) = (&app.cfg, &new.web_card, &new.web);
    if new.home.as_ref().is_some_and(|h| h.card == *card) {
        return Ok(());
    }
    let ip = address(web)?;
    if *card == c.card {
        if *web == c.outer_ip {
            return Ok(());
        }
        if !in_subnet(ip, &c.router_subnet) {
            return Err(format!("On {card} the dashboard needs an address in {}", c.router_subnet).into());
        }
        if *web == c.lan_gateway || new.home.as_ref().is_some_and(|h| h.line == *web) {
            return Err(format!("{web} is already used").into());
        }
        if new.home.is_none() && matches!(dhcp, (Ok(a), Ok(b)) if (a..=b).contains(&ip)) {
            return Err(format!("{web} is in the DHCP range, so a device could get it too").into());
        }
        return free_at_router(app, &[web]).await;
    }
    if !lines::is_card(card) {
        return Err("Pick a network card for the dashboard".into());
    }
    if lines.iter().any(|l| l.card == *card) {
        return Err(format!("{card} is used for the internet, so the dashboard can't be there").into());
    }
    let range = own_range(web, lines.iter().map(|l| l.subnet()).chain([c.router_subnet.clone(), subnet.into(), DOCKER.into()]))?;
    if [0, 255].contains(&ip.octets()[3]) {
        return Err(format!("{web} can't be used in {range}").into());
    }
    let ask: &[&str] = if (web, card) == (&c.web_ip, &c.web_card) { &[] } else { &[web] };
    lines::look_at_card(&app.docker, card, false, ask).await.map(|_| ()).map_err(Into::into)
}

/// The 256 addresses around this one, if they are private and nobody else's.
fn own_range(ip: &str, others: impl IntoIterator<Item = String>) -> Result<String, Fail> {
    let parsed = address(ip)?;
    let [a, b, d, _] = parsed.octets();
    let range = format!("{a}.{b}.{d}.0/24");
    if !parsed.is_private() {
        return Err(format!("{range} belongs to others on the internet. Use one that starts with 192.168 or 10").into());
    }
    match others.into_iter().find(|other| overlap(&range, other)) {
        Some(other) => {
            Err(format!("{range} is already used by {}. Pick another range", if other == DOCKER { "Docker" } else { "a network" }).into())
        }
        None => Ok(range),
    }
}

async fn check_card(app: &App, home: &Home, new: &Addresses, lines: &[Line]) -> Result<String, Fail> {
    let (c, old, card) = (&app.cfg, app.cfg.addresses(), &home.card);
    if !lines::is_card(card) {
        return Err("Pick the network card your devices are on".into());
    }
    own_range(&new.clash, lines.iter().map(|l| l.subnet()).chain([c.router_subnet.clone(), DOCKER.into()]))?;
    let line = &home.line;
    if !line.parse().is_ok_and(|ip| in_subnet(ip, &c.router_subnet)) {
        return Err(format!("Clash's address at the router has to be in {}", c.router_subnet).into());
    }
    if [&c.lan_gateway, &c.outer_ip, &new.web].contains(&line) {
        return Err(format!("{line} is already used").into());
    }
    free_at_router(app, &[line]).await?;
    let same = old.home.as_ref().is_some_and(|h| h.card == *card);
    let mut mine: Vec<&String> = if *card == c.web_card { vec![&old.web] } else { vec![] };
    if let Some(home) = old.home.as_ref().filter(|_| same) {
        mine.extend([&home.inner, &old.pihole, &old.clash]);
    }
    let ask: Vec<&str> = [&home.inner, &new.pihole, &new.clash].into_iter().filter(|ip| !mine.contains(ip)).map(String::as_str).collect();
    lines::look_at_card(&app.docker, card, !same, &ask).await.map_err(Into::into)
}

/// Everything else reads the addresses once, so start over. Docker brings the dashboard back at once.
pub fn keep(app: &Rc<App>, new: &Addresses) -> Result<(), String> {
    let mut text = format!("WEB_CARD={}\nWEB_IP={}\nPIHOLE_IP={}\nCLASH_IP={}\n", new.web_card, new.web, new.pihole, new.clash);
    if let Some(h) = &new.home {
        text += &format!("HOME_CARD={}\nHOME_IP={}\nHOME_MAC={}\nLINE_IP={}\n", h.card, h.inner, h.mac, h.line);
    }
    write_atomic(&app.cfg.data_dir.join("addresses"), text.as_bytes()).map_err(|e| e.to_string())?;
    let app = app.clone();
    spawn(async move {
        // Nothing may be changed with the old addresses any more.
        let _g = app.change.lock().await;
        sleep(Duration::from_millis(500)).await;
        app.restart.notify();
        pending::<()>().await;
    });
    Ok(())
}

pub async fn change(app: &Rc<App>, mut new: Addresses) -> Res {
    let _g = app.change.lock().await;
    let (c, old) = (&app.cfg, app.cfg.addresses());
    if let (Some(new), Some(old)) = (&mut new.home, &old.home)
        && new.card == old.card
    {
        (new.mac, new.inner) = (old.mac.clone(), old.inner.clone());
    }
    if new == old {
        return done(None);
    }
    if ["clash", "pihole"].iter().any(|n| app.engine.busy(n)) {
        return Err(Fail(409, "An update is running. Try again in a minute".into()));
    }
    let (from, to) = (&c.lan_subnet, &new.subnet(&c.router_subnet));
    let state = app.state();
    let moved = if from == to { (*state).clone() } else { state.moved(from, to)? };
    check(app, &mut new, [&moved.pihole.dhcp_start, &moved.pihole.dhcp_end], &moved.lines).await?;
    let ours: Vec<&String> = [&new.web, &new.pihole, &new.clash].into_iter().chain(new.home.as_ref().map(|h| &h.inner)).collect();
    if let Some((ip, d)) = moved.devices.iter().find(|(ip, _)| ours.contains(ip)) {
        return Err(format!("{ip} is kept for {}", if d.name.is_empty() { "a device" } else { &d.name }).into());
    }
    moved.validate(&c.at(&new))?;
    if from != to {
        device_dns::move_devices(app, from, to).await?;
        state::save(&c.data_dir, &moved)?;
    }
    if (&new.web, &new.web_card) != (&old.web, &old.web_card) && old.web != c.outer_ip {
        // Whatever size it was given there.
        let env = [format!("IP={}", old.web), format!("CARD={}", old.web_card)];
        app.docker.on_host("for size in 32 24; do ip addr del $IP/$size dev $CARD 2>/dev/null; done; true", &env).await?;
    }
    keep(app, &new)?;
    done(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        let mut c = Config::for_tests();
        assert_eq!(free_range(&c, &[]), "192.168.50.0/24");
        (c.router_subnet, c.lan_subnet) = ("192.168.0.0/16".into(), "192.168.0.0/16".into());
        assert_eq!(free_range(&c, &[]), "10.50.0.0/24");
        let others = || ["192.168.8.0/24".to_string(), DOCKER.into()];
        assert_eq!(own_range("10.1.2.3", others()).ok().unwrap(), "10.1.2.0/24");
        assert!(["192.168.8.9", "172.17.0.9", "8.8.8.8", "x"].iter().all(|ip| own_range(ip, others()).is_err()));
        let taken = ["10.0.0.1".to_string(), "10.0.0.3".to_string()];
        assert_eq!(inner(&c, "10.0.0.0/24", [&taken[0], &taken[1]]), "10.0.0.4");
    }
}
