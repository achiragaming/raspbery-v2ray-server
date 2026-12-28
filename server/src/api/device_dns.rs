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
use std::collections::BTreeSet;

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
        let all = self.get("clients").await?;
        let old = rows(&all, "clients").find(|c| c["client"] == ip);
        let mut members = old.map(groups).unwrap_or_else(|| [0].into());
        if inside {
            members.insert(id);
        } else {
            members.remove(&id);
        }
        let comment = old.map_or(Value::Null, |c| c["comment"].clone());
        match old {
            Some(_) if !inside && comment.is_null() && members == [0].into() => self.write("DELETE", &["clients", ip], &[], None).await,
            Some(_) => self.write("PUT", &["clients", ip], &[], Some(json!({"comment": comment, "groups": members}))).await,
            None if inside => self.write("POST", &["clients"], &[], Some(json!({"client": ip, "comment": null, "groups": members}))).await,
            None => Ok(()),
        }
    }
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
    {
        let _one_at_a_time = app.change.lock().await;
        switch(app, ip, minutes > 0).await?;
    }
    let until = if minutes == 0 { 0 } else { now() + minutes * 60 };
    done(
        app.update(|s| {
            if let Some(d) = s.devices.get_mut(ip) {
                d.dns_paused_until = until;
            }
            Ok(())
        })
        .await?,
    )
}

async fn switch(app: &App, ip: &str, paused: bool) -> Result<(), String> {
    let everyone = Pihole { app, group: PAUSED.into() };
    let id = match everyone.id().await? {
        Some(id) => id,
        None if !paused => return Ok(()),
        None => {
            everyone.write("POST", &["groups"], &[], Some(json!({"name": PAUSED, "comment": null, "enabled": true}))).await?;
            everyone.id().await?.ok_or("Pi-hole didn't create the group")?
        }
    };
    let own = Pihole { app, group: format!("device-{ip}") }.id().await?;
    // Alone in its group, because an allowed domain in another one would still get through.
    let members: BTreeSet<i64> = if paused {
        everyone.set_domains(id, &[("deny", EVERYTHING.into())]).await?;
        [id].into()
    } else {
        [0].into_iter().chain(own).collect()
    };
    let all = everyone.get("clients").await?;
    let old = rows(&all, "clients").find(|c| c["client"] == ip);
    let comment = old.map_or(Value::Null, |c| c["comment"].clone());
    let body = json!({"client": ip, "comment": comment, "groups": members});
    match old {
        Some(_) if !paused && comment.is_null() && members == [0].into() => everyone.write("DELETE", &["clients", ip], &[], None).await,
        Some(_) => everyone.write("PUT", &["clients", ip], &[], Some(body)).await,
        None => everyone.write("POST", &["clients"], &[], Some(body)).await,
    }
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
}
