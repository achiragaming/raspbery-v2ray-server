//! Turns YAML base profiles + dashboard state + Pi-hole's local names into a Clash config.
use crate::Config;
use crate::lines::Ready;
use crate::state::{ALL_LINES, DEFAULT, Group, MAIN_LINE, Rule, SPEED_TEST, STRATEGIES, Sharing, State, VPN, node_name};
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    net::Ipv4Addr,
    path::Path,
};

/// What arrives here skips the rules and goes where the speed test group points.
pub const SPEED_PORT: u16 = 7899;

fn merge(base: &mut Value, over: Value) {
    match (base, over) {
        (Value::Object(b), Value::Object(o)) => {
            for (k, v) in o {
                match b.get_mut(&k) {
                    Some(slot) => merge(slot, v),
                    None => {
                        b.insert(k, v);
                    }
                }
            }
        }
        (Value::Array(b), Value::Array(o)) => {
            for item in o {
                let same = item.get("name").and_then(|n| b.iter().position(|i| i.get("name") == Some(n)));
                match same {
                    Some(i) => b[i] = item,
                    None => b.push(item),
                }
            }
        }
        (b, o) => *b = o,
    }
}

pub fn load_profiles(dir: &Path) -> Result<Value, String> {
    // A new installation has no folder.
    let mut files: Vec<_> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "yml" || e == "yaml"))
        .collect();
    files.sort();
    if files.is_empty() {
        return serde_yaml_ng::from_str(include_str!("base.yml")).map_err(|e| e.to_string());
    }
    let mut out = json!({});
    for f in files {
        let text = fs::read_to_string(&f).map_err(|e| e.to_string())?;
        let v: Value = serde_yaml_ng::from_str(&text).map_err(|e| format!("{}: {e}", f.display()))?;
        if !v.is_null() {
            merge(&mut out, v);
        }
    }
    Ok(out)
}

/// A chain becomes a copy of its last node that dials through a copy of the one before, down to the first hop.
fn proxies_and_groups(s: &State, lines: &Ready) -> (Vec<Value>, Vec<Value>) {
    let (mut proxies, mut groups) = if lines.is_empty() { (s.nodes.clone(), vec![]) } else { over_lines(s, lines) };
    for g in &s.groups {
        if g.kind != "chain" {
            groups.push(group(g, s));
            continue;
        }
        let mut through = g.members[0].to_string();
        for (i, hop) in g.members.iter().enumerate().skip(1) {
            let Some(node) = s.nodes.iter().find(|n| node_name(n) == hop) else { continue };
            let name = if i + 1 == g.members.len() { g.name.clone() } else { format!("{}/{i}", g.name) };
            let mut copy = node.clone();
            copy["name"] = json!(name);
            copy["dialer-proxy"] = json!(through);
            proxies.push(copy);
            through = name;
        }
    }
    (proxies, groups)
}

/// With several lines a node becomes a group of copies, one for each line. Nothing that uses the node has to know.
fn over_lines(s: &State, lines: &Ready) -> (Vec<Value>, Vec<Value>) {
    let (mut proxies, mut groups) = (vec![], vec![]);
    let direct = json!({"name": "DIRECT", "type": "direct", "udp": true});
    let mode = s.line_use.mode;
    let shared = matches!(mode, Sharing::Balance | Sharing::Sticky);
    let mut all = vec![(MAIN_LINE, None)];
    all.extend(lines.iter().map(|(line, card)| (line.as_str(), Some(card))));
    all.sort_by_key(|(line, _)| *line != s.line_use.first);
    for way in s.nodes.iter().chain([&direct]) {
        let name = node_name(way);
        let mut members = vec![];
        for (line, card) in &all {
            let mut copy = way.clone();
            copy["name"] = json!(format!("{name}/{line}"));
            if let Some(card) = card {
                copy["interface-name"] = json!(card);
            }
            // A line that is listed twice gets twice as many connections.
            let times = if shared { s.line_use.share(line) } else { 1 };
            members.extend(vec![node_name(&copy).to_string(); times]);
            proxies.push(copy);
        }
        // Sites see the same address over every line behind a node, but not when going direct.
        let strategy = match mode {
            Sharing::Sticky => "sticky-sessions",
            _ if name == "DIRECT" => "consistent-hashing",
            _ => "round-robin",
        };
        let kind = match mode {
            Sharing::Fastest => "url-test",
            Sharing::Backup => "fallback",
            _ => "load-balance",
        };
        let name = if name == "DIRECT" { direct_over_lines() } else { name.into() };
        groups.push(group(&Group { name, kind: kind.into(), members, strategy: strategy.into(), tolerance: 50, ..Group::default() }, s));
    }
    (proxies, groups)
}

fn direct_over_lines() -> String {
    format!("DIRECT/{ALL_LINES}")
}

