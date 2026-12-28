//! DNS filtering for one device, kept in Pi-hole as a group that only this device is in.
use super::{Res, done};
use crate::{
    app::App,
    clash::now,
    state::{in_subnet, move_ip},
};
use gateway_http::server::Request;
use gateway_runtime::join;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const EVERYTHING: &str = ".*";

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    /// The same lists as everyone.
    Normal,
    Off,
    /// Nothing but the allowed domains.
    Only,
}

#[derive(Deserialize)]
pub struct Wanted {
    mode: Mode,
    blocked: Vec<String>,
    allowed: Vec<String>,
    /// Lists for this device on top of everyone's.
    lists: Vec<i64>,
}

struct Pihole<'a> {
    app: &'a App,
    group: String,
}

type Entry = (&'static str, String);

/// The domain and everything below it.
fn pattern(domain: &str) -> Result<String, String> {
    let domain = domain.trim().trim_start_matches("*.").trim_matches('.').to_lowercase();
    let ok = domain.contains('.') && domain.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if ok { Ok(format!("(\\.|^){}$", domain.replace('.', "\\."))) } else { Err(format!("\"{domain}\" isn't a domain")) }
}

fn plain(pattern: &str) -> Option<String> {
    Some(pattern.strip_prefix("(\\.|^)")?.strip_suffix('$')?.replace("\\.", "."))
}

fn groups(v: &Value) -> BTreeSet<i64> {
    v["groups"].as_array().into_iter().flatten().filter_map(Value::as_i64).collect()
}

fn rows<'a>(v: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    v[key].as_array().into_iter().flatten()
}

impl Pihole<'_> {
    async fn get(&self, path: &str) -> Result<Value, String> {
        self.app.pihole.get(&[path]).await
    }

    async fn write(&self, method: &'static str, path: &[&str], query: &[(&str, &str)], body: Option<Value>) -> Result<(), String> {
        let answer = self.app.pihole.call(method, path, query, body).await?;
        match answer["processed"]["errors"][0]["error"].as_str() {
            Some(e) => Err(e.into()),
            None => Ok(()),
        }
    }

    async fn id(&self) -> Result<Option<i64>, String> {
        let all = self.get("groups").await?;
        Ok(rows(&all, "groups").find(|g| g["name"] == self.group.as_str()).and_then(|g| g["id"].as_i64()))
    }

    async fn set_domains(&self, id: i64, wanted: &[Entry]) -> Result<(), String> {
        let all = self.get("domains").await?;
        let regex = || rows(&all, "domains").filter(|d| d["kind"] == "regex");
        let is = |d: &Value, (kind, domain): &Entry| d["type"] == *kind && d["domain"] == domain.as_str();
        for d in regex() {
            let mut members = groups(d);
            let want = wanted.iter().any(|w| is(d, w));
            if want == members.contains(&id) {
                continue;
            }
            if want {
                members.insert(id);
            } else {
                members.remove(&id);
            }
            let path = ["domains", d["type"].as_str().unwrap_or(""), "regex", d["domain"].as_str().unwrap_or("")];
            if members.is_empty() {
                self.write("DELETE", &path, &[], None).await?;
            } else {
                let body = json!({"type": d["type"], "kind": "regex", "comment": d["comment"], "enabled": d["enabled"], "groups": members});
                self.write("PUT", &path, &[], Some(body)).await?;
            }
        }
        for (kind, domain) in wanted.iter().filter(|w| !regex().any(|d| is(d, w))) {
            let body = json!({"domain": domain, "comment": null, "enabled": true, "groups": [id]});
            self.write("POST", &["domains", kind, "regex"], &[], Some(body)).await?;
        }
        Ok(())
    }

    async fn set_lists(&self, id: i64, wanted: &[i64]) -> Result<(), String> {
        let all = self.get("lists").await?;
        for l in rows(&all, "lists").filter(|l| l["type"] == "block") {
            let mut members = groups(l);
            let want = l["id"].as_i64().is_some_and(|i| wanted.contains(&i));
            if want == members.contains(&id) {
                continue;
            }
            if want {
                members.insert(id);
            } else {
                members.remove(&id);
            }
            let body = json!({"type": "block", "comment": l["comment"], "enabled": l["enabled"], "groups": members});
            self.write("PUT", &["lists", l["address"].as_str().unwrap_or("")], &[("type", "block")], Some(body)).await?;
        }
        Ok(())
    }

    /// Put the device in the group, or take it out.
    async fn set_client(&self, ip: &str, id: i64, inside: bool) -> Result<(), String> {
        let client = self.client(ip).await?;
        let mut members = client.now().clone();
        if inside {
            members.insert(id);
        } else {
            members.remove(&id);
        }
        self.set_groups(&client, members).await
    }

    async fn client(&self, ip: &str) -> Result<Client, String> {
        let (all, seen) = join(self.get("clients"), seen(self.app)).await;
        let (all, seen) = (all?, seen?);
        let who = seen.into_iter().find(|w| w.ip == ip).unwrap_or_else(|| Who { ip: ip.into(), ..Who::default() });
        let entry = rows(&all, "clients").find(|c| c["client"] == ip);
        let others = rows(&all, "clients").filter(|c| c["client"] != ip);
        Ok(Client {
            ip: ip.into(),
            comment: entry.map_or(Value::Null, |c| c["comment"].clone()),
            own: entry.map(groups),
            otherwise: matching(others, &who).map_or_else(|| [0].into(), groups),
        })
    }

    /// Without an entry of its own when that makes no difference.
    async fn set_groups(&self, c: &Client, members: BTreeSet<i64>) -> Result<(), String> {
        let same = members == c.otherwise;
        let ip = c.ip.as_str();
        match &c.own {
            Some(_) if same && c.comment.is_null() => self.write("DELETE", &["clients", ip], &[], None).await,
            Some(_) => self.write("PUT", &["clients", ip], &[], Some(json!({"comment": c.comment, "groups": members}))).await,
            None if same => Ok(()),
            None => self.write("POST", &["clients"], &[], Some(json!({"client": ip, "comment": null, "groups": members}))).await,
        }
    }
}

