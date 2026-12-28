use crate::{Config, http, state::State};
use gateway_http::{
    Headers,
    client::{Client, Request, Response, Server},
};
use gateway_runtime::{Instant, sleep, sync::Mutex};
use serde_json::{Value, json};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    io::ErrorKind,
    time::Duration,
};

const LIMIT: Duration = Duration::from_secs(60);
/// Pi-hole restarts its server after some changes, which takes a moment.
const RESTART: Duration = Duration::from_secs(8);
/// Answers from the internet that point at home are dropped. Plex relies on such names.
const NO_REBIND: [&str; 2] = ["stop-dns-rebind", "rebind-domain-ok=/plex.direct/"];
/// Marks the line that keeps the machine's card from asking Pi-hole for an address, and taking Clash as its router.
const OWN_CARD: &str = "set:gateway";
/// Pi-hole's own default.
const HISTORY_DAYS: u64 = 91;
const SILENT: &str = "Pi-hole isn't answering";
pub const BAD_PASSWORD: &str = "Pi-hole rejected its password";

pub struct Pihole {
    http: Client,
    sid: Mutex<Option<String>>,
    /// When Pi-hole last answered.
    seen: Cell<Option<Instant>>,
    pub password: RefCell<String>,
}

pub fn refusal(answer: &Value) -> String {
    let hint = answer["error"]["hint"].as_str().map(|h| format!(" ({h})")).unwrap_or_default();
    format!("{}{hint}", answer["error"]["message"].as_str().unwrap_or("Pi-hole refused the request"))
}

/// Adds our reservations. One for the same address goes, since a device got new hardware there and Pi-hole takes only one.
fn reserve(have: &[Value], pins: &[Value]) -> Vec<Value> {
    let mut all = have.to_vec();
    for pin in pins {
        let (mac, ip) = pin.as_str().and_then(|p| p.split_once(',')).unwrap_or_default();
        if !all.iter().any(|r| r.as_str().unwrap_or("").to_lowercase().contains(&mac.to_lowercase())) {
            all.retain(|r| !r.as_str().unwrap_or("").split(',').any(|part| part.trim() == ip));
            all.push(pin.clone());
        }
    }
    all
}

impl Pihole {
    pub fn new(cfg: &Config, password: String) -> Self {
        Pihole {
            http: Client::new(Server::Tcp(cfg.pihole_host.clone(), cfg.pihole_port)),
            sid: Mutex::default(),
            seen: Cell::default(),
            password: RefCell::new(password),
        }
    }

    /// Wait out a restart, but report at once when Pi-hole has been gone for longer.
    async fn send(&self, request: &Request) -> Result<Response, String> {
        loop {
            let error = match self.http.send(request, LIMIT).await {
                Ok(response) => {
                    self.seen.set(Some(Instant::now()));
                    return Ok(response);
                }
                Err(e) => e.kind(),
            };
            let not_acted_on = error == ErrorKind::ConnectionRefused
                || (request.method != "POST"
                    && [ErrorKind::ConnectionReset, ErrorKind::UnexpectedEof, ErrorKind::BrokenPipe].contains(&error));
            if !not_acted_on || self.seen.get().is_none_or(|t| t.elapsed() > RESTART) {
                return Err(SILENT.into());
            }
            sleep(Duration::from_millis(200)).await;
        }
    }

    /// One shared session, because Pi-hole only allows a limited number.
    async fn session(&self, stale: Option<&str>) -> Result<String, String> {
        let mut sid = self.sid.lock().await;
        if let Some(s) = sid.as_ref().filter(|s| Some(s.as_str()) != stale) {
            return Ok(s.clone());
        }
        let login = json!({"password": *self.password.borrow()});
        let request = http::request("POST", "/api/auth".into(), &[], Some(&login));
        let response = self.send(&request).await?;
        let v: Value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
        if v["session"]["valid"] != true {
            return Err(BAD_PASSWORD.into());
        }
        let s = v["session"]["sid"].as_str().unwrap_or("").to_string();
        *sid = Some(s.clone());
        Ok(s)
    }

    /// Send with the shared session, signing in again once when it has run out.
    pub async fn forward(&self, method: &'static str, target: String, kind: &str, body: &[u8]) -> Result<Response, String> {
        let mut request = Request { method, target, headers: Headers::default(), body: body.to_vec() };
        if !body.is_empty() {
            request.headers.set("content-type", kind);
        }
        let mut stale: Option<String> = None;
        loop {
            let sid = self.session(stale.as_deref()).await?;
            request.headers.set("x-ftl-sid", &sid);
            let response = self.send(&request).await?;
            if response.status == 401 && stale.is_none() {
                stale = Some(sid);
                continue;
            }
            return Ok(response);
        }
    }

    pub async fn call(&self, method: &'static str, path: &[&str], query: &[(&str, &str)], body: Option<Value>) -> Result<Value, String> {
        let body = body.map(|b| b.to_string().into_bytes()).unwrap_or_default();
        let target = format!("/api{}", http::target(path, query));
        let response = self.forward(method, target, "application/json", &body).await?;
        let v = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
        if response.is_ok() { Ok(v) } else { Err(refusal(&v)) }
    }

    pub async fn get(&self, path: &[&str]) -> Result<Value, String> {
        self.call("GET", path, &[], None).await
    }