fn group(g: &Group, s: &State) -> Value {
    let members: Vec<&str> = g.members.iter().map(String::as_str).collect();
    let mut out = json!({"name": g.name, "type": g.kind, "proxies": members});
    if g.kind != "select" {
        out["url"] = json!(if g.url.is_empty() { &s.clash.health_url } else { &g.url });
        out["interval"] = json!(s.clash.health_interval);
        out["timeout"] = json!(s.clash.health_timeout);
        out["lazy"] = json!(false);
    }
    if g.kind == "url-test" {
        out["tolerance"] = json!(g.tolerance);
    }
    if g.kind == "load-balance" {
        out["strategy"] = json!(if g.strategy.is_empty() { STRATEGIES[0] } else { &g.strategy });
    }
    out
}

fn rule_providers(s: &State) -> Value {
    let sets = s.rule_sets.iter().map(|r| {
        let provider = json!({
            "type": "http", "url": r.url, "behavior": r.behavior, "format": r.format,
            "interval": r.hours * 3600, "proxy": VPN
        });
        (r.name.clone(), provider)
    });
    Value::Object(sets.collect())
}

fn rule(r: &Rule) -> String {
    let to = &r.target;
    // Looking a name up only to compare its address would slow every site down.
    let tail = if ["IP-CIDR", "GEOIP"].contains(&r.kind.as_str()) { ",no-resolve" } else { "" };
    if r.from.is_empty() {
        return format!("{},{},{to}{tail}", r.kind, r.value);
    }
    let from = if r.from.contains('/') { r.from.clone() } else { format!("{}/32", r.from) };
    format!("AND,((SRC-IP-CIDR,{from}),({},{}{tail})),{to}", r.kind, r.value)
}

/// What every config sits on. A config can't change any of it, so none can cut the network off from Pi-hole or Clash.
fn system(s: &State, hosts: &BTreeMap<String, String>, cfg: &Config) -> Value {
    let mut exclude = vec![cfg.lan_subnet.clone(), format!("{}/32", cfg.pihole_ip), format!("{}/32", cfg.clash_ip), "127.0.0.1/32".into()];
    exclude.extend(s.lines.iter().map(|l| l.subnet()));
    exclude.extend(servers(s).into_iter().filter(|s| is_ip(s)).map(|s| format!("{s}/32")));
    json!({
        "mixed-port": 7890, "socks-port": 7891, "redir-port": 7892, "tproxy-port": 7893,
        "allow-lan": true, "bind-address": "*", "mode": "rule", "ipv6": false,
        // At `info` it writes down every connection.
        "log-level": if s.protect.forget { "warning" } else { "info" },
        // One round trip, like a ping, without the time it takes to connect first.
        "unified-delay": true,
        "geo-auto-update": true, "geo-update-interval": 168,
        "external-controller": format!("{}:{}", cfg.clash_ip, cfg.clash_port),
        "listeners": [{"name": "speed-test", "type": "http", "listen": cfg.clash_ip, "port": SPEED_PORT, "proxy": SPEED_TEST}],
        "hosts": hosts,
        "dns": {
            "enable": true, "respect-rules": true, "use-hosts": true, "enhanced-mode": "redir-host",
            "listen": format!("{}:53", cfg.clash_ip),
            "nameserver": s.clash.dns,
            // Node hostnames must resolve outside the VPN, or it could never start.
            "proxy-server-nameserver": [cfg.lan_dns],
            "default-nameserver": [cfg.lan_dns]
        },
        // Connections go to an address. This reads the name of the site from their first message.
        "sniffer": {
            "enable": true,
            "sniff": {
                "HTTP": {"ports": [80, "8080-8880"], "override-destination": true},
                "TLS": {"ports": [443, 8443], "override-destination": true},
                "QUIC": {"ports": [443, 8443], "override-destination": true}
            }
        },
        "tun": {
            "enable": true, "stack": "system", "auto-route": true, "strict-route": false,
            "auto-detect-interface": true, "route-exclude-address": exclude
        }
    })
}

fn is_ip(s: &str) -> bool {
    s.parse::<Ipv4Addr>().is_ok()
}

fn servers(s: &State) -> BTreeSet<&str> {
    s.nodes.iter().filter_map(|n| n["server"].as_str()).collect()
}

/// `https://1.1.1.1/dns-query` becomes `1.1.1.1`.
fn dns_host(server: &str) -> &str {
    let rest = server.split_once("://").map_or(server, |(_, rest)| rest);
    rest.split(['/', ':', '#']).next().unwrap_or("")
}

/// The rules before all others, each with what it is for.
pub fn system_rules(s: &State, hosts: &BTreeMap<String, String>, cfg: &Config) -> Vec<(&'static str, String)> {
    let to = |host: &str, target: &str| {
        if is_ip(host) { format!("IP-CIDR,{host}/32,{target},no-resolve") } else { format!("DOMAIN,{host},{target}") }
    };
    let mut rules = vec![("Local network", format!("IP-CIDR,{},DIRECT,no-resolve", cfg.lan_subnet))];
    if cfg.home.is_some() {
        rules.push(("Router", format!("IP-CIDR,{},DIRECT,no-resolve", cfg.router_subnet)));
    }
    rules.extend(hosts.keys().map(|h| ("Local name", format!("DOMAIN,{h},DIRECT"))));
    rules.extend(servers(s).into_iter().map(|host| ("VPN server", to(host, "DIRECT"))));
    rules.extend(s.clash.dns.iter().map(|d| ("DNS server", to(dns_host(d), &s.dns_target))));
    rules
}

