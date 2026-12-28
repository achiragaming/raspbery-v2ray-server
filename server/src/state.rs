//! Everything the dashboard owns. Saved as one JSON file; Clash's config.yaml is generated from it.
use crate::Config;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fs,
    io::Write,
    net::Ipv4Addr,
    path::Path,
};

/// Names the main group had before the dashboard.
const OLD_MAIN: [&str; 2] = ["\u{1f680} Proxy", "Proxy"];
/// The group everything uses unless told otherwise.
pub const VPN: &str = "VPN";
/// A device without a route of its own.
pub const DEFAULT: &str = "DEFAULT";
/// Clash's hidden group for measuring one way out at a time.
pub const SPEED_TEST: &str = "Speed test";
/// Names for the connection that was there first, and for all of them together.
pub const MAIN_LINE: &str = "Main";
pub const ALL_LINES: &str = "All";
const KEEP_BACKUPS: usize = 30;

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Rule {
    pub kind: String,
    pub value: String,
    /// Only for traffic from this address or range. Empty means everyone.
    #[serde(default)]
    pub from: String,
    pub target: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub note: String,
}

/// A named way out made of other ones. A chain goes through its members one after the other; the rest pick one.
#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq)]
pub struct Group {
    pub name: String,
    pub kind: String,
    pub members: Vec<String>,
    /// What decides whether a member works. Empty means the general health check.
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub strategy: String,
    #[serde(default)]
    pub tolerance: u32,
}

/// A list of domains or addresses that Clash downloads and keeps up to date.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct RuleSet {
    pub name: String,
    pub url: String,
    pub behavior: String,
    pub format: String,
    pub hours: u32,
}

/// Whether someone said that a device may use the internet.
#[derive(Clone, Copy, Default, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    /// Nobody decided. It is online unless only approved devices are.
    #[default]
    Undecided,
    /// It came while new devices have to ask first.
    Waiting,
    Approved,
}

#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq)]
pub struct Device {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub mac: String,
    pub target: String,
    /// No internet until this time.
    #[serde(default)]
    pub paused_until: u64,
    /// Pi-hole answers nothing until this time.
    #[serde(default)]
    pub dns_paused_until: u64,
    /// The Pi-hole groups it goes back to after that.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dns_groups: Option<BTreeSet<i64>>,
    /// Only what its own rules allow, nothing else.
    #[serde(default)]
    pub sites_only: bool,
    #[serde(default)]
    pub access: Access,
}

/// Sends devices somewhere else at set times. May run past midnight; the day is the one it starts on.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Schedule {
    pub name: String,
    pub devices: Vec<String>,
    pub target: String,
    /// Monday is 0.
    pub days: Vec<u8>,
    pub start: String,
    pub end: String,
    #[serde(default = "yes")]
    pub enabled: bool,
}

/// An internet connection on a second network card.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Line {
    pub name: String,
    pub card: String,
    /// Clash's address there, with the size of the network: `192.168.1.250/24`.
    pub address: String,
    pub router: String,
}

impl Line {
    pub fn ip(&self) -> &str {
        self.address.split('/').next().unwrap_or("")
    }

    pub fn subnet(&self) -> String {
        let bits = self.address.split_once('/').and_then(|(_, b)| b.parse::<u32>().ok()).unwrap_or(24).min(32);
        let mask = u32::MAX.checked_shl(32 - bits).unwrap_or(0);
        let ip = self.ip().parse::<Ipv4Addr>().map(u32::from).unwrap_or(0);
        format!("{}/{bits}", Ipv4Addr::from(ip & mask))
    }
}

/// What the lines are used for while more than one works.
#[derive(Clone, Copy, Default, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Sharing {
    /// Every connection takes the next line.
    #[default]
    Balance,
    /// The same, but a device stays on one line for one site.
    Sticky,
    /// All on the line that answers first.
    Fastest,
    /// All on the first line, the others only while it is down.
    Backup,
}

#[derive(Clone, Default, PartialEq, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct LineUse {
    pub mode: Sharing,
    /// The line to prefer as long as it works. The main one when empty.
    pub first: String,
    /// How many connections a line takes for each one of the others. 1 when missing.
    pub shares: BTreeMap<String, u8>,
}

impl LineUse {
    pub fn share(&self, line: &str) -> usize {
        self.shares.get(line).copied().unwrap_or(1).into()
    }
}

/// What the gateway enforces for every device, whatever the config.
#[derive(Clone, Copy, Default, PartialEq, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Protect {
    /// Only approved devices have internet.
    pub approved_only: bool,
    /// Devices can't ask other DNS servers than Pi-hole, not even encrypted.
    pub dns: bool,
    /// Ports that are for the home network only, and that worms look for on the internet.
    pub ports: bool,
    /// Nothing goes to the internet without the VPN, whatever the rules say.
    pub vpn_only: bool,
    /// Devices can't use a VPN or Tor of their own, which would go around every rule here.
    pub vpns: bool,
    pub torrents: bool,
    /// Names on the internet can't point at devices at home.
    pub rebind: bool,
    /// What was visited is deleted after a day.
    pub forget: bool,
}

