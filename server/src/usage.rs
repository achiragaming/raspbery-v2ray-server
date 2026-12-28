//! How much data each device, site and route used. Survives restarts of Clash and of the dashboard.
use crate::state::MAIN_LINE;
use jiff::{ToSpan, Zoned};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    ops::AddAssign,
};

/// The data plan needs a whole month, however short the history is.
const PLAN_DAYS: i64 = 32;
const SITES: usize = 50;
const LIVE_SITES: usize = 2000;
const LIVE_SECONDS: usize = 120;

#[derive(Clone, Copy, Default, Serialize, Deserialize, Debug, PartialEq)]
pub struct Bytes(pub u64, pub u64);

impl Bytes {
    fn sum(self) -> u64 {
        self.0 + self.1
    }

    fn since(self, before: Bytes) -> Bytes {
        Bytes(self.0.saturating_sub(before.0), self.1.saturating_sub(before.1))
    }
}

impl AddAssign for Bytes {
    fn add_assign(&mut self, other: Bytes) {
        self.0 += other.0;
        self.1 += other.1;
    }
}

type Table = BTreeMap<String, Bytes>;

/// Which traffic a report is about.
#[derive(Default)]
pub struct Filter {
    pub device: Option<String>,
    pub node: Option<String>,
    pub line: Option<String>,
}

/// `N1/Second` is the node N1 over the line Second. Without a line it went over the main one.
fn split(route: &str) -> (&str, &str) {
    if route.is_empty() {
        return ("", "");
    }
    route.split_once('/').unwrap_or((route, MAIN_LINE))
}

impl Filter {
    fn by_route(&self) -> bool {
        self.node.is_some() || self.line.is_some()
    }

    fn takes(&self, route: &str) -> bool {
        let (node, line) = split(route);
        self.node.as_deref().is_none_or(|n| n == node) && self.line.as_deref().is_none_or(|l| l == line)
    }

    fn sum(&self, devices: &Table, routes: &Table) -> Bytes {
        let mut sum = Bytes::default();
        match &self.device {
            Some(d) => sum += devices.get(d).copied().unwrap_or_default(),
            None if self.by_route() => routes.iter().filter(|(r, _)| self.takes(r)).for_each(|(_, b)| sum += *b),
            None => devices.values().for_each(|b| sum += *b),
        }
        sum
    }
}

/// Traffic that no open connection accounts for is kept under an empty name.
#[derive(Default, Serialize, Deserialize)]
struct Day {
    devices: Table,
    routes: Table,
    sites: BTreeMap<String, Table>,
}

/// A connection as it was at the last look.
struct Open {
    used: Bytes,
    device: String,
    route: String,
    site: String,
}

