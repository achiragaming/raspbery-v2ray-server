//! A Cloudflare tunnel, to open the dashboard from outside the home. It dials out, so no port is opened on the router.
//! It lives in Pi-hole's network, and so goes to the internet through Clash like Pi-hole does.
use crate::{app::App, auth::digest, clash::now, docker::TUNNEL, state::write_atomic};
use base64::{Engine, prelude::BASE64_STANDARD};
use gateway_runtime::{race, sleep, sync::Notify};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{cell::RefCell, fs, path::PathBuf, time::Duration};

const IMAGE: &str = "cloudflare/cloudflared:latest";
/// Marks the container as made here, and says what for.
const LABEL: &str = "gateway.tunnel";
/// A random address exists everywhere only a few seconds after the tunnel does. Whoever opens it earlier is told
/// that there is no such name, and their network remembers that.
const PUBLISHING: u64 = 30;

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Wanted {
    pub on: bool,
    /// For a tunnel that was made on Cloudflare's website. Without it, Cloudflare gives out a random address.
    #[serde(default)]
    pub token: String,
}

pub struct Tunnel {
    file: PathBuf,
    wanted: RefCell<Wanted>,
    error: RefCell<Option<String>>,
    changed: Notify,
}

/// The token in whatever was copied from Cloudflare's website, which shows it only as part of a command.
pub fn token(text: &str) -> Option<String> {
    let real = |t: &&str| {
        let inside = BASE64_STANDARD.decode(t).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        inside.is_some_and(|v| ["a", "t", "s"].iter().all(|k| v[k].is_string()))
    };
    let words = text.split(|c: char| c.is_whitespace() || "\"'".contains(c)).map(|t| t.trim_start_matches("--token="));
    words.into_iter().find(real).map(String::from)
}

/// What cloudflared has said since it started.
#[derive(Default, PartialEq, Debug)]
struct Said {
    address: Option<String>,
    connected: bool,
    /// When it first was, in seconds.
    at: u64,
    problem: Option<String>,
}

fn read(log: &str, started: &str, port: &str) -> Said {
    let mut said = Said::default();
    // Down to the second, which both times are written the same way for.
    let since = started.get(..19).unwrap_or("");
    for line in log.lines().filter(|l| l.get(..19).is_some_and(|time| time >= since)) {
        if let Some(name) = line.split("https://").nth(1).and_then(|l| l.split_whitespace().next())
            && name.ends_with(".trycloudflare.com")
            && name != "api.trycloudflare.com"
        {
            said.address = Some(format!("https://{name}"));
        }
        if let Some((_, config)) = line.split_once("Updated to new configuration config=") {
            let config = config.rsplit_once(" version=").map_or(config, |(c, _)| c);
            let config: Value =
                serde_json::from_str::<String>(config).ok().and_then(|c| serde_json::from_str(&c).ok()).unwrap_or(Value::Null);
            let ways = config["ingress"].as_array().cloned().unwrap_or_default();
            let ours = ways.iter().find(|w| w["service"].as_str().is_some_and(|s| s.trim_end_matches('/').ends_with(&format!(":{port}"))));
            said.address = ours.and_then(|w| w["hostname"].as_str()).map(|name| format!("https://{name}"));
        }
        if line.contains("Registered tunnel connection") {
            if !said.connected {
                let time = line.get(..19).and_then(|t| format!("{t}Z").parse::<jiff::Timestamp>().ok());
                said.at = time.map_or(0, |t| t.as_second() as u64);
            }
            (said.connected, said.problem) = (true, None);
        } else if line.contains("failed with status 429") {
            said.problem = Some("Cloudflare gives out only so many quick links. Try again in an hour, or use your own domain".into());
        } else if line.contains(" ERR ") || line.contains("not valid") || line.contains("failed to") {
            let text = line.split_once(" ERR ").map_or(line, |(_, text)| text);
            said.problem = Some(if ["Unauthorized", "not valid", "Failed to get tunnel"].iter().any(|no| text.contains(no)) {
                "Cloudflare didn't accept the token. Copy it again".into()
            } else {
                "Can't reach Cloudflare. Trying again".into()
            });
        }
    }
    said
}

impl Tunnel {
    pub fn new(file: PathBuf) -> Self {
        let wanted = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Tunnel { file, wanted: RefCell::new(wanted), error: RefCell::default(), changed: Notify::default() }
    }

    pub fn is_on(&self) -> bool {
        self.wanted.borrow().on
    }