impl Protect {
    /// The part that Clash enforces on connections.
    pub fn on_connections(self) -> Protect {
        Protect { rebind: false, forget: false, ..self }
    }
}

/// The mobile data plan. No limit when `gb` is 0.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Plan {
    pub gb: u32,
    /// Day of the month on which it starts again.
    pub day: i8,
}

impl Default for Plan {
    fn default() -> Self {
        Plan { gb: 0, day: 1 }
    }
}

/// The local time, in the parts a schedule needs.
#[derive(Clone, Copy)]
pub struct Clock {
    pub time: u64,
    pub weekday: u8,
    pub minute: u16,
}

impl Clock {
    pub fn now() -> Clock {
        let z = jiff::Zoned::now();
        Clock {
            time: z.timestamp().as_second() as u64,
            weekday: z.weekday().to_monday_zero_offset() as u8,
            minute: z.hour() as u16 * 60 + z.minute() as u16,
        }
    }
}

fn minutes(s: &str) -> Option<u16> {
    let (h, m) = s.split_once(':')?;
    let (h, m) = (h.parse::<u16>().ok()?, m.parse::<u16>().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

impl Schedule {
    pub fn active(&self, now: Clock) -> bool {
        let (Some(start), Some(end)) = (minutes(&self.start), minutes(&self.end)) else { return false };
        let on = |day: u8| self.days.contains(&day);
        if start < end {
            return self.enabled && on(now.weekday) && (start..end).contains(&now.minute);
        }
        self.enabled && (on(now.weekday) && now.minute >= start || on((now.weekday + 6) % 7) && now.minute < end)
    }
}

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct ClashSettings {
    pub dns: Vec<String>,
    pub health_url: String,
    pub health_interval: u32,
    pub health_timeout: u32,
}

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct PiholeSettings {
    pub dhcp_active: bool,
    pub dhcp_start: String,
    pub dhcp_end: String,
    pub dhcp_lease: String,
    pub dhcp_domain: String,
}

/// A config that is put away: what `State` holds for the active one.
#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq)]
pub struct Saved {
    pub nodes: Vec<Value>,
    pub groups: Vec<Group>,
    pub default_target: String,
    #[serde(default = "vpn")]
    pub dns_target: String,
    pub rules: Vec<Rule>,
    pub rule_sets: Vec<RuleSet>,
    /// Where each device goes, by address. Names and hardware addresses are the same in every config.
    #[serde(default)]
    pub devices: BTreeMap<String, String>,
}

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct State {
    /// The active config. The others wait in `saved`.
    pub config: String,
    #[serde(default)]
    pub saved: BTreeMap<String, Saved>,
    pub nodes: Vec<Value>,
    /// One of them is always called VPN.
    pub groups: Vec<Group>,
    /// Where traffic goes when no device or site rule matches.
    #[serde(default = "vpn")]
    pub default_target: String,
    /// The way to the DNS servers. Through the VPN, no name can be looked up while it is down.
    #[serde(default = "vpn")]
    pub dns_target: String,
    #[serde(default)]
    pub rules: Vec<Rule>,
    #[serde(default)]
    pub rule_sets: Vec<RuleSet>,
    #[serde(default)]
    pub devices: BTreeMap<String, Device>,
    #[serde(default)]
    pub schedules: Vec<Schedule>,
    /// Internet connections besides the main one. They apply to every config.
    #[serde(default)]
    pub lines: Vec<Line>,
    #[serde(default)]
    pub line_use: LineUse,
    #[serde(default)]
    pub plan: Plan,
    /// New devices get no internet until someone allows them.
    #[serde(default)]
    pub ask_first: bool,
    #[serde(default)]
    pub protect: Protect,
    /// How long traffic history is kept.
    #[serde(default = "month")]
    pub history_days: u16,
    pub clash: ClashSettings,
    pub pihole: PiholeSettings,
}

fn month() -> u16 {
    30
}

fn yes() -> bool {
    true
}

fn vpn() -> String {
    VPN.into()
}

/// What nodes and Clash's settings keep to themselves.
pub const SECRETS: [&str; 10] =
    ["uuid", "password", "obfs-password", "secret", "private-key", "username", "pre-shared-key", "token", "psk", "auth-str"];

pub fn node_name(n: &Value) -> &str {
    n["name"].as_str().unwrap_or("")
}

pub const RULE_KINDS: [&str; 13] = [
    "DOMAIN-SUFFIX",
    "DOMAIN",
    "DOMAIN-KEYWORD",
    "DOMAIN-WILDCARD",
    "DOMAIN-REGEX",
    "RULE-SET",
    "GEOSITE",
    "GEOIP",
    "IP-CIDR",
    "SRC-IP-CIDR",
    "DST-PORT",
    "SRC-PORT",
    "NETWORK",
];
pub const GROUP_KINDS: [&str; 5] = ["fallback", "url-test", "load-balance", "select", "chain"];
pub const STRATEGIES: [&str; 3] = ["consistent-hashing", "round-robin", "sticky-sessions"];

fn valid_cidr(s: &str) -> bool {
    match s.split_once('/') {
        Some((ip, bits)) => ip.parse::<Ipv4Addr>().is_ok() && bits.parse::<u8>().is_ok_and(|b| b <= 32),
        None => false,
    }
}

fn is_http(s: &str) -> bool {
    (s.starts_with("https://") || s.starts_with("http://")) && !s.contains(char::is_whitespace)
}

fn balanced(s: &str) -> bool {
    let depth = s.chars().try_fold(0i32, |d, c| match c {
        '(' => Some(d + 1),
        ')' => (d > 0).then_some(d - 1),
        _ => Some(d),
    });
    depth == Some(0)
}

fn valid_source(s: &str) -> bool {
    s.is_empty() || s.parse::<Ipv4Addr>().is_ok() || valid_cidr(s)
}

fn valid_name(s: &str) -> bool {
    !s.trim().is_empty() && s.chars().count() <= 60 && !s.contains([',', '/']) && !s.chars().any(char::is_control)
}

/// The address `part` of 256 into a network, so `202` gives .202 in a usual one.
pub fn address_at(cidr: &str, part: u32) -> Option<String> {
    let (net, bits) = cidr.split_once('/')?;
    let size = 1u64 << 32u32.checked_sub(bits.parse().ok()?)?;
    let step = if size >= 256 { part } else { (u64::from(part) * size / 256) as u32 };
    Some(Ipv4Addr::from(u32::from(net.parse::<Ipv4Addr>().ok()?).checked_add(step)?).to_string())
}

pub fn in_subnet(ip: Ipv4Addr, cidr: &str) -> bool {
    let Some((net, bits)) = cidr.split_once('/') else { return false };
    let (Ok(net), Ok(bits)) = (net.parse::<Ipv4Addr>(), bits.parse::<u32>()) else { return false };
    let mask = if bits == 0 { 0 } else { u32::MAX << (32 - bits.min(32)) };
    u32::from(ip) & mask == u32::from(net) & mask
}

/// The same place in another range, if that one is big enough.
pub fn move_ip(ip: &str, from: &str, to: &str) -> Option<String> {
    let part = |cidr: &str| {
        let (net, bits) = cidr.split_once('/')?;
        let mask = u32::MAX.checked_shl(32 - bits.parse::<u32>().ok()?.min(32)).unwrap_or(0);
        Some((u32::from(net.parse::<Ipv4Addr>().ok()?) & mask, !mask))
    };
    let ((_, old), (net, new)) = (part(from)?, part(to)?);
    let place = u32::from(ip.parse::<Ipv4Addr>().ok()?) & old;
    (place < new.max(1)).then(|| Ipv4Addr::from(net | place).to_string())
}

impl Saved {
    /// Read the nodes, groups and rules of a Clash config. Says what it had to leave out.
    pub fn from_clash(profile: &Value, preferred: &str) -> (Saved, Vec<String>) {
        let mut skipped = vec![];
        let nodes: Vec<Value> = profile["proxies"].as_array().cloned().unwrap_or_default();
        let list = |key: &str| profile[key].as_array().into_iter().flatten();
        let own = |t: &str| if OLD_MAIN.contains(&t) { vpn() } else { t.to_string() };

        let mut groups: Vec<Group> = list("proxy-groups")
            .map(|g| Group {
                name: own(g["name"].as_str().unwrap_or("")),
                kind: g["type"].as_str().map(|k| if k == "relay" { "chain" } else { k }).unwrap_or("").into(),
                members: g["proxies"].as_array().into_iter().flatten().filter_map(Value::as_str).map(own).collect(),
                url: g["url"].as_str().unwrap_or("").into(),
                strategy: g["strategy"].as_str().unwrap_or("").into(),
                tolerance: g["tolerance"].as_u64().unwrap_or(0) as u32,
            })
            .collect();
        let is_node = |name: &str| nodes.iter().any(|n| node_name(n) == name);
        // Groups without a node lead nowhere, and dropping one can empty the next.
        loop {
            let names: HashSet<String> = groups.iter().map(|g| g.name.clone()).collect();
            groups
                .iter_mut()
                .for_each(|g| g.members.retain(|m| is_node(m) || names.contains(m) || ["DIRECT", "REJECT"].contains(&m.as_str())));
            let before = groups.len();
            groups.retain(|g| {
                let keep = GROUP_KINDS.contains(&g.kind.as_str()) && g.members.iter().any(|m| !["DIRECT", "REJECT"].contains(&m.as_str()));
                if !keep && g.name != VPN {
                    skipped.push(format!("group {}", g.name));
                }
                keep
            });
            if groups.len() == before {
                break;
            }
        }
        if let Some(i) = groups.iter().position(|g| g.name == VPN) {
            groups.swap(0, i);
        } else {
            let mut members: Vec<String> = nodes.iter().map(|n| node_name(n).to_string()).collect();
            members.sort_by_key(|name| name != preferred);
            if members.is_empty() {
                members.push("DIRECT".into());
            }
            groups.insert(0, Group { name: vpn(), kind: "fallback".into(), members, ..Group::default() });
        }

        let rule_sets: Vec<RuleSet> = profile["rule-providers"]
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(_, p)| p["type"] == "http")
            .map(|(name, p)| RuleSet {
                name: name.clone(),
                url: p["url"].as_str().unwrap_or("").into(),
                behavior: p["behavior"].as_str().unwrap_or("").into(),
                format: p["format"].as_str().unwrap_or("yaml").into(),
                hours: (p["interval"].as_u64().unwrap_or(86400) / 3600).clamp(1, 720) as u32,
            })
            .collect();

        let mut saved = Saved { nodes, groups, default_target: vpn(), dns_target: vpn(), rules: vec![], rule_sets, devices: BTreeMap::new() };
        for text in list("rules").filter_map(Value::as_str) {
            let p: Vec<&str> = text.split(',').map(str::trim).collect();
            let target = own(p.get(if p[0] == "MATCH" { 1 } else { 2 }).unwrap_or(&""));
            let known = saved.nodes.iter().any(|n| node_name(n) == target)
                || saved.groups.iter().any(|g| g.name == target)
                || ["DIRECT", "REJECT"].contains(&target.as_str());
            match p[0] {
                "MATCH" if known && target != "REJECT" => saved.default_target = target,
                kind if known && RULE_KINDS.contains(&kind) => saved.rules.push(Rule {
                    kind: kind.into(),
                    value: p[1].into(),
                    from: String::new(),
                    target,
                    enabled: true,
                    note: String::new(),
                }),
                _ => skipped.push(format!("rule {text}")),
            }
        }
        (saved, skipped)
    }
}

impl State {
    /// First run: adopt what already exists in the YAML profiles and .env.
    pub fn import(profile: &Value, cfg: &Config) -> State {
        let (first, skipped) = Saved::from_clash(profile, &cfg.preferred);
        for what in skipped {
            println!("[dashboard] left out {what}");
        }
        State {
            config: "Home".into(),
            saved: BTreeMap::new(),
            nodes: first.nodes,
            groups: first.groups,
            default_target: first.default_target,
            dns_target: first.dns_target,
            rules: first.rules,
            rule_sets: first.rule_sets,
            devices: BTreeMap::new(),
            schedules: vec![],
            lines: vec![],
            line_use: LineUse::default(),
            plan: Plan::default(),
            ask_first: false,
            protect: Protect::default(),
            history_days: month(),
            clash: ClashSettings {
                dns: vec!["https://1.1.1.1/dns-query".into(), "https://8.8.8.8/dns-query".into()],
                health_url: "https://cp.cloudflare.com/generate_204".into(),
                health_interval: 15,
                health_timeout: 3000,
            },
            pihole: PiholeSettings {
                dhcp_active: true,
                dhcp_start: cfg.dhcp_start.clone(),
                dhcp_end: cfg.dhcp_end.clone(),
                dhcp_lease: cfg.dhcp_lease.clone(),
                dhcp_domain: cfg.dhcp_domain.clone(),
            },
        }
    }

    pub fn group(&self, name: &str) -> Option<&Group> {
        self.groups.iter().find(|g| g.name == name)
    }

    pub fn vpn_members(&self) -> &[String] {
        self.group(VPN).map(|g| g.members.as_slice()).unwrap_or_default()
    }

    /// Everything traffic can be sent to.
    pub fn targets(&self) -> Vec<String> {
        let mut t = vec![VPN.to_string()];
        t.extend(self.groups.iter().map(|g| g.name.clone()).filter(|n| n != VPN));
        t.extend(self.nodes.iter().map(|n| node_name(n).to_string()));
        t.extend(["DIRECT".to_string(), "REJECT".to_string()]);
        t
    }

    /// Follow a node or group to its new name.
    pub fn rename(&mut self, old: &str, new: &str) {
        let fix = |t: &mut String| {
            if t == old {
                *t = new.to_string();
            }
        };
        fix(&mut self.default_target);
        fix(&mut self.dns_target);
        self.groups.iter_mut().flat_map(|g| &mut g.members).for_each(fix);
        self.rules.iter_mut().for_each(|r| fix(&mut r.target));
        self.devices.values_mut().for_each(|d| fix(&mut d.target));
        self.schedules.iter_mut().for_each(|s| fix(&mut s.target));
    }

    /// The active config in the form the others are kept in.
    pub fn current(&self) -> Saved {
        Saved {
            nodes: self.nodes.clone(),
            groups: self.groups.clone(),
            default_target: self.default_target.clone(),
            dns_target: self.dns_target.clone(),
            rules: self.rules.clone(),
            rule_sets: self.rule_sets.clone(),
            devices: self.devices.iter().map(|(ip, d)| (ip.clone(), d.target.clone())).collect(),
        }
    }

    pub fn switch(&mut self, name: &str) -> Result<(), String> {
        let next = self.saved.remove(name).ok_or("That config no longer exists")?;
        let old = std::mem::replace(&mut self.config, name.to_string());
        self.saved.insert(old, self.current());
        self.nodes = next.nodes;
        self.groups = next.groups;
        self.default_target = next.default_target;
        self.dns_target = next.dns_target;
        self.rules = next.rules;
        self.rule_sets = next.rule_sets;
        for (ip, d) in &mut self.devices {
            d.target = next.devices.get(ip).cloned().unwrap_or_else(|| DEFAULT.into());
        }
        let targets = self.targets();
        for s in &mut self.schedules {
            s.enabled &= targets.contains(&s.target);
        }
        Ok(())
    }

    /// Everything that is kept for a device by its address, for when the whole network gets another range.
    pub fn moved(&self, from: &str, to: &str) -> Result<State, String> {
        let mut s = self.clone();
        let there = |ip: &str| -> Result<String, String> {
            if !ip.parse().is_ok_and(|i| in_subnet(i, from)) {
                return Ok(ip.into());
            }
            move_ip(ip, from, to).ok_or(format!("{ip} has no place in {to}"))
        };
        s.devices = self.devices.iter().map(|(ip, d)| Ok((there(ip)?, d.clone()))).collect::<Result<_, String>>()?;
        for ip in s.schedules.iter_mut().flat_map(|s| &mut s.devices) {
            *ip = there(ip)?;
        }
        for saved in s.saved.values_mut() {
            saved.devices = saved.devices.iter().map(|(ip, to)| Ok((there(ip)?, to.clone()))).collect::<Result<_, String>>()?;
        }
        for rule in s.rules.iter_mut().chain(s.saved.values_mut().flat_map(|s| &mut s.rules)) {
            rule.from = match rule.from.strip_suffix("/32") {
                Some(ip) => format!("{}/32", there(ip)?),
                None if rule.from == from => to.into(),
                None => there(&rule.from)?,
            };
        }
        let p = &mut s.pihole;
        for (ip, part) in [(&mut p.dhcp_start, 150), (&mut p.dhcp_end, 200)] {
            *ip = move_ip(ip, from, to).or(address_at(to, part)).unwrap_or_default();
        }
        Ok(s)
    }

    /// A backup from before the devices got their range, moved into it. Its DHCP range tells where it is from.
    pub fn at_home_in(self, now: &str) -> Result<State, String> {
        let bits = now.split_once('/').and_then(|(_, b)| b.parse::<u32>().ok());
        let (Ok(start), Some(bits)) = (self.pihole.dhcp_start.parse::<Ipv4Addr>(), bits) else { return Ok(self) };
        if in_subnet(start, now) {
            return Ok(self);
        }
        // Home networks are rarely smaller than this, and a device without a place has to be noticed.
        let bits = bits.min(24);
        let mask = u32::MAX.checked_shl(32 - bits).unwrap_or(0);
        self.moved(&format!("{}/{bits}", Ipv4Addr::from(u32::from(start) & mask)), now)
    }

    /// With schedules and pauses worked into the devices' routes.
    pub fn at(&self, now: Clock) -> State {
        let mut state = self.clone();
        for s in self.schedules.iter().rev().filter(|s| s.active(now)) {
            for ip in &s.devices {
                state.devices.entry(ip.clone()).or_default().target = s.target.clone();
            }
        }
        for d in state.devices.values_mut().filter(|d| d.paused_until > now.time) {
            d.target = "REJECT".into();
        }
        state
    }

    /// Has no internet until someone approves it.
    pub fn waits(&self, ip: &str) -> bool {
        match self.devices.get(ip).map(|d| d.access).unwrap_or_default() {
            Access::Approved => false,
            Access::Waiting => true,
            Access::Undecided => self.protect.approved_only,
        }
    }

    /// What every device with settings of its own may do, to notice when that changes.
    pub fn device_routes(&self) -> BTreeMap<String, String> {
        let mut all: BTreeMap<String, String> =
            self.devices.iter().filter(|(_, d)| d.target != DEFAULT).map(|(ip, d)| (ip.clone(), d.target.clone())).collect();
        for (ip, _) in self.devices.iter().filter(|(_, d)| d.sites_only) {
            all.entry(ip.clone()).or_default().push_str(" only");
        }
        for ip in self.devices.keys().filter(|ip| self.waits(ip)) {
            all.insert(ip.clone(), "waits".into());
        }
        for r in self.rules.iter().filter(|r| r.enabled && !r.from.is_empty()) {
            *all.entry(r.from.clone()).or_default() += &format!(" {},{},{}", r.kind, r.value, r.target);
        }
        all
    }

    /// A site that was just blocked for everyone should stop working right away.
    pub fn blocks_more_than(&self, old: &State) -> bool {
        self.rules.iter().any(|r| r.enabled && r.from.is_empty() && r.target == "REJECT" && !old.rules.contains(r))
    }

    fn validate_schedules(&self, targets: &[String]) -> Result<(), String> {
        for s in &self.schedules {
            let name = &s.name;
            if !valid_name(name) || self.schedules.iter().filter(|o| o.name == *name).count() > 1 {
                return Err("Every schedule needs its own name, without commas or slashes".into());
            }
            if s.devices.is_empty() || !s.devices.iter().all(|ip| ip.parse::<Ipv4Addr>().is_ok()) {
                return Err(format!("Pick at least one device for \"{name}\""));
            }
            if s.days.is_empty() || s.days.iter().any(|d| *d > 6) {
                return Err(format!("Pick at least one day for \"{name}\""));
            }
            if minutes(&s.start).is_none() || minutes(&s.end).is_none() {
                return Err(format!("The times of \"{name}\" should look like 22:00"));
            }
            if s.enabled && !targets.contains(&s.target) {
                return Err(format!("The schedule \"{name}\" points to \"{}\", which doesn't exist", s.target));
            }
        }
        if !(1..=28).contains(&self.plan.day) || self.plan.gb > 100_000 {
            return Err("The plan has to start on a day from 1 to 28".into());
        }
        if !(1..=90).contains(&self.history_days) {
            return Err("Traffic history can be kept for 1 to 90 days".into());
        }
        Ok(())
    }

    fn validate_lines(&self, cfg: &Config) -> Result<(), String> {
        let unique = |of: fn(&Line) -> String| self.lines.iter().map(of).collect::<HashSet<_>>().len() == self.lines.len();
        if !unique(|l| l.name.clone()) || !unique(|l| l.card.clone()) || !unique(|l| l.subnet()) {
            return Err("Every line needs its own name, network card and address range".into());
        }
        for l in &self.lines {
            let name = &l.name;
            if !valid_name(name) || name.contains(['[', ']']) || [MAIN_LINE, ALL_LINES].contains(&name.as_str()) {
                return Err(format!("\"{name}\" can't be used as a name for a line"));
            }
            if !crate::lines::is_card(&l.card) {
                return Err(format!("Pick a network card for \"{name}\""));
            }
            if cfg.home.as_ref().is_some_and(|h| h.card == l.card) {
                return Err(format!("Your devices are on {}, so \"{name}\" needs another card", l.card));
            }
            let router = l.router.parse::<Ipv4Addr>();
            if !valid_cidr(&l.address) || !router.is_ok_and(|r| in_subnet(r, &l.subnet())) || l.ip() == l.router {
                return Err(format!("\"{name}\" needs an address like 192.168.1.250 and a router in the same range"));
            }
            let lan = |ip: &str| ip.parse().is_ok_and(|ip| in_subnet(ip, &cfg.lan_subnet));
            if lan(l.ip()) || lan(&l.router) || cfg.lan_gateway.parse().is_ok_and(|ip| in_subnet(ip, &l.subnet())) {
                return Err(format!(
                    "The router of \"{name}\" uses the same address range as your network. Change it on that router, for example to 192.168.50.1"
                ));
            }
        }
        let known = |name: &str| name == MAIN_LINE || self.lines.iter().any(|l| l.name == name);
        let LineUse { first, shares, .. } = &self.line_use;
        if !(first.is_empty() || known(first)) || !shares.keys().all(|name| known(name)) {
            return Err("That line no longer exists".into());
        }
        if !shares.values().all(|n| (1..=10).contains(n)) {
            return Err("A line can take 1 to 10 shares".into());
        }
        Ok(())
    }

    fn validate_nodes(&self) -> Result<(), String> {
        let mut seen = HashSet::new();
        for name in self.nodes.iter().map(node_name).chain(self.groups.iter().map(|g| g.name.as_str())) {
            if !valid_name(name) {
                return Err("Names can't be empty or contain a comma or slash".into());
            }
            if ["DIRECT", "REJECT", DEFAULT, SPEED_TEST, "REJECT-DROP", "PASS", "COMPATIBLE", "GLOBAL"].contains(&name) {
                return Err(format!("\"{name}\" is a reserved name"));
            }
            if !seen.insert(name) {
                return Err(format!("There are two things called \"{name}\""));
            }
        }
        for n in &self.nodes {
            if n["server"].as_str().unwrap_or("").is_empty() || !(1..=65535).contains(&n["port"].as_u64().unwrap_or(0)) {
                return Err(format!("\"{}\" needs a server and a port from 1 to 65535", node_name(n)));
            }
        }
        Ok(())
    }

    fn validate_groups(&self) -> Result<(), String> {
        if self.group(VPN).is_none_or(|g| g.kind == "chain") {
            return Err("The VPN group has to stay, and can't be a chain".into());
        }
        let is_node = |name: &str| self.nodes.iter().any(|n| node_name(n) == name);
        for g in &self.groups {
            let name = &g.name;
            if !GROUP_KINDS.contains(&g.kind.as_str()) || (!g.strategy.is_empty() && !STRATEGIES.contains(&g.strategy.as_str())) {
                return Err(format!("\"{name}\" has an unknown type"));
            }
            if g.members.is_empty() {
                return Err(format!("\"{name}\" has nothing in it"));
            }
            if g.members.iter().collect::<HashSet<_>>().len() != g.members.len() {
                return Err(format!("\"{name}\" lists something twice"));
            }
            if let Some(m) =
                g.members.iter().find(|m| !is_node(m) && self.group(m).is_none() && !["DIRECT", "REJECT"].contains(&m.as_str()))
            {
                return Err(format!("\"{name}\" uses \"{m}\", which doesn't exist"));
            }
            if g.kind == "chain" {
                if g.members.len() < 2 {
                    return Err(format!("The chain \"{name}\" needs at least two hops"));
                }
                if ["DIRECT", "REJECT"].contains(&g.members[0].as_str()) || !g.members[1..].iter().all(|m| is_node(m)) {
                    return Err(format!("In \"{name}\" only the first hop can be a group; the others must be nodes"));
                }
            }
            if !g.url.is_empty() && !is_http(&g.url) {
                return Err(format!("The test address of \"{name}\" must start with http:// or https://"));
            }
            if g.tolerance > 10_000 {
                return Err(format!("The tolerance of \"{name}\" is too large"));
            }
            if self.reaches(name, name, 0) {
                return Err(format!("\"{name}\" leads back to itself"));
            }
        }
        Ok(())
    }

    fn reaches(&self, from: &str, to: &str, depth: usize) -> bool {
        depth <= self.groups.len() && self.group(from).is_some_and(|g| g.members.iter().any(|m| m == to || self.reaches(m, to, depth + 1)))
    }

    fn validate_rules(&self, targets: &[String]) -> Result<(), String> {
        let mut names = HashSet::new();
        for s in &self.rule_sets {
            if !valid_name(&s.name) || !names.insert(&s.name) {
                return Err("Every rule set needs its own name, without commas or slashes".into());
            }
            if !is_http(&s.url) || s.url.contains(char::is_whitespace) {
                return Err(format!("The address of \"{}\" must start with https://", s.name));
            }
            if !["domain", "ipcidr", "classical"].contains(&s.behavior.as_str())
                || !["yaml", "text", "mrs"].contains(&s.format.as_str())
                || (s.format == "mrs" && s.behavior == "classical")
                || !(1..=720).contains(&s.hours)
            {
                return Err(format!("\"{}\" has a type, format or interval that can't be used", s.name));
            }
        }
        for r in &self.rules {
            if !targets.contains(&r.target) {
                return Err(format!("The rule for {} points to \"{}\", which doesn't exist", r.value, r.target));
            }
            let port = |s: &str| {
                let ends: Vec<_> = s.split('-').map(|p| p.parse::<u16>().unwrap_or(0)).collect();
                ends.len() <= 2 && ends.iter().all(|p| *p > 0) && ends.is_sorted()
            };
            let ok = match r.kind.as_str() {
                "IP-CIDR" | "SRC-IP-CIDR" => valid_cidr(&r.value),
                "DST-PORT" | "SRC-PORT" => port(&r.value),
                "NETWORK" => ["tcp", "udp"].contains(&r.value.as_str()),
                "RULE-SET" => names.contains(&r.value),
                // Brackets and commas are how Clash combines rules, so a value with them could change what the rule means.
                "DOMAIN-REGEX" => {
                    !r.value.is_empty()
                        && !r.value.contains(|c: char| c == ',' || c.is_whitespace() || c.is_control())
                        && balanced(&r.value)
                }
                kind if RULE_KINDS.contains(&kind) => {
                    !r.value.is_empty() && !r.value.contains(|c: char| ",()".contains(c) || c.is_whitespace() || c.is_control())
                }
                kind => return Err(format!("Unknown rule type {kind}")),
            };
            if !ok {
                return Err(format!("\"{}\" isn't valid for {}", r.value, r.kind));
            }
            if !valid_source(&r.from) {
                return Err(format!("\"{}\" isn't an address or a range like 192.168.8.0/24", r.from));
            }
        }
        Ok(())
    }

    pub fn validate(&self, cfg: &Config) -> Result<(), String> {
        if !valid_name(&self.config) || self.saved.contains_key(&self.config) || !self.saved.keys().all(|n| valid_name(n)) {
            return Err("Every config needs its own name, without commas or slashes".into());
        }
        self.validate_lines(cfg)?;
        self.validate_nodes()?;
        self.validate_groups()?;
        let targets = self.targets();
        if !targets.contains(&self.default_target) || self.default_target == "REJECT" {
            return Err(format!("Everything can't be sent to \"{}\"", self.default_target));
        }
        if !targets.contains(&self.dns_target) || self.dns_target == "REJECT" {
            return Err(format!("DNS can't be sent to \"{}\"", self.dns_target));
        }
        self.validate_rules(&targets)?;
        self.validate_schedules(&targets)?;
        for (ip, d) in &self.devices {
            if ip.parse::<Ipv4Addr>().is_err() {
                return Err(format!("{ip} isn't an IPv4 address"));
            }
            if d.target != DEFAULT && !targets.contains(&d.target) {
                return Err(format!("{} points to \"{}\", which doesn't exist", d.name, d.target));
            }
        }
        let c = &self.clash;
        if c.dns.is_empty() || c.dns.iter().any(|d| d.trim().is_empty() || d.contains(char::is_whitespace)) {
            return Err("Add at least one DNS server".into());
        }
        if !is_http(&c.health_url) {
            return Err("The health check address must start with http:// or https://".into());
        }
        if !(5..=3600).contains(&c.health_interval) || !(300..=20000).contains(&c.health_timeout) {
            return Err("Health check: use 5-3600 seconds between checks and a 300-20000 ms limit".into());
        }
        let p = &self.pihole;
        let (Ok(a), Ok(b)) = (p.dhcp_start.parse::<Ipv4Addr>(), p.dhcp_end.parse::<Ipv4Addr>()) else {
            return Err("The DHCP range needs two IPv4 addresses".into());
        };
        if a > b || !in_subnet(a, &cfg.lan_subnet) || !in_subnet(b, &cfg.lan_subnet) {
            return Err(format!("The DHCP range must be inside {} with the start before the end", cfg.lan_subnet));
        }
        for fixed in [&cfg.clash_ip, &cfg.pihole_ip, &cfg.lan_gateway] {
            if fixed.parse::<Ipv4Addr>().is_ok_and(|f| f >= a && f <= b) {
                return Err(format!("The DHCP range includes {fixed}, which is already in use"));
            }
        }
        let simple = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.');
        if !simple(&p.dhcp_lease) || !simple(&p.dhcp_domain) {
            return Err("Lease time looks like 24h and the domain like lan".into());
        }
        Ok(())
    }
}

/// Write to a temp file first so a power cut can't leave half a file behind.
pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
    let mut f = opts.open(&tmp)?;
    f.write_all(data)?;
    f.sync_all()?;
    fs::rename(tmp, path)
}