impl Open {
    fn read(c: &Value) -> Open {
        let m = &c["metadata"];
        let text = |v: &Value| v.as_str().unwrap_or("").to_string();
        let host = [&m["host"], &m["sniffHost"], &m["destinationIP"]].into_iter().find_map(|h| h.as_str().filter(|h| !h.is_empty()));
        Open {
            used: Bytes(number(&c["download"]), number(&c["upload"])),
            device: text(&m["sourceIP"]),
            route: text(&c["chains"][0]),
            site: site(host.unwrap_or("")),
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
pub struct Usage {
    /// By the time each local hour and day started.
    hours: BTreeMap<i64, Table>,
    #[serde(default)]
    route_hours: BTreeMap<i64, Table>,
    days: BTreeMap<i64, Day>,
    #[serde(skip)]
    open: HashMap<String, Open>,
    #[serde(skip)]
    total: Option<Bytes>,
    /// What each route carried in each of the last seconds.
    #[serde(skip)]
    live: VecDeque<(i64, Table)>,
}

pub fn day_start(now: &Zoned) -> i64 {
    now.start_of_day().map_or(0, |d| d.timestamp().as_second())
}

/// The day the current plan month began.
fn plan_start(now: &Zoned, day: i8) -> i64 {
    let month = if now.day() >= day { now.clone() } else { now.checked_sub(1.month()).unwrap_or(now.clone()) };
    month.with().day(day).build().map_or(0, |d| day_start(&d))
}

/// `a.b.example.com` becomes `example.com`, and `www.example.co.uk` becomes `example.co.uk`.
pub fn site(host: &str) -> String {
    if host.parse::<std::net::IpAddr>().is_ok() {
        return host.into();
    }
    let parts: Vec<&str> = host.trim_end_matches('.').split('.').collect();
    let second = parts.len().checked_sub(2).map_or("", |i| parts[i]);
    let country = parts.last().is_some_and(|l| l.len() == 2) && ["co", "com", "net", "org", "gov", "edu", "ac"].contains(&second);
    parts[parts.len().saturating_sub(if country { 3 } else { 2 })..].join(".").to_lowercase()
}

fn largest(table: &mut Table, keep: usize) {
    if table.len() > keep {
        let mut sizes: Vec<u64> = table.values().map(|b| b.sum()).collect();
        sizes.sort_unstable_by(|a, b| b.cmp(a));
        let least = sizes[keep];
        table.retain(|_, b| b.sum() > least);
    }
}

fn number(v: &Value) -> u64 {
    v.as_u64().unwrap_or(0)
}

impl Usage {
    /// Add what was transferred since the last look at Clash's connections.
    pub fn record(&mut self, connections: &Value, now: &Zoned) {
        let total = Bytes(number(&connections["downloadTotal"]), number(&connections["uploadTotal"]));
        let first = self.total.is_none();
        let before = self.total.replace(total).unwrap_or(total);
        let restarted = total.0 < before.0 || total.1 < before.1;
        if restarted {
            self.open.clear();
        }
        let mut rest = total.since(if restarted { Bytes::default() } else { before });

        let time = now.timestamp().as_second();
        let this_hour = time - i64::from(now.minute()) * 60 - i64::from(now.second());
        let hour = self.hours.entry(this_hour).or_default();
        let route_hour = self.route_hours.entry(this_hour).or_default();
        let mut second = Table::new();
        let day = self.days.entry(day_start(now)).or_default();
        let mut add = |c: &Open, used: Bytes| {
            *hour.entry(c.device.clone()).or_default() += used;
            *day.devices.entry(c.device.clone()).or_default() += used;
            for routes in [&mut day.routes, &mut *route_hour, &mut second] {
                *routes.entry(c.route.clone()).or_default() += used;
            }
            let sites = day.sites.entry(c.device.clone()).or_default();
            *sites.entry(c.site.clone()).or_default() += used;
            if sites.len() > LIVE_SITES {
                largest(sites, LIVE_SITES / 2);
            }
        };
        let mut open = HashMap::new();
        for c in connections["connections"].as_array().into_iter().flatten() {
            let Some(id) = c["id"].as_str() else { continue };
            let current = Open::read(c);
            let used = current.used.since(self.open.remove(id).map(|o| o.used).unwrap_or_default());
            if !first && used.sum() > 0 {
                rest = rest.since(used);
                add(&current, used);
            }
            open.insert(id.to_string(), current);
        }
        // What is missing went through connections that closed since the last look.
        let closed = self.open.len() as u64;
        if rest.sum() > 0 && closed > 0 {
            let share = Bytes(rest.0 / closed, rest.1 / closed);
            self.open.values().for_each(|c| add(c, share));
            rest = Bytes(rest.0 % closed, rest.1 % closed);
        }
        if rest.sum() > 0 {
            add(&Open { used: rest, device: String::new(), route: String::new(), site: String::new() }, rest);
        }
        self.open = open;
        self.live.push_back((now.timestamp().as_millisecond(), second));
        if self.live.len() > LIVE_SECONDS {
            self.live.pop_front();
        }
    }

    /// The last two minutes of every node and every line.
    pub fn live(&self) -> Value {
        let series = |part: fn(&str) -> &str| {
            let names: std::collections::BTreeSet<&str> =
                self.live.iter().flat_map(|(_, t)| t.keys()).filter(|r| !r.is_empty()).map(|r| part(r)).collect();
            let of = |name: &str| {
                let sum = |t: &Table| {
                    t.iter().filter(|(r, _)| !r.is_empty() && part(r) == name).fold(Bytes::default(), |mut s, (_, b)| {
                        s += *b;
                        s
                    })
                };
                self.live.iter().map(|(time, t)| (time, sum(t))).map(|(time, b)| json!([time, b.0, b.1])).collect::<Vec<_>>()
            };
            names.into_iter().map(|n| (n.to_string(), json!(of(n)))).collect::<serde_json::Map<_, _>>()
        };
        json!({"nodes": series(|r| split(r).0), "lines": series(|r| split(r).1)})
    }

    /// `forget` drops which sites were visited before today.
    pub fn trim(&mut self, now: &Zoned, keep: i64, forget: bool) {
        let today = day_start(now);
        self.hours.retain(|t, _| today - t < keep * 86400);
        self.route_hours.retain(|t, _| today - t < keep * 86400);
        self.days.retain(|t, _| today - t < keep.max(PLAN_DAYS) * 86400);
        for (_, day) in self.days.range_mut(..today) {
            if forget {
                day.sites.clear();
            } else {
                day.sites.values_mut().for_each(|s| largest(s, SITES));
            }
        }
    }

    /// The last `days` days, today included. A week or less is shown by the hour.
    pub fn report(&self, now: &Zoned, days: i64, filter: &Filter, plan_day: i8) -> Value {
        let today = day_start(now);
        let none = Table::new();
        let starts: Vec<i64> = (0..days).rev().filter_map(|n| now.checked_sub(n.days()).ok()).map(|d| day_start(&d)).collect();
        let points: Vec<Value> = if days <= 7 {
            let hours = (starts.first().copied().unwrap_or(today)..today + 86400).step_by(3600);
            hours
                .map(|t| (t, filter.sum(self.hours.get(&t).unwrap_or(&none), self.route_hours.get(&t).unwrap_or(&none))))
                .map(point)
                .collect()
        } else {
            starts
                .iter()
                .map(|t| (*t, self.days.get(t).map(|d| filter.sum(&d.devices, &d.routes)).unwrap_or_default()))
                .map(point)
                .collect()
        };

        let (mut devices, mut routes, mut sites) = (Table::new(), Table::new(), Table::new());
        let add = |into: &mut Table, from: &Table| from.iter().for_each(|(k, b)| *into.entry(k.clone()).or_default() += *b);
        for day in starts.iter().filter_map(|t| self.days.get(t)) {
            add(&mut devices, &day.devices);
            add(&mut routes, &day.routes);
            day.sites.iter().filter(|(ip, _)| filter.device.as_ref().is_none_or(|d| d == *ip)).for_each(|(_, s)| add(&mut sites, s));
        }
        let from = plan_start(now, plan_day);
        let plan_used: u64 = self.days.range(from..).flat_map(|(_, d)| d.devices.values()).map(|b| b.sum()).sum();
        json!({
            "points": points, "total": filter.sum(&devices, &routes), "devices": ranked(devices),
            "nodes": ranked(gather(&routes, |r| split(r).0)), "lines": ranked(gather(&routes, |r| split(r).1)), "sites": ranked(sites),
            "plan_used": plan_used, "plan_since": from
        })
    }
}

fn gather(table: &Table, part: fn(&str) -> &str) -> Table {
    let mut out = Table::new();
    table.iter().for_each(|(name, b)| *out.entry(part(name).to_string()).or_default() += *b);
    out
}

fn point((t, b): (i64, Bytes)) -> Value {
    json!({"t": t, "down": b.0, "up": b.1})
}

fn ranked(table: Table) -> Value {
    let mut rows: Vec<_> = table.into_iter().collect();
    rows.sort_by_key(|(_, b)| std::cmp::Reverse(b.sum()));
    rows.truncate(SITES);
    rows.into_iter().map(|(name, b)| json!({"name": name, "down": b.0, "up": b.1})).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> Zoned {
        text.parse().unwrap()
    }

    fn open(id: &str, ip: &str, down: u64) -> Value {
        json!({"id": id, "download": down, "upload": 0, "chains": ["N1", "VPN"], "metadata": {"sourceIP": ip, "host": "cdn.example.com"}})
    }

    #[test]
    fn counts_only_what_is_new() {
        let now = at("2026-03-05T10:20:00+05:30[Asia/Colombo]");
        let mut u = Usage::default();
        u.record(&json!({"downloadTotal": 1000, "uploadTotal": 0, "connections": [open("a", "1.1.1.1", 900)]}), &now);
        u.record(&json!({"downloadTotal": 1500, "uploadTotal": 0, "connections": [open("a", "1.1.1.1", 1300)]}), &now);
        // It closed after 200 more.
        u.record(&json!({"downloadTotal": 1700, "uploadTotal": 0, "connections": []}), &now);
        // Clash restarted, so its counters began again.
        u.record(&json!({"downloadTotal": 50, "uploadTotal": 0, "connections": [open("b", "2.2.2.2", 50)]}), &now);
        let r = u.report(&now, 1, &Filter::default(), 1);
        assert_eq!(r["total"], json!([750, 0]));
        assert_eq!(r["devices"][0], json!({"name": "1.1.1.1", "down": 600, "up": 0}));
        assert_eq!(r["sites"], json!([{"name": "example.com", "down": 650, "up": 0}, {"name": "", "down": 100, "up": 0}]));
        assert_eq!(r["points"][10]["down"], 750);
        assert_eq!(
            u.report(&now, 7, &Filter { device: Some("2.2.2.2".into()), ..Filter::default() }, 1)["points"][6 * 24 + 10]["down"],
            50
        );
        assert_eq!(u.report(&now, 30, &Filter::default(), 1)["points"][29]["down"], 750);
        assert_eq!(r["plan_used"], 750);
        let node = |node: &str, line: &str| Filter { node: Some(node.into()), line: Some(line.into()), device: None };
        assert_eq!((&r["nodes"][0]["name"], &r["lines"][0]["name"]), (&json!("N1"), &json!("Main")));
        assert_eq!(u.report(&now, 1, &node("N1", "Main"), 1)["points"][10]["down"], 650);
        assert_eq!(u.report(&now, 1, &node("N1", "Second"), 1)["total"], json!([0, 0]));
        assert_eq!(u.live()["lines"]["Main"].as_array().map(Vec::len), Some(4));
        u.trim(&at("2026-06-05T10:20:00+05:30[Asia/Colombo]"), 30, false);
        assert!(u.days.is_empty() && u.hours.is_empty());
    }

    #[test]
    fn plan_months_and_sites() {
        let start = |now: &str, day| plan_start(&at(now), day);
        assert_eq!(start("2026-03-05T10:00:00+00:00[UTC]", 10), day_start(&at("2026-02-10T00:00:00+00:00[UTC]")));
        assert_eq!(start("2026-03-31T10:00:00+00:00[UTC]", 28), day_start(&at("2026-03-28T00:00:00+00:00[UTC]")));
        assert_eq!(
            [site("a.b.google.com"), site("www.bbc.co.uk"), site("google.lk"), site("1.2.3.4")],
            ["google.com", "bbc.co.uk", "google.lk", "1.2.3.4"]
        );
    }
}
