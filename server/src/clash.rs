use crate::{Config, builder::SPEED_PORT, http, newline, state::SPEED_TEST};
use gateway_http::client::{Client, Server};
use gateway_runtime::{Instant, net::connect, race, sleep, sync::Mutex};
use serde_json::{Value, json};
use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    net::Ipv4Addr,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const LIMIT: Duration = Duration::from_secs(12);
/// Cloudflare soon refuses repeated downloads that are much bigger.
const SPEED_URL: &str = "http://speed.cloudflare.com/__down?bytes=8000000";
const SPEED_BYTES: usize = 8_000_000;
const SPEED_LIMIT: Duration = Duration::from_secs(10);
const RECONNECT: Duration = Duration::from_secs(3);
const QUIET: Duration = Duration::from_secs(5);

pub struct Clash {
    http: Client,
    speed: Client,
    measuring: Mutex<()>,
    /// The proxy port for programs.
    proxy: (String, u16),
    pub secret: RefCell<String>,
    /// When, in milliseconds, and the bytes down and up in that second.
    pub traffic: RefCell<VecDeque<(u64, u64, u64)>>,
    pub problems: RefCell<VecDeque<(u64, String)>>,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The rule and the route in a log line such as `[TCP] 10.0.0.2:5 --> a.com:443 match DomainSuffix(a.com) using VPN[N1]`,
/// or `[TCP] dial VPN (match Match/) 10.0.0.2:5 --> a.com:443 error: …`.
fn matched(line: &str) -> Option<(String, String)> {
    if let Some((_, rest)) = line.split_once(" match ") {
        let (rule, route) = rest.split_once(" using ")?;
        return Some((rule.into(), route.into()));
    }
    let (route, rest) = line.split_once(" dial ")?.1.split_once(" (match ")?;
    Some((rest.split_once(") ")?.0.trim_end_matches('/').into(), route.into()))
}

impl Clash {
    pub fn new(cfg: &Config, secret: String) -> Self {
        Clash {
            http: Client::new(Server::Tcp(cfg.clash_ip.clone(), cfg.clash_port)),
            speed: Client::new(Server::Tcp(cfg.clash_ip.clone(), SPEED_PORT)),
            measuring: Mutex::default(),
            proxy: (cfg.clash_ip.clone(), 7890),
            secret: RefCell::new(secret),
            traffic: RefCell::default(),
            problems: RefCell::default(),
        }
    }

    fn token(&self) -> String {
        format!("Bearer {}", self.secret.borrow())
    }

    async fn call(&self, method: &'static str, path: &[&str], query: &[(&str, &str)], body: Option<Value>) -> Result<Value, String> {
        let request = http::request(method, http::target(path, query), &[("authorization", &self.token())], body.as_ref());
        let (response, v) = http::json(&self.http, &request, LIMIT).await.map_err(|_| "Clash isn't answering")?;
        if response.is_ok() { Ok(v) } else { Err(v["message"].as_str().unwrap_or("Clash refused the request").to_string()) }
    }

    pub async fn get(&self, path: &[&str]) -> Result<Value, String> {
        self.call("GET", path, &[], None).await
    }

    /// Clash parses the whole config before switching, so a bad one leaves the old one running.
    pub async fn load(&self, yaml: &str) -> Result<(), String> {
        self.call("PUT", &["configs"], &[], Some(json!({"payload": yaml}))).await.map(|_| ())
    }

    pub async fn delay(&self, node: &str, url: &str, ms: u32) -> Result<u64, String> {
        let v = self.call("GET", &["proxies", node, "delay"], &[("url", url), ("timeout", &ms.to_string())], None).await?;
        v["delay"].as_u64().ok_or_else(|| "No answer".into())
    }

    /// A name's addresses from the DNS servers themselves, past any local names. Empty when they don't answer.
    pub async fn lookup(&self, host: &str) -> Vec<Ipv4Addr> {
        let answer = self.call("GET", &["dns", "query"], &[("name", host), ("type", "A")], None).await.unwrap_or_default();
        let records = answer["Answer"].as_array().into_iter().flatten().filter(|r| r["type"] == 1);
        records.filter_map(|r| r["data"].as_str()?.parse().ok()).filter(|ip: &Ipv4Addr| !ip.is_unspecified() && !ip.is_loopback()).collect()
    }

    pub async fn pick(&self, group: &str, member: Option<&str>) -> Result<(), String> {
        let path = ["proxies", group];
        match member {
            Some(m) => self.call("PUT", &path, &[], Some(json!({"name": m}))).await,
            None => self.call("DELETE", &path, &[], None).await,
        }
        .map(|_| ())
    }

    pub async fn close(&self, id: Option<&str>) -> Result<(), String> {
        let path: Vec<&str> = ["connections"].into_iter().chain(id).collect();
        self.call("DELETE", &path, &[], None).await.map(|_| ())
    }

    pub async fn refresh_rule_set(&self, name: &str) -> Result<(), String> {
        self.call("PUT", &["providers", "rules", name], &[], None).await.map(|_| ())
    }

    /// Open connections keep their old route, so drop them when that route changes.
    pub async fn close_connections(&self, source: Option<&str>) {
        match source {
            None => {
                let _ = self.call("DELETE", &["connections"], &[], None).await;
            }
            Some(ip) => {
                let Ok(v) = self.get(&["connections"]).await else { return };
                for c in v["connections"].as_array().into_iter().flatten() {
                    if c["metadata"]["sourceIP"] == ip
                        && let Some(id) = c["id"].as_str()
                    {
                        let _ = self.call("DELETE", &["connections", id], &[], None).await;
                    }
                }
            }
        }
    }