/// How Pi-hole keeps a device.
struct Client {
    ip: String,
    comment: Value,
    /// The groups of the entry with its address.
    own: Option<BTreeSet<i64>>,
    /// The groups it would have without that one.
    otherwise: BTreeSet<i64>,
}

impl Client {
    fn now(&self) -> &BTreeSet<i64> {
        self.own.as_ref().unwrap_or(&self.otherwise)
    }
}

#[derive(Default)]
struct Who {
    ip: String,
    mac: String,
    name: String,
}

/// Every address Pi-hole has seen, with the device that had it last.
async fn seen(app: &App) -> Result<Vec<Who>, String> {
    let all = app.pihole.call("GET", &["network", "devices"], &[("max_devices", "500"), ("max_addresses", "5")], None).await?;
    let mut found: BTreeMap<String, (u64, Who)> = BTreeMap::new();
    for d in rows(&all, "devices") {
        for a in rows(d, "ips") {
            let text = |v: &Value| v.as_str().unwrap_or("").to_string();
            let (ip, last) = (text(&a["ip"]), a["lastSeen"].as_u64().unwrap_or(0));
            if found.get(&ip).is_none_or(|(before, _)| *before <= last) {
                found.insert(ip.clone(), (last, Who { ip, mac: text(&d["hwaddr"]), name: text(&a["name"]) }));
            }
        }
    }
    Ok(found.into_values().map(|(_, who)| who).collect())
}

/// The entry that counts for a device, in Pi-hole's own order: the closest address, the hardware address, the name, the card.
fn matching<'a>(clients: impl Iterator<Item = &'a Value>, who: &Who) -> Option<&'a Value> {
    let ip = who.ip.parse().ok();
    let rank = |c: &str| -> u32 {
        match c.split_once('/') {
            _ if c == who.ip => 100,
            Some((_, bits)) if ip.is_some_and(|ip| in_subnet(ip, c)) => 10 + bits.parse().unwrap_or(0),
            _ if !who.mac.is_empty() && c.eq_ignore_ascii_case(&who.mac) => 3,
            _ if !who.name.is_empty() && c.eq_ignore_ascii_case(&who.name) => 2,
            _ if c.starts_with(':') && c != ":lo" => 1,
            _ => 0,
        }
    };
    clients.map(|c| (rank(c["client"].as_str().unwrap_or("")), c)).filter(|(r, _)| *r > 0).max_by_key(|(r, _)| *r).map(|(_, c)| c)
}