pub(crate) fn read(bytes: &[u8]) -> serde_json::Result<State> {
    let raw: Value = serde_json::from_slice(bytes)?;
    // Before there were more ways to use the lines, this was a switch.
    let backup = raw["lines_backup"] == true;
    // Before devices were approved, naming one did that, and a new one that had to wait was blocked.
    let by_name = raw["protect"]["approved_only"].is_null();
    let named_only = raw["protect"]["named_only"] == true;
    let mut state: State = serde_json::from_value(raw)?;
    if backup {
        state.line_use.mode = Sharing::Backup;
    }
    if by_name {
        state.protect.approved_only = named_only;
        for (ip, d) in &mut state.devices {
            if !d.name.is_empty() {
                d.access = Access::Approved;
            } else if state.ask_first && d.target == "REJECT" {
                (d.access, d.target) = (Access::Waiting, DEFAULT.into());
                state.saved.values_mut().filter(|s| s.devices.get(ip).is_some_and(|t| t == "REJECT")).for_each(|s| {
                    s.devices.remove(ip);
                });
            }
        }
    }
    Ok(state)
}

pub fn load(dir: &Path) -> Result<Option<State>, String> {
    match fs::read(dir.join("state.json")) {
        Ok(b) => read(&b).map(Some).map_err(|e| format!("state.json is damaged: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

pub fn save(dir: &Path, s: &State) -> Result<(), String> {
    let backups = dir.join("backups");
    let io = |e: std::io::Error| e.to_string();
    fs::create_dir_all(&backups).map_err(io)?;
    let current = dir.join("state.json");
    if let Ok(old) = fs::read(&current) {
        let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        write_atomic(&backups.join(format!("{ms}.json")), &old).map_err(io)?;
        for old in list_backups(dir).into_iter().skip(KEEP_BACKUPS) {
            let _ = fs::remove_file(backups.join(format!("{old}.json")));
        }
    }
    write_atomic(&current, &serde_json::to_vec_pretty(s).map_err(|e| e.to_string())?).map_err(io)
}

/// Newest first; ids are the save time in milliseconds.
pub fn list_backups(dir: &Path) -> Vec<u64> {
    stamps(&dir.join("backups"), ".json")
}

/// The times in the names of a folder's files, newest first.
pub fn stamps(folder: &Path, end: &str) -> Vec<u64> {
    let mut v: Vec<u64> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.strip_suffix(end)?.parse().ok())
        .collect();
    v.sort_unstable_by(|a, b| b.cmp(a));
    v
}

pub fn load_backup(dir: &Path, id: u64) -> Result<State, String> {
    let b = fs::read(dir.join("backups").join(format!("{id}.json"))).map_err(|_| "That version no longer exists")?;
    read(&b).map_err(|e| e.to_string())
}