    pub async fn logout(&self) {
        if let Some(s) = self.sid.lock().await.take() {
            let request = http::request("DELETE", "/api/auth".into(), &[("x-ftl-sid", &s)], None);
            let _ = self.http.send(&request, Duration::from_secs(4)).await;
        }
    }

    pub async fn hosts(&self) -> Result<BTreeMap<String, String>, String> {
        let v = self.get(&["config", "dns", "hosts"]).await?;
        let list = v["config"]["dns"]["hosts"].as_array().ok_or("Pi-hole sent an unexpected answer")?;
        let mut out = BTreeMap::new();
        for e in list.iter().filter_map(Value::as_str) {
            let mut w = e.split_whitespace();
            if let Some(ip) = w.next() {
                out.extend(w.map(|h| (h.to_lowercase(), ip.to_string())));
            }
        }
        Ok(out)
    }

    /// What Pi-hole must be set to so that DNS and clients flow through Clash.
    pub fn wanted(s: &State, cfg: &Config) -> Value {
        let p = &s.pihole;
        let pins: Vec<String> = s.devices.iter().filter(|(_, d)| !d.mac.is_empty()).map(|(ip, d)| format!("{},{ip}", d.mac)).collect();
        json!({
            "dns": {"upstreams": [cfg.clash_ip], "listeningMode": "ALL", "dnssec": false, "bogusPriv": true, "domainNeeded": true},
            "dhcp": {
                "active": p.dhcp_active, "start": p.dhcp_start, "end": p.dhcp_end, "router": cfg.clash_ip,
                "leaseTime": p.dhcp_lease, "hosts": pins
            }
        })
    }

    /// Settings that differ from what we want. Keys this Pi-hole version lacks are ignored.
    pub async fn drift(&self, s: &State, cfg: &Config) -> Result<Value, String> {
        let have = self.get(&["config"]).await?;
        let mut out = json!({});
        for (section, keys) in Self::wanted(s, cfg).as_object().unwrap() {
            for (k, want) in keys.as_object().unwrap() {
                let cur = &have["config"][section][k];
                let same = match (cur.as_str(), want.as_str()) {
                    (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
                    _ => cur == want,
                };
                // Reservations made in Pi-hole itself are kept: only add what's missing.
                if k == "hosts" {
                    let have = cur.as_array().cloned().unwrap_or_default();
                    let merged = reserve(&have, want.as_array().unwrap());
                    if merged != have {
                        out[section][k] = json!(merged);
                    }
                } else if !cur.is_null() && !same {
                    out[section][k] = want.clone();
                }
            }
        }
        if s.protect.forget && have["config"]["database"]["maxDBdays"] != 1 {
            out["database"]["maxDBdays"] = json!(1);
        }
        Ok(out)
    }

    /// Take back what protection had set here, then bring Pi-hole in line with the new settings.
    pub async fn follow(&self, old: &State, new: &State, cfg: &Config) -> Result<(), String> {
        if old.protect.forget && !new.protect.forget {
            let back = json!({"config": {"database": {"maxDBdays": HISTORY_DAYS}}});
            self.call("PATCH", &["config"], &[], Some(back)).await?;
        }
        self.wire(new, cfg).await.map(|_| ())
    }

    /// Its own lines for dnsmasq with ours added or taken out, when that changes them.
    pub async fn own_lines(&self, no_rebind: bool, card: Option<&str>) -> Result<Option<Value>, String> {
        let have = self.get(&["config", "misc", "dnsmasq_lines"]).await?;
        let have = have["config"]["misc"]["dnsmasq_lines"].as_array().cloned().unwrap_or_default();
        let mut lines: Vec<Value> = have
            .iter()
            .filter(|l| !NO_REBIND.iter().any(|ours| l == ours) && !l.as_str().unwrap_or("").contains(OWN_CARD))
            .cloned()
            .collect();
        if no_rebind {
            lines.extend(NO_REBIND.map(Value::from));
        }
        lines.extend(card.map(|mac| json!(format!("dhcp-host={mac},{OWN_CARD},ignore"))));
        Ok((lines != have).then(|| json!(lines)))
    }

    pub async fn wire(&self, s: &State, cfg: &Config) -> Result<bool, String> {
        let d = self.drift(s, cfg).await?;
        if d.as_object().is_none_or(|o| o.is_empty()) {
            return Ok(false);
        }
        self.call("PATCH", &["config"], &[], Some(json!({"config": d}))).await?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_reservation_for_each_address() {
        let list = |all: &[&str]| all.iter().map(|r| json!(r)).collect::<Vec<Value>>();
        let have = list(&["AA:AA:AA:AA:AA:01,10.0.0.5", "aa:aa:aa:aa:aa:02,10.0.0.6,printer"]);
        assert_eq!(reserve(&have, &list(&["aa:aa:aa:aa:aa:01,10.0.0.5"])), have);
        let after = reserve(&have, &list(&["bb:bb:bb:bb:bb:09,10.0.0.6", "bb:bb:bb:bb:bb:08,10.0.0.60"]));
        assert_eq!(after, list(&["AA:AA:AA:AA:AA:01,10.0.0.5", "bb:bb:bb:bb:bb:09,10.0.0.6", "bb:bb:bb:bb:bb:08,10.0.0.60"]));
    }
}