/// Every group with what it blocks and allows, and which of them each device is in.
pub async fn all_groups(app: &App) -> Res {
    let pihole = Pihole { app, group: String::new() };
    let (((names, clients), (lists, domains)), seen) =
        join(join(join(pihole.get("groups"), pihole.get("clients")), join(pihole.get("lists"), pihole.get("domains"))), seen(app)).await;
    let (names, clients, lists, domains, mut seen) = (names?, clients?, lists?, domains?, seen?);
    let within = |v: &Value, id: &Value| id.as_i64().is_some_and(|id| groups(v).contains(&id));
    let found: Vec<Value> = rows(&names, "groups")
        .map(|g| {
            let (id, name) = (&g["id"], g["name"].as_str().unwrap_or(""));
            let kind = match name {
                PAUSED => "paused",
                _ if name.starts_with("device-") => "own",
                _ => "group",
            };
            let lists = rows(&lists, "lists").filter(|l| within(l, id));
            let domains = rows(&domains, "domains").filter(|d| within(d, id));
            let domain = |d: &Value| d["domain"].as_str().map(|t| plain(t).unwrap_or(t.into()));
            json!({
                "id": id, "name": name, "kind": kind, "enabled": g["enabled"],
                "lists": lists.map(|l| json!({
                    "name": l["comment"].as_str().filter(|c| !c.is_empty()).or(l["address"].as_str()), "address": l["address"],
                    "allows": l["type"] == "allow", "enabled": l["enabled"], "domains": l["number"]
                })).collect::<Vec<_>>(),
                "domains": domains.map(|d| json!({
                    "domain": domain(d), "all": d["domain"] == EVERYTHING, "allows": d["type"] == "allow", "enabled": d["enabled"]
                })).collect::<Vec<_>>()
            })
        })
        .collect();
    for (ip, d) in &app.state().devices {
        if !seen.iter().any(|w| w.ip == *ip) {
            seen.push(Who { ip: ip.clone(), mac: d.mac.clone(), name: String::new() });
        }
    }
    let at_home = seen.iter().filter(|w| w.ip.parse().is_ok_and(|ip| in_subnet(ip, &app.cfg.lan_subnet)));
    let devices: BTreeMap<&str, BTreeSet<i64>> =
        at_home.map(|w| (w.ip.as_str(), matching(rows(&clients, "clients"), w).map_or_else(|| [0].into(), groups))).collect();
    Ok(json!({"groups": found, "devices": devices}))
}

#[derive(Deserialize)]
pub struct InGroups {
    groups: BTreeSet<i64>,
}

/// The groups someone made. The device's own one stays as it is.
pub async fn set_groups(app: &App, ip: &str, wanted: InGroups) -> Res {
    if app.state().devices.get(ip).is_some_and(|d| d.dns_paused_until > now()) {
        return Err("Its DNS is paused. Resume it first".into());
    }
    super::devices::keep(app, ip).await?;
    let _one_at_a_time = app.change.lock().await;
    let pihole = Pihole { app, group: format!("device-{ip}") };
    let all = pihole.get("groups").await?;
    let made = |g: &&Value| g["name"].as_str().is_some_and(|n| n != PAUSED && !n.starts_with("device-"));
    let made: BTreeSet<i64> = rows(&all, "groups").filter(made).filter_map(|g| g["id"].as_i64()).collect();
    if !wanted.groups.is_subset(&made) {
        return Err("That group no longer exists".into());
    }
    let client = pihole.client(ip).await?;
    let kept = client.now().difference(&made).copied();
    let members = kept.chain(wanted.groups).collect();
    pihole.set_groups(&client, members).await?;
    done(None)
}

/// `10.0.0.5` to its place in the other range, and anything else as it is.
fn there(ip: &str, from: &str, to: &str) -> String {
    let inside = ip.parse().is_ok_and(|i| in_subnet(i, from));
    if inside { move_ip(ip, from, to).unwrap_or(ip.into()) } else { ip.into() }
}

