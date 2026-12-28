//! Watches the gateway in the background: data usage, and things worth telling about.
use crate::{
    app::App,
    clash::now,
    state::{VPN, node_name, write_atomic},
    status::Status,
    usage::Usage,
};
use gateway_runtime::{join, sleep};
use jiff::Zoned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet, VecDeque},
    fs,
    path::PathBuf,
    time::Duration,
};

const KEEP: usize = 300;
const SAMPLE: Duration = Duration::from_secs(1);
/// In samples.
const SAVE_EVERY: u64 = 300;

#[derive(Clone, Serialize, Deserialize)]
pub struct Event {
    pub time: u64,
    pub ok: Option<bool>,
    pub text: String,
}

pub struct Monitor {
    dir: PathBuf,
    pub usage: RefCell<Usage>,
    pub events: RefCell<VecDeque<Event>>,
    /// Hardware addresses met before. None until the first look, which isn't news.
    known: RefCell<Option<BTreeSet<String>>>,
    status: RefCell<BTreeMap<String, bool>>,
    exit: RefCell<String>,
    pub internet: Status,
}

fn read<T: for<'a> Deserialize<'a>>(path: PathBuf) -> Option<T> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

impl Monitor {
    pub fn new(dir: PathBuf) -> Self {
        let internet = Status::default();
        internet.load(read(dir.join("response-times.json")).unwrap_or_default());
        Monitor {
            internet,
            usage: RefCell::new(read(dir.join("usage.json")).unwrap_or_default()),
            events: RefCell::new(read(dir.join("events.json")).unwrap_or_default()),
            known: RefCell::new(read(dir.join("known-devices.json"))),
            status: RefCell::default(),
            exit: RefCell::default(),
            dir,
        }
    }

    fn write<T: Serialize>(&self, file: &str, value: &T) {
        let bytes = serde_json::to_vec(value).unwrap_or_default();
        if let Err(e) = write_atomic(&self.dir.join(file), &bytes) {
            eprintln!("[dashboard] {file}: {e}");
        }
    }

    pub fn save(&self, keep_days: i64) {
        self.usage.borrow_mut().trim(&Zoned::now(), keep_days);
        self.write("usage.json", &*self.usage.borrow());
        self.write("response-times.json", &self.internet.usual_times());
    }

    pub fn note(&self, ok: Option<bool>, text: String) {
        let mut events = self.events.borrow_mut();
        events.push_front(Event { time: now(), ok, text });
        events.truncate(KEEP);
        self.write("events.json", &*events);
    }

    fn turned(&self, name: &str, up: bool, words: [&str; 2]) {
        let before = self.status.borrow_mut().insert(name.to_string(), up);
        if before.is_some_and(|b| b != up) {
            self.note(Some(up), format!("{name} {}", words[usize::from(up)]));
        }
    }

    async fn health(&self, app: &App) {
        let (proxies, containers) = join(app.clash.get(&["proxies"]), app.docker.status()).await;
        for c in containers.as_array().into_iter().flatten() {
            if let Some(state) = c["state"].as_str().filter(|s| *s != "unknown") {
                self.turned(if c["name"] == "clash" { "Clash" } else { "Pi-hole" }, state == "running", ["stopped", "started"]);
            }
        }
        let Ok(proxies) = proxies else { return };
        for name in app.state().nodes.iter().map(node_name) {
            if let Some(alive) = proxies["proxies"][name]["alive"].as_bool() {
                self.turned(name, alive, ["is down", "is back up"]);
            }
        }
        let exit = proxies["proxies"][VPN]["now"].as_str().unwrap_or("");
        // A group can use a group.
        let mut node = exit;
        while let Some(next) = proxies["proxies"][node]["now"].as_str().filter(|n| !n.is_empty() && *n != node) {
            node = next;
        }
        let ms = proxies["proxies"][node]["history"].as_array().and_then(|h| h.last()?["delay"].as_u64());
        if let Some(ms) = ms {
            self.internet.answered(Some(ms).filter(|ms| *ms > 0));
        }
        let reason = self.internet.culprit().map(|c| {
            let name = app.state().devices.get(&c.ip).map(|d| d.name.clone()).filter(|n| !n.is_empty()).unwrap_or(c.ip);
            format!("{name} was {} {}", if c.upload { "uploading to" } else { "downloading from" }, c.service)
        });
        if let Some(text) = self.internet.follow(self.internet.slow() || self.internet.silent(), reason.unwrap_or_default(), now()) {
            self.note(None, text);
        }
        let before = self.exit.replace(exit.into());
        if !before.is_empty() && !exit.is_empty() && before != exit {
            self.note(None, format!("VPN switched from {before} to {exit}"));
        }
    }

    async fn new_devices(&self, app: &App) {
        let query = [("max_devices", "500"), ("max_addresses", "1")];
        let Ok(found) = app.pihole.call("GET", &["network", "devices"], &query, None).await else { return };
        let list: Vec<&Value> = found["devices"].as_array().into_iter().flatten().filter(|d| is_mac(&d["hwaddr"])).collect();
        let mac = |d: &Value| d["hwaddr"].as_str().unwrap_or("").to_lowercase();
        let mut known = self.known.borrow_mut();
        let first = known.is_none();
        let known = known.get_or_insert_default();
        let fresh: Vec<_> = list.into_iter().filter(|d| known.insert(mac(d))).collect();
        if !first {
            for d in &fresh {
                let ip = &d["ips"][0];
                let name = [&ip["name"], &d["macVendor"], &d["hwaddr"]].into_iter().find_map(|n| n.as_str().filter(|n| !n.is_empty()));
                self.note(None, format!("New device: {} ({})", name.unwrap_or("unnamed"), ip["ip"].as_str().unwrap_or("no address")));
            }
        }
        if first || !fresh.is_empty() {
            self.write("known-devices.json", known);
        }
    }

    pub async fn run(&self, app: &App) {
        let mut tick = 0u64;
        loop {
            if let Ok(connections) = app.clash.get(&["connections"]).await {
                self.usage.borrow_mut().record(&connections, &Zoned::now());
                self.internet.record(&connections);
            }
            if tick.is_multiple_of(15) {
                self.health(app).await;
            }
            if tick.is_multiple_of(60) {
                self.new_devices(app).await;
            }
            if tick.is_multiple_of(SAVE_EVERY) {
                self.save(app.state().history_days.into());
            }
            tick += 1;
            sleep(SAMPLE).await;
        }
    }
}

/// Pi-hole lists addresses it has no hardware address for as `ip-…`.
fn is_mac(v: &Value) -> bool {
    v.as_str().is_some_and(|m| m.len() == 17 && m != "00:00:00:00:00:00")
}