/// Encrypted DNS that phones and browsers use on their own, past Pi-hole.
const DNS_ELSEWHERE: [&str; 18] = [
    "dns.google",
    "cloudflare-dns.com",
    "one.one.one.one",
    "dns.quad9.net",
    "doh.opendns.com",
    "dns.nextdns.io",
    "dns.adguard.com",
    "dns.adguard-dns.com",
    "doh.cleanbrowsing.org",
    "dns.controld.com",
    "freedns.controld.com",
    "dns.mullvad.net",
    "doh.mullvad.net",
    "dns0.eu",
    "doh.dns.sb",
    "dns.alidns.com",
    "doh.pub",
    "use-application-dns.net",
];
/// WireGuard, OpenVPN, IPsec, L2TP, PPTP and Tor.
const VPN_PORTS: [&str; 8] = ["51820", "1194", "500", "4500", "1701", "1723", "9001", "9030"];
const VPN_SITES: [&str; 3] = ["GEOSITE,category-vpnservices", "GEOSITE,tor", "DOMAIN-SUFFIX,torproject.org"];
const TORRENT_PORTS: &str = "6881-6889";
/// Telnet and Windows file sharing.
const HOME_PORTS: [&str; 3] = ["23", "135-139", "445"];

fn protection(s: &State, cfg: &Config) -> Vec<String> {
    let mut rules = vec![];
    let home = format!("(SRC-IP-CIDR,{})", cfg.lan_subnet);
    if s.protect.approved_only {
        let own = [&cfg.pihole_ip, &cfg.clash_ip, &cfg.machine_ip, &cfg.web_ip].into_iter().filter(|ip| is_ip(ip));
        let approved = s.devices.keys().filter(|ip| !s.waits(ip));
        let ips: BTreeSet<_> = own.chain(approved).map(|ip| format!("(SRC-IP-CIDR,{ip}/32)")).collect();
        let known = ips.into_iter().collect::<Vec<_>>().join(",");
        rules.push(format!("AND,({home},(NOT,((OR,({known}))))),REJECT"));
    } else {
        rules.extend(s.devices.keys().filter(|ip| s.waits(ip)).map(|ip| format!("SRC-IP-CIDR,{ip}/32,REJECT")));
    }
    if s.protect.dns {
        rules.push(format!("AND,({home},(DST-PORT,853)),REJECT"));
        rules.push(format!("AND,({home},(GEOSITE,category-doh)),REJECT"));
        rules.extend(DNS_ELSEWHERE.iter().map(|host| format!("AND,({home},(DOMAIN-SUFFIX,{host})),REJECT")));
        rules.extend(
            s.clash
                .dns
                .iter()
                .map(|d| dns_host(d))
                .filter(|h| is_ip(h))
                .map(|ip| format!("AND,({home},(IP-CIDR,{ip}/32,no-resolve)),REJECT")),
        );
    }
    if s.protect.vpns {
        rules.extend(VPN_SITES.iter().map(|sites| format!("AND,({home},({sites})),REJECT")));
        rules.extend(VPN_PORTS.iter().map(|port| format!("AND,({home},(DST-PORT,{port})),REJECT")));
    }
    if s.protect.torrents {
        rules.push(format!("AND,({home},(GEOSITE,category-public-tracker)),REJECT"));
        rules.push(format!("AND,({home},(DST-PORT,{TORRENT_PORTS})),REJECT"));
    }
    if s.protect.ports {
        rules.extend(HOME_PORTS.iter().map(|port| format!("DST-PORT,{port},REJECT")));
    }
    rules
}

/// The same settings with every way around the VPN closed.
pub fn without_direct(s: &State) -> State {
    let mut s = s.clone();
    let closed = |target: &mut String| {
        if target == "DIRECT" {
            *target = VPN.into();
        }
    };
    for g in s.groups.iter_mut().filter(|g| g.kind != "chain") {
        g.members.retain(|m| m != "DIRECT");
        if g.members.is_empty() {
            g.members.push("REJECT".into());
        }
    }
    s.rules.iter_mut().for_each(|r| closed(&mut r.target));
    s.devices.values_mut().for_each(|d| closed(&mut d.target));
    closed(&mut s.default_target);
    closed(&mut s.dns_target);
    s
}