/// Take what Pi-hole keeps by address along to another range: filters, reservations and local names.
pub async fn move_devices(app: &App, from: &str, to: &str) -> Result<(), String> {
    let pihole = Pihole { app, group: String::new() };
    let all = pihole.get("clients").await?;
    let known: BTreeSet<&str> = rows(&all, "clients").filter_map(|c| c["client"].as_str()).collect();
    for c in rows(&all, "clients") {
        let old = c["client"].as_str().unwrap_or("");
        let new = there(old, from, to);
        if new != old {
            if !known.contains(new.as_str()) {
                let body = json!({"client": new, "comment": c["comment"], "groups": c["groups"]});
                pihole.write("POST", &["clients"], &[], Some(body)).await?;
            }
            pihole.write("DELETE", &["clients", old], &[], None).await?;
        }
    }
    for g in rows(&pihole.get("groups").await?, "groups") {
        let old = g["name"].as_str().unwrap_or("");
        let Some(ip) = old.strip_prefix("device-") else { continue };
        let new = there(ip, from, to);
        if new != ip {
            let body = json!({"name": format!("device-{new}"), "comment": g["comment"], "enabled": g["enabled"]});
            pihole.write("PUT", &["groups", old], &[], Some(body)).await?;
        }
    }
    let config = pihole.get("config").await?;
    let moved = |list: &Value, between: char| -> Vec<Value> {
        let line = |l: &str| l.split(between).map(|part| there(part, from, to)).collect::<Vec<_>>().join(&between.to_string());
        list.as_array().into_iter().flatten().filter_map(Value::as_str).map(|l| json!(line(l))).collect()
    };
    let c = &config["config"];
    let (names, pins) = (moved(&c["dns"]["hosts"], ' '), moved(&c["dhcp"]["hosts"], ','));
    if json!(names) != c["dns"]["hosts"] || json!(pins) != c["dhcp"]["hosts"] {
        let body = json!({"config": {"dns": {"hosts": names}, "dhcp": {"hosts": pins}}});
        app.pihole.call("PATCH", &["config"], &[], Some(body)).await?;
    }
    Ok(())
}

/// The group of all devices whose DNS is paused. Nothing gets an answer in it.
const PAUSED: &str = "paused";

/// Only DNS stops. What a device already knows, or asks elsewhere, keeps working.
pub async fn pause(app: &App, ip: &str, minutes: u64) -> Res {
    if minutes > 7 * 24 * 60 {
        return Err("Pause for a week at most".into());
    }
    super::devices::keep(app, ip).await?;
    let before = {
        let _one_at_a_time = app.change.lock().await;
        switch(app, ip, minutes > 0).await?
    };
    let until = if minutes == 0 { 0 } else { now() + minutes * 60 };
    done(
        app.update(|s| {
            if let Some(d) = s.devices.get_mut(ip) {
                (d.dns_paused_until, d.dns_groups) = (until, before);
            }
            Ok(())
        })
        .await?,
    )
}

/// Says which groups to put it back in later.
async fn switch(app: &App, ip: &str, paused: bool) -> Result<Option<BTreeSet<i64>>, String> {
    let everyone = Pihole { app, group: PAUSED.into() };
    let id = match everyone.id().await? {
        Some(id) => id,
        None if !paused => return Ok(None),
        None => {
            everyone.write("POST", &["groups"], &[], Some(json!({"name": PAUSED, "comment": null, "enabled": true}))).await?;
            everyone.id().await?.ok_or("Pi-hole didn't create the group")?
        }
    };
    let client = everyone.client(ip).await?;
    let already = client.now().contains(&id);
    let before = app.state().devices.get(ip).and_then(|d| d.dns_groups.clone());
    if paused {
        // Alone in its group, because an allowed domain in another one would still get through.
        everyone.set_domains(id, &[("deny", EVERYTHING.into())]).await?;
        everyone.set_groups(&client, [id].into()).await?;
        return Ok(if already { before } else { client.own });
    }
    if already {
        let all = everyone.get("groups").await?;
        let known: BTreeSet<i64> = rows(&all, "groups").filter_map(|g| g["id"].as_i64()).collect();
        let own = rows(&all, "groups").find(|g| g["name"] == format!("device-{ip}")).and_then(|g| g["id"].as_i64());
        let members = match before {
            // One that was deleted meanwhile must not leave it without any filter.
            Some(b) if b.is_empty() || !b.is_disjoint(&known) => b.intersection(&known).copied().collect(),
            _ => client.otherwise.iter().copied().chain(own).collect(),
        };
        everyone.set_groups(&client, members).await?;
    }
    Ok(None)
}

/// End the pauses whose time is up.
pub async fn resume_due(app: &App) {
    let state = app.state();
    let due = state.devices.iter().filter(|(_, d)| d.dns_paused_until > 0 && d.dns_paused_until <= now());
    for (ip, _) in due {
        if let Err(super::Fail(_, e)) = pause(app, ip, 0).await {
            eprintln!("[dashboard] DNS of {ip}: {e}");
        }
    }
}

