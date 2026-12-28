//! DNS filtering for one device, kept in Pi-hole as a group that only this device is in.
use super::{Res, done};
use crate::app::App;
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
}