    pub fn set(&self, wanted: Wanted) -> Result<(), String> {
        write_atomic(&self.file, &serde_json::to_vec(&wanted).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        *self.wanted.borrow_mut() = wanted;
        *self.error.borrow_mut() = None;
        self.changed.notify();
        Ok(())
    }

    /// Keep the container the way it is wanted.
    pub async fn run(&self, app: &App) {
        loop {
            let wanted = self.wanted.borrow().clone();
            let result = self.ensure(app, &wanted).await;
            if let Err(e) = &result {
                eprintln!("[dashboard] tunnel: {e}");
            }
            *self.error.borrow_mut() = result.err();
            race(self.changed.notified(), sleep(Duration::from_secs(10))).await;
        }
    }

    async fn ensure(&self, app: &App, wanted: &Wanted) -> Result<(), String> {
        let d = &app.docker;
        let here = d.find(TUNNEL).await?;
        let made_for = here.as_ref().and_then(|c| c["Config"]["Labels"][LABEL].as_str());
        if !wanted.on {
            return if made_for.is_some() { d.remove(TUNNEL).await } else { Ok(()) };
        }
        let pihole = d.find("pihole").await?.filter(|p| p["State"]["Running"] == true);
        let pihole = pihole.ok_or("Remote access goes through Pi-hole, which isn't running")?;
        // A Pi-hole that started again has a new network, and the tunnel is still in the old one.
        let purpose = digest(&format!("{} {} {} {}", pihole["Id"], pihole["State"]["StartedAt"], wanted.token, target(app)));
        if made_for == Some(&purpose) {
            let running = here.is_some_and(|c| c["State"]["Running"] == true || c["State"]["Restarting"] == true);
            return if running { Ok(()) } else { d.action(TUNNEL, "start").await };
        }
        if let Err(e) = d.pull(IMAGE, |_| ()).await
            && d.image_id(IMAGE).await?.is_none()
        {
            return Err(format!("Couldn't download the tunnel: {e}"));
        }
        if here.is_some() {
            d.remove(TUNNEL).await?;
        }
        let mut command = vec!["tunnel".to_string(), "--no-autoupdate".into(), "--protocol".into(), "http2".into()];
        let mut env = vec![];
        if wanted.token.is_empty() {
            command.extend(["--url".into(), format!("http://{}", target(app))]);
        } else {
            command.push("run".into());
            env.push(format!("TUNNEL_TOKEN={}", wanted.token));
        }
        let spec = json!({
            "Image": IMAGE, "Cmd": command, "Env": env, "Labels": {LABEL: purpose},
            "HostConfig": {
                "NetworkMode": "container:pihole", "ReadonlyRootfs": true, "CapDrop": ["ALL"], "SecurityOpt": ["no-new-privileges:true"],
                "RestartPolicy": {"Name": "unless-stopped"}, "Memory": 256 << 20,
                "LogConfig": {"Type": "json-file", "Config": {"max-size": "1m", "max-file": "1"}}
            }
        });
        d.create(TUNNEL, &spec).await?;
        d.action(TUNNEL, "start").await
    }

    pub async fn show(&self, app: &App) -> Result<Value, String> {
        let Wanted { on, token } = self.wanted.borrow().clone();
        let mut said = Said::default();
        let container = if on { app.docker.find(TUNNEL).await? } else { None };
        if let Some(c) = container.filter(|c| c["Config"]["Labels"][LABEL].is_string()) {
            let started = c["State"]["StartedAt"].as_str().unwrap_or("");
            said = read(&app.docker.logs(TUNNEL).await?, started, port(app));
        }
        if token.is_empty() && now() < said.at + PUBLISHING {
            (said.connected, said.address) = (false, None);
        }
        if said.connected && said.address.is_none() && !token.is_empty() {
            said.problem = Some(format!("The tunnel works, but no address in it points to http://{} yet", target(app)));
        }
        let problem = self.error.borrow().clone().or(said.problem);
        Ok(json!({
            "on": on, "own": !token.is_empty(), "connected": said.connected, "address": said.address,
            "problem": problem, "target": target(app), "password": !app.auth.is_open()
        }))
    }
}

/// Where Pi-hole's network finds the dashboard.
fn target(app: &App) -> String {
    let ip = if app.cfg.machine_ip.is_empty() { &app.cfg.web_ip } else { &app.cfg.machine_ip };
    format!("{ip}:{}", port(app))
}

fn port(app: &App) -> &str {
    app.cfg.listen.rsplit(':').next().unwrap_or("8088")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_token_in_a_command() {
        let real = BASE64_STANDARD.encode(r#"{"a":"account","t":"tunnel","s":"c2VjcmV0"}"#);
        for text in [
            real.clone(),
            format!("sudo cloudflared service install {real}\n"),
            format!("docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token {real}"),
            format!("cloudflared tunnel run --token={real}"),
            format!("\"{real}\""),
        ] {
            assert_eq!(token(&text).as_deref(), Some(real.as_str()), "{text}");
        }
        assert!(token("eyJhIjoxfQ==").is_none() && token("").is_none() && token("hello there").is_none());
    }

    #[test]
    fn understands_the_log() {
        let start = "2026-12-28T10:00:00.5Z";
        let quick = "2026-12-27T10:00:01.1Z x INF |  https://old-one.trycloudflare.com  |\n\
            2026-12-28T10:00:01.1Z x INF |  https://some-new-words.trycloudflare.com  |\n\
            2026-12-28T10:00:02.1Z x INF Registered tunnel connection connIndex=0\n";
        assert_eq!(
            read(quick, start, "8088"),
            Said { address: Some("https://some-new-words.trycloudflare.com".into()), connected: true, at: 1798452002, problem: None }
        );
        let own = r#"2026-12-28T10:00:02.1Z x INF Registered tunnel connection connIndex=0
2026-12-28T10:00:03.1Z x INF Updated to new configuration config="{\"ingress\":[{\"hostname\":\"tv.example.com\",\"service\":\"http://localhost:80\"},{\"hostname\":\"home.example.com\",\"service\":\"http://localhost:8088\"},{\"service\":\"http_status:404\"}]}" version=3"#;
        assert_eq!(read(own, start, "8088").address.as_deref(), Some("https://home.example.com"));
        assert_eq!(read(own, start, "9000").address, None);
        let bad = "2026-12-28T10:00:02.1Z x ERR Register tunnel error from server side error=\"Unauthorized: Invalid tunnel secret\"";
        assert!(read(bad, start, "8088").problem.unwrap().contains("token"));
        let many = "2026-12-28T10:00:02.1Z quick tunnel provisioning failed with status 429";
        assert!(read(many, start, "8088").problem.unwrap().contains("quick links"));
    }
}