pub fn build(profile: &Value, s: &State, hosts: &BTreeMap<String, String>, cfg: &Config, lines: &Ready) -> Value {
    let mut c: Map<String, Value> = profile.as_object().cloned().unwrap_or_default();

    let tight;
    let s = if s.protect.vpn_only {
        tight = without_direct(s);
        &tight
    } else {
        s
    };
    let spread;
    let s = if lines.is_empty() {
        s
    } else {
        spread = {
            let mut s = s.clone();
            s.rename("DIRECT", &direct_over_lines());
            s
        };
        &spread
    };
    let (proxies, mut groups) = proxies_and_groups(s, lines);
    let ways: Vec<String> = s.targets().into_iter().filter(|t| t != "REJECT" && (t != "DIRECT" || !s.protect.vpn_only)).collect();
    groups.push(json!({"name": SPEED_TEST, "type": "select", "hidden": true, "proxies": ways}));
    c.insert("proxies".into(), json!(proxies));
    c.insert("proxy-groups".into(), json!(groups));
    c.insert("rule-providers".into(), rule_providers(s));

    // First match wins: the home network, blocked devices, protection, the system, your rules, the other devices, everything else.
    let mut rules: Vec<String> = system_rules(s, hosts, cfg).into_iter().map(|(_, rule)| rule).collect();
    let devices = |blocked: bool| {
        let chosen = s.devices.iter().filter(move |(_, d)| d.target != DEFAULT && (d.target == "REJECT") == blocked);
        chosen.map(|(ip, d)| format!("SRC-IP-CIDR,{ip}/32,{}", d.target))
    };
    // After the first rule, so the home network itself always works.
    rules.splice(1..1, devices(true).chain(protection(s, cfg)));
    let mut own_rules = vec![];
    for (ip, _) in s.devices.iter().filter(|(_, d)| d.sites_only) {
        own_rules.extend(s.rules.iter().filter(|r| r.enabled && r.from == *ip).map(rule));
        own_rules.push(format!("SRC-IP-CIDR,{ip}/32,REJECT"));
    }
    rules.extend(own_rules);
    rules.extend(s.rules.iter().filter(|r| r.enabled && !s.devices.get(&r.from).is_some_and(|d| d.sites_only)).map(rule));
    rules.extend(devices(false));
    rules.push(format!("MATCH,{}", s.default_target));
    if s.protect.vpn_only {
        // Clash skips a way out that can't carry UDP, and sends what no rule took direct.
        rules.push("MATCH,REJECT".into());
    }
    c.insert("rules".into(), json!(rules));
    c.extend(system(s, hosts, cfg).as_object().cloned().unwrap_or_default());
    Value::Object(c)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Access, Clock, Device, Line, LineUse, RuleSet, Saved, Schedule};

    fn cfg() -> Config {
        Config::for_tests()
    }
    fn profile() -> Value {
        serde_yaml_ng::from_str(
            "mixed-port: 7890\nproxies:\n  - {name: B, type: vless, server: b.example.com, port: 443}\n  - {name: A, type: vless, server: 9.9.9.9, port: 443}\nproxy-groups:\n  - {name: \"\u{1f680} Proxy\", type: select, proxies: }\nrules:\n  - DST-PORT,123,DIRECT\n  - DOMAIN-SUFFIX,docker.io,B\n  - MATCH,\u{1f680} Proxy\n",
        )
        .unwrap()
    }

    #[test]
    fn import_then_build_keeps_nodes_rules_and_order() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        assert_eq!(s.vpn_members(), ["A", "B"]);
        assert_eq!(s.rules.len(), 2);
        s.devices.insert("192.168.8.150".into(), Device { name: "pc".into(), target: "B".into(), ..Device::default() });
        s.validate(&c).unwrap();
        let hosts = BTreeMap::from([("nas.lan".to_string(), "192.168.8.4".to_string())]);
        let out = build(&p, &s, &hosts, &c, &vec![]);
        assert_eq!(out["proxy-groups"][0]["proxies"], json!(["A", "B"]));
        assert_eq!(out["hosts"]["nas.lan"], "192.168.8.4");
        assert_eq!(out["mixed-port"], 7890);
        assert_eq!(
            out["rules"],
            json!([
                "IP-CIDR,192.168.8.0/24,DIRECT,no-resolve",
                "DOMAIN,nas.lan,DIRECT",
                "IP-CIDR,9.9.9.9/32,DIRECT,no-resolve",
                "DOMAIN,b.example.com,DIRECT",
                "IP-CIDR,1.1.1.1/32,VPN,no-resolve",
                "IP-CIDR,8.8.8.8/32,VPN,no-resolve",
                "DST-PORT,123,DIRECT",
                "DOMAIN-SUFFIX,docker.io,B",
                "SRC-IP-CIDR,192.168.8.150/32,B",
                "MATCH,VPN"
            ])
        );
    }

    #[test]
    fn a_backup_moves_into_the_range_the_devices_have_now() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.devices.insert("192.168.8.150".into(), Device { name: "pc".into(), ..Device::default() });
        assert_eq!(s.clone().at_home_in("192.168.8.0/24").unwrap(), s);
        let there = s.clone().at_home_in("192.168.50.0/24").unwrap();
        assert_eq!(there.devices["192.168.50.150"].name, "pc");
        assert_eq!((there.devices.len(), &*there.pihole.dhcp_start), (1, "192.168.50.150"));
        assert_eq!(there.at_home_in("192.168.8.0/24").unwrap(), s);
        assert!(s.at_home_in("192.168.50.0/28").is_err());
    }

    #[test]
    fn protection_comes_first_but_never_cuts_off_the_home_network() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.devices.insert("192.168.8.150".into(), Device { access: Access::Approved, ..Device::default() });
        s.devices.insert("192.168.8.151".into(), Device { name: "pc".into(), ..Device::default() });
        s.protect = crate::state::Protect { approved_only: true, dns: true, ports: true, ..Default::default() };
        let out = build(&p, &s, &BTreeMap::new(), &c, &vec![]);
        let rules: Vec<&str> = out["rules"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert_eq!(rules[0], "IP-CIDR,192.168.8.0/24,DIRECT,no-resolve");
        assert_eq!(
            rules[1],
            "AND,((SRC-IP-CIDR,192.168.8.0/24),(NOT,((OR,((SRC-IP-CIDR,192.168.8.150/32),(SRC-IP-CIDR,192.168.8.202/32),(SRC-IP-CIDR,192.168.8.206/32),(SRC-IP-CIDR,192.168.8.3/32)))))),REJECT"
        );
        assert_eq!(rules[2], "AND,((SRC-IP-CIDR,192.168.8.0/24),(DST-PORT,853)),REJECT");
        assert!(rules.contains(&"DST-PORT,445,REJECT") && rules.last() == Some(&"MATCH,VPN"));
        assert!(rules.iter().all(|r| r.matches('(').count() == r.matches(')').count()));
    }

    #[test]
    fn devices_with_a_name_stay_online_after_the_update() {
        let now = State::import(&profile(), &cfg());
        let mut old = serde_json::to_value(&now).unwrap();
        old["protect"] = json!({"named_only": true});
        old["ask_first"] = json!(true);
        old["devices"] = json!({
            "192.168.8.150": {"name": "pc", "target": "DEFAULT"},
            "192.168.8.151": {"target": "REJECT"},
            "192.168.8.152": {"target": "DEFAULT"},
            "192.168.8.153": {"name": "tv", "target": "REJECT"},
        });
        let mut s = crate::state::read(&serde_json::to_vec(&old).unwrap()).unwrap();
        assert!(s.protect.approved_only);
        assert_eq!(["150", "151", "152", "153"].map(|n| s.waits(&format!("192.168.8.{n}"))), [false, true, true, false]);
        assert_eq!((&*s.devices["192.168.8.151"].target, &*s.devices["192.168.8.153"].target), (DEFAULT, "REJECT"));

        // Once only: a name no longer decides anything.
        s.devices.get_mut("192.168.8.150").unwrap().access = Access::Undecided;
        s.protect.approved_only = false;
        assert_eq!(crate::state::read(&serde_json::to_vec(&s).unwrap()).unwrap(), s);
        assert!(!s.waits("192.168.8.152") && s.waits("192.168.8.151"));
    }

    #[test]
    fn a_new_device_waits_whatever_its_route() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        let ip = "192.168.8.150";
        s.devices.insert(ip.into(), Device { target: "A".into(), access: Access::Waiting, ..Device::default() });
        s.devices.insert("192.168.8.151".into(), Device { target: DEFAULT.into(), ..Device::default() });
        let out = build(&p, &s, &BTreeMap::new(), &c, &vec![]);
        assert_eq!(out["rules"][1], "SRC-IP-CIDR,192.168.8.150/32,REJECT");
        assert!(!out["rules"].to_string().contains("192.168.8.151"));
        let before = s.device_routes();
        s.devices.get_mut(ip).unwrap().access = Access::Approved;
        assert_ne!(before[ip], s.device_routes()[ip]);
        assert_eq!(s.device_routes()[ip], "A");
    }

    #[test]
    fn a_blocked_device_reaches_nothing_but_home() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.devices.insert("192.168.8.150".into(), Device { target: "REJECT".into(), ..Device::default() });
        s.protect.vpns = true;
        let out = build(&p, &s, &BTreeMap::new(), &c, &vec![]);
        assert_eq!(out["rules"][1], "SRC-IP-CIDR,192.168.8.150/32,REJECT");
        assert_eq!(out["rules"][2], "AND,((SRC-IP-CIDR,192.168.8.0/24),(GEOSITE,category-vpnservices)),REJECT");
    }

    #[test]
    fn the_kill_switch_leaves_no_way_around_the_vpn() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.groups[0].members.push("DIRECT".into());
        s.groups.push(named("Free", "select", &["DIRECT"]));
        s.devices.insert("192.168.8.150".into(), Device { target: "DIRECT".into(), ..Device::default() });
        s.default_target = "DIRECT".into();
        s.dns_target = "DIRECT".into();
        s.protect.vpn_only = true;
        s.validate(&c).unwrap();
        let line = vec![("Second".to_string(), "eth1".to_string())];
        for lines in [vec![], line] {
            let out = build(&p, &s, &BTreeMap::new(), &c, &lines);
            let rules: Vec<&str> = out["rules"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
            // Only home itself and the VPN servers.
            let direct: Vec<_> = rules.iter().filter(|r| r.contains(",DIRECT")).copied().collect();
            assert_eq!(direct.len(), 3, "{direct:?}");
            assert_eq!(rules[rules.len() - 2..], ["MATCH,VPN", "MATCH,REJECT"]);
            assert!(rules.contains(&"DST-PORT,123,VPN") && rules.contains(&"SRC-IP-CIDR,192.168.8.150/32,VPN"));
            let of = |name: &str| out["proxy-groups"].as_array().unwrap().iter().find(|g| g["name"] == name).unwrap()["proxies"].clone();
            assert_eq!((of("VPN"), of("Free")), (json!(["A", "B"]), json!(["REJECT"])));
        }
        s.protect.vpn_only = false;
        assert_eq!(build(&p, &s, &BTreeMap::new(), &c, &vec![])["proxy-groups"][1]["proxies"], json!(["DIRECT"]));
    }

    #[test]
    fn a_device_with_only_its_own_sites() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.devices.insert("192.168.8.150".into(), Device { target: DEFAULT.into(), sites_only: true, ..Device::default() });
        let own = Rule {
            kind: "DOMAIN-SUFFIX".into(),
            value: "school.lk".into(),
            from: "192.168.8.150".into(),
            target: "VPN".into(),
            enabled: true,
            note: String::new(),
        };
        s.rules.push(own);
        s.validate(&c).unwrap();
        let out = build(&p, &s, &BTreeMap::new(), &c, &vec![]);
        let rules: Vec<&str> = out["rules"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert_eq!(
            rules[rules.len() - 5..],
            [
                "AND,((SRC-IP-CIDR,192.168.8.150/32),(DOMAIN-SUFFIX,school.lk)),VPN",
                "SRC-IP-CIDR,192.168.8.150/32,REJECT",
                "DST-PORT,123,DIRECT",
                "DOMAIN-SUFFIX,docker.io,B",
                "MATCH,VPN"
            ]
        );
    }

    fn named(name: &str, kind: &str, members: &[&str]) -> Group {
        let members = members.iter().map(|m| m.to_string()).collect();
        Group { name: name.into(), kind: kind.into(), members, url: String::new(), strategy: String::new(), tolerance: 0 }
    }

    #[test]
    fn a_config_cannot_change_the_system() {
        let (mut p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        for (key, value) in [("mode", json!("direct")), ("mixed-port", json!(1)), ("dns", json!({"enable": false})), ("tun", json!(null))] {
            p[key] = value;
        }
        s.rules.insert(
            0,
            Rule {
                kind: "NETWORK".into(),
                value: "tcp".into(),
                from: String::new(),
                target: "REJECT".into(),
                enabled: true,
                note: String::new(),
            },
        );
        s.clash.dns = vec!["tls://dns.google:853".into()];
        let out = build(&p, &s, &BTreeMap::new(), &c, &vec![]);
        assert_eq!(
            (&out["mode"], &out["mixed-port"], &out["dns"]["enable"], &out["tun"]["enable"]),
            (&json!("rule"), &json!(7890), &json!(true), &json!(true))
        );
        assert_eq!((&out["rules"][3], &out["rules"][4]), (&json!("DOMAIN,dns.google,VPN"), &json!("NETWORK,tcp,REJECT")));
    }

    #[test]
    fn dns_goes_the_way_that_was_picked() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        // Settings from before there was a choice.
        let mut old = json!(s);
        old.as_object_mut().unwrap().remove("dns_target");
        assert_eq!(serde_json::from_value::<State>(old).unwrap(), s);
        s.dns_target = "DIRECT".into();
        s.validate(&c).unwrap();
        let has = |s: &State, lines: &Ready, rule: &str| {
            build(&p, s, &BTreeMap::new(), &c, lines)["rules"].as_array().unwrap().iter().any(|r| r == rule)
        };
        assert!(has(&s, &vec![], "IP-CIDR,1.1.1.1/32,DIRECT,no-resolve"));
        assert!(has(&s, &vec![("Second".into(), "eth1".into())], "IP-CIDR,1.1.1.1/32,DIRECT/All,no-resolve"));
        s.dns_target = "A".into();
        s.rename("A", "Z");
        assert_eq!((s.dns_target.as_str(), s.current().dns_target.as_str()), ("Z", "Z"));
    }

    #[test]
    fn chains_groups_and_rule_sets() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.groups.push(named("Hop", "chain", &["Fast", "A", "B"]));
        s.groups.push(named("Fast", "url-test", &["A", "B"]));
        s.groups[0].members.push("Hop".into());
        s.rule_sets.push(RuleSet {
            name: "ads".into(),
            url: "https://example.com/ads.yaml".into(),
            behavior: "domain".into(),
            format: "yaml".into(),
            hours: 24,
        });
        s.rules[1].from = "192.168.8.150".into();
        s.rules[1].kind = "RULE-SET".into();
        s.rules[1].value = "ads".into();
        s.rules[1].target = "Hop".into();
        s.validate(&c).unwrap();
        let out = build(&p, &s, &BTreeMap::new(), &c, &vec![]);
        let hop = |i: usize| (out["proxies"][i]["name"].as_str().unwrap(), out["proxies"][i]["dialer-proxy"].as_str().unwrap());
        assert_eq!((hop(2), hop(3)), (("Hop/1", "Fast"), ("Hop", "Hop/1")));
        assert_eq!(out["proxies"][3]["server"], "b.example.com");
        assert_eq!(out["proxy-groups"][0]["proxies"], json!(["A", "B", "Hop"]));
        assert_eq!(out["rule-providers"]["ads"]["interval"], 86400);
        assert_eq!(out["rules"][6], "AND,((SRC-IP-CIDR,192.168.8.150/32),(RULE-SET,ads)),Hop");
        s.rename("Hop", "Double");
        assert_eq!((s.groups[0].members[2].as_str(), s.rules[1].target.as_str()), ("Double", "Double"));
    }

    #[test]
    fn a_clash_config_is_read_and_switched_to() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        s.devices.insert("192.168.8.150".into(), Device { name: "pc".into(), target: "B".into(), ..Device::default() });
        let other = json!({
            "proxies": [{"name": "X", "server": "x.com", "port": 1}, {"name": "Y", "server": "y.com", "port": 2}],
            "proxy-groups": [
                {"name": "Empty", "type": "select", "proxies": ["DIRECT"]},
                {"name": "Uses empty", "type": "select", "proxies": ["Empty"]},
                {"name": "Two", "type": "relay", "proxies": ["X", "Y"]},
                {"name": "Pick", "type": "select", "proxies": ["Two", "gone", "DIRECT"]}
            ],
            "rules": ["DOMAIN,a.com,Pick", "DOMAIN,b.com,Empty", "PROCESS-NAME,x,DIRECT", "MATCH,Pick"]
        });
        let (saved, skipped) = Saved::from_clash(&other, "Y");
        assert_eq!(saved.groups.iter().map(|g| g.name.as_str()).collect::<Vec<_>>(), ["VPN", "Two", "Pick"]);
        assert_eq!(
            (saved.groups[0].members[0].as_str(), saved.rules.len(), saved.default_target.as_str(), skipped.len()),
            ("Y", 1, "Pick", 4)
        );
        s.saved.insert("Work".into(), saved);
        s.switch("Work").unwrap();
        s.validate(&c).unwrap();
        assert_eq!((s.devices["192.168.8.150"].target.as_str(), s.nodes.len()), (DEFAULT, 2));
        s.switch("Home").unwrap();
        assert_eq!(s.devices["192.168.8.150"].target, "B");
        assert!(s.switch("gone").is_err());
    }

    #[test]
    fn every_way_out_uses_every_line() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        let line = |name: &str, address: &str| Line {
            name: name.into(),
            card: format!("{name}0"),
            address: address.into(),
            router: "10.0.0.1".into(),
        };
        s.lines.push(line("Second", "10.0.0.250/24"));
        s.groups.push(named("Hop", "chain", &["A", "B"]));
        s.validate(&c).unwrap();
        assert_eq!(build(&p, &s, &BTreeMap::new(), &c, &vec![])["proxies"][0]["name"], "B");
        let ready = vec![("Second".to_string(), "eth1".to_string())];
        let out = build(&p, &s, &BTreeMap::new(), &c, &ready);
        assert_eq!((&out["proxies"][1]["name"], &out["proxies"][1]["interface-name"]), (&json!("B/Second"), &json!("eth1")));
        assert_eq!(out["proxies"][0]["interface-name"], json!(null));
        assert_eq!(out["proxies"][6]["dialer-proxy"], "A");
        let groups = out["proxy-groups"].as_array().unwrap();
        assert_eq!(
            (&groups[0]["name"], &groups[0]["type"], &groups[0]["strategy"]),
            (&json!("B"), &json!("load-balance"), &json!("round-robin"))
        );
        assert_eq!((&groups[2]["name"], &groups[2]["proxies"]), (&json!("DIRECT/All"), &json!(["DIRECT/Main", "DIRECT/Second"])));
        let rules: Vec<&str> = out["rules"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        assert!(rules.contains(&"DST-PORT,123,DIRECT/All") && rules[0].ends_with("DIRECT,no-resolve"));
        s.line_use.shares.insert("Second".into(), 2);
        let first = |s: &State| build(&p, s, &BTreeMap::new(), &c, &ready)["proxy-groups"][0].clone();
        assert_eq!(first(&s)["proxies"], json!(["B/Main", "B/Second", "B/Second"]));
        s.line_use.mode = Sharing::Sticky;
        assert_eq!(first(&s)["strategy"], "sticky-sessions");
        s.line_use.mode = Sharing::Fastest;
        assert_eq!((&first(&s)["type"], &first(&s)["proxies"]), (&json!("url-test"), &json!(["B/Main", "B/Second"])));
        s.line_use = LineUse { mode: Sharing::Backup, first: "Second".into(), ..LineUse::default() };
        assert_eq!((&first(&s)["type"], &first(&s)["proxies"]), (&json!("fallback"), &json!(["B/Second", "B/Main"])));
        s.validate(&c).unwrap();
        s.line_use.first = "Gone".into();
        assert!(s.validate(&c).is_err());
        s.line_use.first.clear();
        for bad in ["192.168.8.250/24", "10.0.1.250/24", "10.0.0.1/24", "nope", "192.168.0.250/16"] {
            s.lines[0] = line("Second", bad);
            assert!(s.validate(&c).is_err(), "{bad}");
        }
    }

    #[test]
    fn schedules_and_pauses() {
        let (p, c) = (profile(), cfg());
        let mut s = State::import(&p, &c);
        let ip = "192.168.8.150";
        s.schedules.push(Schedule {
            name: "Night".into(),
            devices: vec![ip.into()],
            target: "REJECT".into(),
            days: vec![4],
            start: "22:00".into(),
            end: "07:00".into(),
            enabled: true,
        });
        s.validate(&c).unwrap();
        let route = |s: &State, weekday, minute| s.at(Clock { time: 100, weekday, minute }).device_routes().get(ip).cloned();
        let blocked = Some("REJECT".to_string());
        // Friday night into Saturday morning, and nothing else.
        assert_eq!(
            [route(&s, 4, 1319), route(&s, 4, 1320), route(&s, 5, 419), route(&s, 5, 420), route(&s, 4, 60)],
            [None, blocked.clone(), blocked.clone(), None, None]
        );
        s.devices.insert(ip.into(), Device { target: "A".into(), paused_until: 101, ..Device::default() });
        assert_eq!(route(&s, 0, 0), blocked);
        s.devices.get_mut(ip).unwrap().paused_until = 100;
        assert_eq!(route(&s, 0, 0).as_deref(), Some("A"));
        s.schedules[0].end = "7".into();
        assert!(s.validate(&c).is_err());
    }

    #[test]
    fn rejects_unsafe_state() {
        let (p, c) = (profile(), cfg());
        let good = State::import(&p, &c);
        let bad = |f: &dyn Fn(&mut State)| {
            let mut s = good.clone();
            f(&mut s);
            assert!(s.validate(&c).is_err());
        };
        bad(&|s| s.nodes.clear());
        bad(&|s| s.groups.clear());
        bad(&|s| s.groups[0].members = vec!["gone".into()]);
        bad(&|s| s.groups[0].members.clear());
        bad(&|s| s.groups[0].kind = "chain".into());
        bad(&|s| s.groups.push(named("A", "select", &["B"])));
        bad(&|s| s.groups.push(named("Hop", "chain", &["A"])));
        bad(&|s| s.groups.push(named("Hop", "chain", &["A", "DIRECT"])));
        bad(&|s| s.groups.push(named("Hop", "chain", &["A", "VPN"])));
        bad(&|s| s.groups.extend([named("X", "select", &["Y"]), named("Y", "select", &["X"])]));
        bad(&|s| s.rules[0].from = "me),(".into());
        bad(&|s| {
            s.rules[1].kind = "DOMAIN-REGEX".into();
            s.rules[1].value = "a)".into()
        });
        bad(&|s| s.rules[1].kind = "RULE-SET".into());
        bad(&|s| s.default_target = "REJECT".into());
        bad(&|s| s.dns_target = "REJECT".into());
        bad(&|s| s.dns_target = "gone".into());
        bad(&|s| s.nodes[1] = s.nodes[0].clone());
        bad(&|s| s.pihole.dhcp_end = "192.168.8.250".into()); // covers the Clash IP
        bad(&|s| s.pihole.dhcp_start = "10.0.0.5".into());
        // A comma would let one rule smuggle in a different target.
        bad(&|s| {
            s.rules.push(Rule {
                kind: "DOMAIN".into(),
                value: "a.com,DIRECT".into(),
                from: String::new(),
                target: VPN.into(),
                enabled: true,
                note: String::new(),
            })
        });
        bad(&|s| s.rules[0].target = "gone".into());
    }

    #[test]
    fn numeric_looking_strings_survive_yaml() {
        let text = serde_yaml_ng::to_string(&json!({"short-id": "0123", "password": "1e5", "x": "yes"})).unwrap();
        let back: Value = serde_yaml_ng::from_str(&text).unwrap();
        assert_eq!(back, json!({"short-id": "0123", "password": "1e5", "x": "yes"}));
    }
}