pub async fn show(app: &App, ip: &str) -> Res {
    let pihole = Pihole { app, group: format!("device-{ip}") };
    let (id, (lists, domains)) = join(pihole.id(), join(pihole.get("lists"), pihole.get("domains"))).await;
    let id = id?.unwrap_or(-1);
    let (lists, domains) = (lists?, domains?);
    let own: Vec<&Value> = rows(&domains, "domains").filter(|d| d["kind"] == "regex" && groups(d).contains(&id)).collect();
    let named = |kind: &str| own.iter().filter(|d| d["type"] == kind).filter_map(|d| plain(d["domain"].as_str()?)).collect::<Vec<_>>();
    let all = |kind: &str| own.iter().any(|d| d["type"] == kind && d["domain"] == EVERYTHING);
    let mode = if all("allow") {
        Mode::Off
    } else if all("deny") {
        Mode::Only
    } else {
        Mode::Normal
    };
    let extra: Vec<Value> = rows(&lists, "lists")
        .filter(|l| l["type"] == "block" && !groups(l).contains(&0))
        .map(|l| json!({"id": l["id"], "address": l["address"], "comment": l["comment"], "on": groups(l).contains(&id)}))
        .collect();
    Ok(json!({"mode": mode, "blocked": named("deny"), "allowed": named("allow"), "lists": extra}))
}

pub async fn set(app: &App, ip: &str, request: &Request) -> Res {
    let wanted: Wanted = super::body(request)?;
    if app.state().devices.get(ip).is_some_and(|d| d.dns_paused_until > now()) {
        return Err("Its DNS is paused. Resume it first".into());
    }
    let mut domains: Vec<Entry> = vec![];
    for (kind, list) in [("deny", &wanted.blocked), ("allow", &wanted.allowed)] {
        for domain in list {
            domains.push((kind, pattern(domain)?));
        }
    }
    match wanted.mode {
        Mode::Normal => {}
        Mode::Off => domains.push(("allow", EVERYTHING.into())),
        Mode::Only => domains.push(("deny", EVERYTHING.into())),
    }
    domains.sort();
    domains.dedup();
    super::devices::keep(app, ip).await?;

    let _one_at_a_time = app.change.lock().await;
    let pihole = Pihole { app, group: format!("device-{ip}") };
    let special = !domains.is_empty() || !wanted.lists.is_empty();
    let id = match pihole.id().await? {
        Some(id) => id,
        None if !special => return done(None),
        None => {
            pihole.write("POST", &["groups"], &[], Some(json!({"name": pihole.group, "comment": null, "enabled": true}))).await?;
            pihole.id().await?.ok_or("Pi-hole didn't create the group")?
        }
    };
    pihole.set_domains(id, &domains).await?;
    pihole.set_lists(id, &wanted.lists).await?;
    pihole.set_client(ip, id, special).await?;
    if !special {
        pihole.write("DELETE", &["groups", &pihole.group], &[], None).await?;
    }
    done(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn domains_and_patterns() {
        assert_eq!(pattern(" *.TikTok.com ").unwrap(), "(\\.|^)tiktok\\.com$");
        assert_eq!(plain("(\\.|^)tiktok\\.com$").as_deref(), Some("tiktok.com"));
        assert!(pattern("a.com|b").is_err() && pattern("com").is_err());
        assert_eq!(plain(EVERYTHING), None);
    }

    #[test]
    fn devices_keep_their_place() {
        let to = |ip| there(ip, "192.168.8.0/24", "10.50.0.0/24");
        assert_eq!([to("192.168.8.77"), to("192.168.9.77"), to("tv.lan")], ["10.50.0.77", "192.168.9.77", "tv.lan"]);
    }

    #[test]
    fn the_closest_entry_counts() {
        let who = Who { ip: "10.0.0.5".into(), mac: "aa:bb:cc:dd:ee:ff".into(), name: "tv.lan".into() };
        let order = ["10.0.0.5", "10.0.0.0/28", "10.0.0.0/24", "AA:BB:CC:DD:EE:FF", "TV.lan", ":eth0"];
        for from in 0..order.len() {
            let all: Vec<Value> =
                order[from..].iter().rev().chain(&["10.0.1.0/24", "10.0.0.6", ":lo"]).map(|c| json!({"client": c})).collect();
            assert_eq!(matching(all.iter(), &who).unwrap()["client"], order[from]);
        }
        let others = [json!({"client": "10.0.0.50"}), json!({"client": ""})];
        assert!(matching(others.iter(), &Who { ip: "10.0.0.5".into(), ..Who::default() }).is_none());
    }
}