    /// The node at the end of a group, as a group can use a group.
    pub async fn exit(&self, group: &str) -> Result<String, String> {
        let all = self.get(&["proxies"]).await?;
        let mut node = group;
        for _ in 0..16 {
            match all["proxies"][node]["now"].as_str().filter(|n| !n.is_empty()) {
                Some(next) => node = next,
                None => break,
            }
        }
        Ok(node.into())
    }

    /// Get a small page through one node or group, past the rules.
    pub async fn ask(&self, target: &str, host: &str, path: &str) -> Result<Vec<u8>, String> {
        let _one_at_a_time = self.measuring.lock().await;
        self.pick(SPEED_TEST, Some(target)).await?;
        let request = http::request("GET", format!("http://{host}{path}"), &[("host", host), ("connection", "close")], None);
        let response = self.speed.send(&request, LIMIT).await.map_err(|e| e.to_string())?;
        if response.is_ok() { Ok(response.body) } else { Err("No answer".into()) }
    }

    /// Download through one node or group for a few seconds. Gives bytes and seconds.
    pub async fn speed(&self, target: &str) -> Result<(usize, f64), String> {
        let _one_at_a_time = self.measuring.lock().await;
        self.pick(SPEED_TEST, Some(target)).await?;
        let request = http::request("GET", SPEED_URL.into(), &[("host", "speed.cloudflare.com"), ("connection", "close")], None);
        let (bytes, started, limited) = (Cell::new(0), Cell::new(None), Cell::new(false));
        let download = async {
            let piece = |piece: &[u8]| {
                if started.get().is_none() {
                    started.set(Some(Instant::now()));
                }
                bytes.set(bytes.get() + piece.len());
            };
            if let Err(e) = self.speed.follow(&request, LIMIT, piece).await {
                limited.set(e.to_string().starts_with("status 429"));
            }
        };
        let enough = async {
            while bytes.get() < SPEED_BYTES && started.get().is_none_or(|s: Instant| s.elapsed() < SPEED_LIMIT) {
                sleep(Duration::from_millis(50)).await;
            }
        };
        race(download, enough).await;
        match started.get() {
            Some(s) if bytes.get() > 0 => Ok((bytes.get(), s.elapsed().as_secs_f64().max(0.001))),
            _ if limited.get() => Err("Too many speed tests. Try again in a while".into()),
            _ => Err("No answer".into()),
        }
    }

    /// Open a connection to a site and read in Clash's log which rule it matched and where it went.
    pub async fn route(&self, host: &str, port: u16) -> Option<(String, String)> {
        let found = RefCell::new(None);
        let to = format!("--> {host}:{port} ");
        let watch = self.follow("/logs?level=info", |v| {
            if let Some(line) = v["payload"].as_str().filter(|l| l.contains(&to)) {
                found.borrow_mut().get_or_insert_with(|| matched(line));
            }
        });
        let probe = async {
            sleep(Duration::from_millis(150)).await;
            let stream = connect(&self.proxy.0, self.proxy.1).await.ok()?;
            let hello = format!("CONNECT {host}:{port} HTTP/1.1\r\nhost: {host}:{port}\r\n\r\n");
            stream.write_all(hello.into_bytes()).await.0.ok()?;
            for _ in 0..80 {
                sleep(Duration::from_millis(100)).await;
                if found.borrow().is_some() {
                    break;
                }
            }
            Some(())
        };
        race(watch, probe).await;
        found.into_inner().flatten()
    }

    /// Runs for as long as Clash keeps the stream open.
    async fn follow(&self, target: &str, mut line: impl FnMut(Value)) {
        let request = http::request("GET", target.into(), &[("authorization", &self.token())], None);
        let mut buf = Vec::new();
        let read = |piece: &[u8]| {
            buf.extend_from_slice(piece);
            while let Some(end) = newline::find(&buf) {
                if let Ok(v) = serde_json::from_slice(&buf[..end]) {
                    line(v);
                }
                buf.drain(..=end);
            }
            if buf.len() > 1 << 20 {
                buf.clear();
            }
        };
        let _ = self.http.follow(&request, LIMIT, read).await;
    }

    /// Clash reports every second. A connection that went quiet is a dead one.
    pub async fn watch_traffic(&self) {
        loop {
            let last = Cell::new(Instant::now());
            let read = self.follow("/traffic", |v| {
                last.set(Instant::now());
                let mut t = self.traffic.borrow_mut();
                let time = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
                t.push_back((time, v["down"].as_u64().unwrap_or(0), v["up"].as_u64().unwrap_or(0)));
                if t.len() > 120 {
                    t.pop_front();
                }
            });
            let quiet = async {
                while last.get().elapsed() < QUIET {
                    sleep(RECONNECT).await;
                }
            };
            race(read, quiet).await;
            sleep(RECONNECT).await;
        }
    }

    pub async fn watch_problems(&self) {
        loop {
            self.follow("/logs?level=warning", |v| {
                let mut p = self.problems.borrow_mut();
                p.push_back((now(), v["payload"].as_str().unwrap_or("").chars().take(400).collect()));
                if p.len() > 500 {
                    p.pop_front();
                }
            })
            .await;
            sleep(RECONNECT).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_lines() {
        let two = |a: &str, b: &str| Some((a.to_string(), b.to_string()));
        assert_eq!(matched("[TCP] 1.1.1.1:5 --> a.com:443 match DomainSuffix(a.com) using VPN[N1]"), two("DomainSuffix(a.com)", "VPN[N1]"));
        assert_eq!(matched("[TCP] dial DIRECT (match Match/) 1.1.1.1:5 --> a.com:443 error: timeout"), two("Match", "DIRECT"));
        assert_eq!(matched("nothing"), None);
    }
}
