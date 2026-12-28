//! Makes the Clash and Pi-hole containers from their official images, and swaps them for newer ones.
use crate::{app::App, builder::SPEED_PORT, docker::Docker, lines::GUARD, state::write_atomic};
use gateway_runtime::{Either, join, race, sleep, sync::Mutex};
use serde_json::{Value, json};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    fs,
    path::PathBuf,
    time::Duration,
};

pub const CLASH_IMAGE: &str = "metacubex/mihomo:latest";
const PIHOLE_IMAGE: &str = "pihole/pihole:latest";
const DOWNLOAD: &str = "download";
const STARTED: &str = "started";
const READY: &str = "ready";
const START_CLASH: &str = include_str!("start-clash.sh");
const START_PIHOLE: &str = "ip route replace default via $GATEWAY_IP dev eth0; exec start.sh";
/// The devices' network, when they have a card of their own.
const HOME_NETWORK: &str = "gateway-home";
/// What a container was made with, where a change means making it again.
const FIXED: [&str; 4] = ["GATEWAY_IP=", "PIHOLE_IP=", "DASHBOARD_IP=", "LINE_IP="];
const REACHABLE: &str = r#"if [ -n "$DEVICES" ]; then
ip link set $DEVICES up
ip -o link show gateway-home 2>/dev/null | grep -q "gateway-home@$DEVICES:" || { ip link del gateway-home 2>/dev/null; ip link add gateway-home link $DEVICES type macvlan mode bridge; }
ip link set gateway-home up
ip addr show dev gateway-home | grep -q " $INNER/24" || { ip -4 addr flush dev gateway-home; ip addr add $INNER/24 dev gateway-home; }
[ "$CARD" != "$DEVICES" ] || { ip addr del $WEB/24 dev $CARD 2>/dev/null; WEB=; }
else ip link del gateway-home 2>/dev/null; fi
if [ -n "$WEB" ] && ! ip addr show dev $CARD | grep -q " $WEB/"; then ip link set $CARD up; ip addr add $WEB/$SIZE dev $CARD; fi
if [ -n "$DEVICES" ]; then
[ ! -e /sys/class/net/macvlan-clash ] || ip route replace $LINE/32 dev macvlan-clash metric 10; exit 0; fi
[ ! -e /sys/class/net/macvlan-clash ] || ip route replace $CLASH/32 dev macvlan-clash metric 10
[ ! -e /sys/class/net/macvlan-pihole ] || ip route replace $PIHOLE/32 dev macvlan-pihole metric 10; true"#;
/// A download without any progress for this long has failed.
const STUCK: Duration = Duration::from_secs(30);

#[derive(Clone, Default)]
struct Task {
    text: String,
    percent: Option<u64>,
    busy: bool,
    failed: bool,
}

#[derive(Default)]
pub struct Engine {
    tasks: RefCell<BTreeMap<String, Task>>,
    /// One container at a time.
    working: Mutex<()>,
}

fn title(name: &str) -> &'static str {
    if name == "clash" { "Clash" } else { "Pi-hole" }
}

fn image(name: &str) -> &'static str {
    if name == "clash" { CLASH_IMAGE } else { PIHOLE_IMAGE }
}

fn version(container: &Value) -> &str {
    container["Config"]["Labels"]["org.opencontainers.image.version"].as_str().unwrap_or("a new version")
}

impl Engine {
    fn say(&self, name: &str, text: &str, percent: Option<u64>) {
        self.tasks.borrow_mut().insert(name.into(), Task { text: text.into(), percent, busy: true, failed: false });
    }

    fn end(&self, name: &str, text: &str, failed: bool) {
        self.tasks.borrow_mut().insert(name.into(), Task { text: text.into(), percent: None, busy: false, failed });
    }

    pub fn busy(&self, name: &str) -> bool {
        self.tasks.borrow().get(name).is_some_and(|t| t.busy)
    }

    /// What is going on with each container, for the page that lists them.
    pub fn describe(&self, containers: &mut Value) {
        let tasks = self.tasks.borrow();
        for c in containers.as_array_mut().into_iter().flatten() {
            if let Some(t) = c["name"].as_str().and_then(|n| tasks.get(n)) {
                c["task"] = json!({"text": t.text, "percent": t.percent, "busy": t.busy, "failed": t.failed});
            }
        }
    }

    /// Keep both containers there, once someone asked for them.
    pub async fn run(&self, app: &App) {
        if !marker(app).exists() {
            let there = join(app.docker.find("clash"), app.docker.find("pihole")).await;
            if matches!(there, (Ok(Some(_)), Ok(Some(_)))) {
                mark(app, READY);
            }
        }
        let mut reachable = false;
        loop {
            let step = fs::read_to_string(marker(app)).unwrap_or_default();
            if step != STARTED && step != READY {
                let failed = step == DOWNLOAD && !self.fetch(app).await;
                sleep(Duration::from_millis(if failed { 10_000 } else { 500 })).await;
                continue;
            }
            if !reachable {
                reachable = self.be_reachable(app).await;
            }
            let mut missing = false;
            if let Err(e) = self.home_network(app).await {
                eprintln!("[dashboard] home network: {e}");
                for name in ["clash", "pihole"] {
                    self.end(name, &e, true);
                }
                sleep(Duration::from_secs(10)).await;
                continue;
            }
            for name in ["clash", "pihole"] {
                let _g = self.working.lock().await;
                if let Err(e) = self.ensure(app, name).await {
                    eprintln!("[dashboard] {}: {e}", title(name));
                    self.end(name, &e, true);
                    missing = true;
                }
            }
            if !missing && !ready(app) {
                mark(app, READY);
            }
            if !missing && let Err(e) = self.leave_home_network(app).await {
                eprintln!("[dashboard] home network: {e}");
            }
            sleep(Duration::from_secs(10)).await;
        }
    }

    /// Both images, before anyone is asked how to set them up.
    async fn fetch(&self, app: &App) -> bool {
        let mut all = true;
        for name in ["clash", "pihole"] {
            let result = match app.docker.image_id(image(name)).await {
                Ok(Some(_)) => Ok(()),
                Ok(None) => self.download(app, name).await,
                Err(e) => Err(e),
            };
            match result {
                Ok(()) => drop(self.tasks.borrow_mut().remove(name)),
                Err(e) => {
                    eprintln!("[dashboard] {e}");
                    self.end(name, &e, true);
                    all = false;
                }
            }
        }
        all
    }

    pub fn installed(&self, app: &App) -> bool {
        step(app) == "ready"
    }

    /// The dashboard's own address, and the machine's way to the two containers. Both are gone after a restart of the machine.
    async fn be_reachable(&self, app: &App) -> bool {
        let c = &app.cfg;
        let web = if c.web_ip == c.outer_ip { "" } else { &c.web_ip };
        let (devices, inner, line) = c.home.as_ref().map_or(("", "", ""), |h| (&h.card, &h.inner, &h.line));
        // On a card without a router the machine has no other address, so this one brings its network along.
        let size = if c.web_card == c.card { "32" } else { "24" };
        let env = [
            ("WEB", web),
            ("CARD", &c.web_card),
            ("SIZE", size),
            ("CLASH", &c.clash_ip),
            ("PIHOLE", &c.pihole_ip),
            ("DEVICES", devices),
            ("INNER", inner),
            ("LINE", line),
        ]
        .map(|(k, v)| format!("{k}={v}"));
        app.docker.with_host_tools(REACHABLE, &env).await.inspect_err(|e| eprintln!("[dashboard] addresses: {e}")).is_ok()
    }

    /// The network on the devices' card. Another card or range means a new one, which both containers have to leave first.
    async fn home_network(&self, app: &App) -> Result<(), String> {
        let (c, d) = (&app.cfg, &app.docker);
        let Some(home) = &c.home else { return Ok(()) };
        if let Some(here) = d.network(HOME_NETWORK).await? {
            let range = &here["IPAM"]["Config"][0];
            if here["Options"]["parent"] == home.card && range["Subnet"] == c.lan_subnet && range["Gateway"] == home.inner {
                return Ok(());
            }
            let _g = self.working.lock().await;
            for name in ["clash", "pihole"] {
                if d.find(name).await?.is_some_and(|c| !c["NetworkSettings"]["Networks"][HOME_NETWORK].is_null()) {
                    self.say(name, "Moving", None);
                    d.remove(name).await?;
                }
            }
            d.drop_network(HOME_NETWORK).await?;
        }
        // The machine's address stands in as the router, so that Docker gives it to nobody else.
        d.create_line(HOME_NETWORK, &home.card, &c.lan_subnet, &home.inner).await
    }

    /// Once the devices are back at the router.
    async fn leave_home_network(&self, app: &App) -> Result<(), String> {
        if app.cfg.home.is_none() && app.docker.network(HOME_NETWORK).await?.is_some() {
            app.docker.drop_network(HOME_NETWORK).await?;
        }
        Ok(())
    }

    /// Whether a container is where it should be, and knows where the others are.
    async fn in_place(&self, app: &App, name: &str, here: &Value) -> Result<bool, String> {
        let c = &app.cfg;
        let ip = if name == "clash" { &c.clash_ip } else { &c.pihole_ip };
        let networks = &here["NetworkSettings"]["Networks"];
        let at = |network: &str| networks[network]["IPAMConfig"]["IPv4Address"].as_str();
        let there = match &c.home {
            Some(home) => at(HOME_NETWORK) == Some(ip) && (name != "clash" || at(&c.clash_network) == Some(&home.line)),
            None => {
                let had: Vec<_> =
                    networks.as_object().into_iter().flatten().filter_map(|(_, n)| n["IPAMConfig"]["IPv4Address"].as_str()).collect();
                networks[HOME_NETWORK].is_null() && (had.is_empty() || had.contains(&ip.as_str()))
            }
        };
        let wanted = spec(app, name).await?;
        let list = |v: &Value| v.as_array().into_iter().flatten().filter_map(|e| e.as_str().map(String::from)).collect::<Vec<_>>();
        let (want, have) = (list(&wanted["Env"]), list(&here["Config"]["Env"]));
        let value = |all: &[String], key: &str| all.iter().find_map(|e| e.strip_prefix(key).map(String::from));
        let same = FIXED.iter().all(|key| match value(&have, key) {
            Some(had) => value(&want, key).is_none_or(|w| w == had),
            None => true,
        });
        Ok(there && same)
    }

    /// Make a container, with Clash's second foot at the router.
    async fn make(&self, app: &App, name: &str) -> Result<(), String> {
        app.docker.create(name, &spec(app, name).await?).await?;
        match &app.cfg.home {
            Some(home) if name == "clash" => app.docker.join_clash(&app.cfg.clash_network, &home.line).await,
            _ => Ok(()),
        }
    }

    async fn ensure(&self, app: &App, name: &str) -> Result<(), String> {
        let d = &app.docker;
        let old = format!("{name}-old");
        let here = d.find(name).await?;
        if let Some(before) = d.find(&old).await? {
            // The dashboard stopped in the middle of an update.
            if here.as_ref().is_some_and(|c| c["State"]["Running"] == true) {
                return d.remove(&old).await;
            }
            if here.is_some() {
                d.remove(name).await?;
            }
            d.rename(&old, name).await?;
            return if before["State"]["Running"] == true { Ok(()) } else { d.action(name, "start").await };
        }
        if let Some(here) = here {
            if self.in_place(app, name, &here).await? {
                return Ok(());
            }
            let ip = if name == "clash" { &app.cfg.clash_ip } else { &app.cfg.pihole_ip };
            self.say(name, &format!("Moving to {ip}"), None);
            d.remove(name).await?;
        }
        println!("[dashboard] installing {}", title(name));
        if d.image_id(image(name)).await?.is_none() {
            self.download(app, name).await?;
        }
        self.say(name, "Starting", None);
        if name == "clash" {
            app.prepare_clash().await?;
        }
        let started = async {
            self.make(app, name).await?;
            d.action(name, "start").await
        };
        if let Err(e) = started.await {
            // Leaves nothing behind that looks installed.
            d.remove(name).await?;
            let ip = if name == "clash" { &app.cfg.clash_ip } else { &app.cfg.pihole_ip };
            return Err(if e.contains("Address already in use") { format!("{ip} is already taken") } else { e });
        }
        println!("[dashboard] {} is installed", title(name));
        self.tasks.borrow_mut().remove(name);
        Ok(())
    }

    pub async fn update(&self, app: &App, name: &str) {
        self.say(name, "Waiting", None);
        let _g = self.working.lock().await;
        match self.replace(app, name).await {
            Ok(None) => self.end(name, "Already the newest version", false),
            Ok(Some(version)) => {
                self.end(name, "Updated", false);
                app.monitor.note(Some(true), format!("{} was updated to {version}", title(name)));
            }
            Err(e) => {
                eprintln!("[dashboard] updating {}: {e}", title(name));
                self.end(name, &e, true);
            }
        }
    }

    /// The new version, unless there is none.
    async fn replace(&self, app: &App, name: &str) -> Result<Option<String>, String> {
        let d = &app.docker;
        self.download(app, name).await?;
        let running = d.inspect(name).await?;
        let used = running["Image"].as_str().unwrap_or_default().to_string();
        if d.image_id(image(name)).await?.as_deref() == Some(&used) {
            return Ok(None);
        }
        self.say(name, "Replacing", None);
        // Nothing else may talk to a container that comes and goes.
        let _change = app.change.lock().await;
        let was_online = name == "clash" && app.online(&app.state()).await;
        let old = format!("{name}-old");
        d.rename(name, &old).await?;
        let swapped = async {
            self.make(app, name).await?;
            d.stop(&old).await?;
            d.action(name, "start").await?;
            self.say(name, "Checking", None);
            self.answers(app, name, was_online).await
        }
        .await;
        if let Err(e) = swapped {
            let _ = d.remove(name).await;
            d.rename(&old, name).await?;
            d.action(name, "start").await?;
            return Err(format!("Went back to the old version. {e}"));
        }
        d.remove(&old).await?;
        d.drop_image(&used).await;
        Ok(Some(version(&d.inspect(name).await?).to_string()))
    }

    async fn answers(&self, app: &App, name: &str, was_online: bool) -> Result<(), String> {
        for _ in 0..90 {
            sleep(Duration::from_secs(1)).await;
            let up = match name {
                "clash" => app.clash.get(&["version"]).await.is_ok() && (!was_online || app.online(&app.state()).await),
                _ => app.pihole.hosts().await.is_ok(),
            };
            if up {
                return Ok(());
            }
        }
        Err(format!("The new {} didn't work", title(name)))
    }

    /// Docker runs on the machine itself, so this uses its main network card and never Clash.
    async fn download(&self, app: &App, name: &str) -> Result<(), String> {
        let text = &format!("Downloading over {}", app.cfg.card);
        self.say(name, text, None);
        let moved = Cell::new(true);
        let layers: RefCell<BTreeMap<String, u64>> = RefCell::default();
        let progress = |line: &Value| {
            moved.set(true);
            let (Some(id), Some(status)) = (line["id"].as_str(), line["status"].as_str()) else { return };
            // Docker finds out the size of a layer only when it gets to it, so every layer counts the same.
            let part = match status {
                "Pulling fs layer" => 0,
                "Downloading" => {
                    let number = |key: &str| line["progressDetail"][key].as_u64().unwrap_or(0);
                    number("current") * 100 / number("total").max(1)
                }
                "Download complete" | "Already exists" | "Pull complete" => 100,
                _ => return,
            };
            let mut layers = layers.borrow_mut();
            layers.insert(id.into(), part);
            self.say(name, text, Some(layers.values().sum::<u64>() / layers.len() as u64));
        };
        let stuck = async {
            while moved.replace(false) {
                sleep(STUCK).await;
            }
        };
        match race(app.docker.pull(image(name), progress), stuck).await {
            Either::Left(Ok(())) => Ok(()),
            Either::Left(Err(e)) => Err(format!("Couldn't download {}: {e}", title(name))),
            Either::Right(()) => Err(format!("Couldn't download {}: Docker's servers don't answer", title(name))),
        }
    }
}

fn marker(app: &App) -> PathBuf {
    app.cfg.data_dir.join("installed")
}

fn mark(app: &App, text: &str) {
    if let Err(e) = write_atomic(&marker(app), text.as_bytes()) {
        eprintln!("[dashboard] couldn't save how far the installation is: {e}");
    }
}

/// Both containers have been installed at some point.
pub fn ready(app: &App) -> bool {
    fs::read_to_string(marker(app)).is_ok_and(|t| t == READY)
}

/// How far the installation is: `new`, `download`, `started` or `ready`.
pub fn step(app: &App) -> String {
    fs::read_to_string(marker(app)).ok().filter(|s| !s.is_empty()).unwrap_or("new".into())
}

pub async fn downloaded(app: &App, name: &str) -> bool {
    matches!(app.docker.image_id(image(name)).await, Ok(Some(_)))
}

pub fn download(app: &App) {
    mark(app, DOWNLOAD);
}

pub fn start(app: &App) {
    mark(app, STARTED);
}

/// Where a folder of this container is on the machine.
pub async fn outside(docker: &Docker, inside: &std::path::Path) -> Result<String, String> {
    let me = docker.find("gateway-dashboard").await?.ok_or("The dashboard's own container isn't called gateway-dashboard")?;
    let mounts = me["Mounts"].as_array().cloned().unwrap_or_default();
    let mount = mounts.iter().find(|m| m["Destination"].as_str().is_some_and(|d| inside == std::path::Path::new(d)));
    mount.and_then(|m| m["Source"].as_str()).map(String::from).ok_or(format!("{} isn't mounted", inside.display()))
}

async fn spec(app: &App, name: &str) -> Result<Value, String> {
    let c = &app.cfg;
    let zone = format!("TZ={}", std::env::var("TZ").unwrap_or("UTC".into()));
    let (network, ip) = if name == "clash" { (&c.clash_network, &c.clash_ip) } else { (&c.pihole_network, &c.pihole_ip) };
    let network = if c.home.is_some() { HOME_NETWORK } else { network };
    let mut spec = if name == "clash" {
        let config = outside(&app.docker, &c.clash_dir).await?;
        json!({
            "Entrypoint": ["sh", "-c", START_CLASH.replace("  @GUARD@", GUARD)],
            "Env": [
                zone, format!("GATEWAY_IP={}", c.lan_gateway), format!("CLASH_IP={ip}"), format!("PIHOLE_IP={}", c.pihole_ip),
                format!("DASHBOARD_IP={}", c.machine_ip), format!("LINE_IP={}", c.home.as_ref().map_or("", |h| &h.line)),
                format!("PRIVATE_PORTS={} {SPEED_PORT}", c.clash_port)
            ],
            "Healthcheck": {
                "Test": ["CMD-SHELL", format!(
                    "wget -q --spider --header=\"Authorization: Bearer $(cat /root/.config/mihomo/secret)\" http://{ip}:{}/version", c.clash_port
                )],
                "Interval": 30_000_000_000u64, "Timeout": 5_000_000_000u64, "Retries": 3, "StartPeriod": 30_000_000_000u64
            },
            "HostConfig": {
                "Binds": [format!("{config}:/root/.config/mihomo")],
                "Devices": [{"PathOnHost": "/dev/net/tun", "PathInContainer": "/dev/net/tun", "CgroupPermissions": "rwm"}],
                "CapDrop": ["ALL"], "CapAdd": ["NET_ADMIN", "NET_BIND_SERVICE", "SYS_PTRACE"],
                "Ulimits": [{"Name": "nofile", "Soft": 1_000_000, "Hard": 1_000_000}],
                "Sysctls": {"net.ipv4.ip_forward": "1", "net.ipv4.conf.all.forwarding": "1"}
            }
        })
    } else {
        json!({
            "Entrypoint": ["sh", "-c", START_PIHOLE],
            "Env": [
                zone,
                // Through Clash, so block lists download over the VPN like everything else.
                format!("GATEWAY_IP={}", c.clash_ip),
                // DNS, DHCP and the password are set by the dashboard. Values set here would be locked.
                "FTLCONF_misc_etc_hosts=false",
                // No web interface: the dashboard uses the API.
                "FTLCONF_webserver_paths_webroot=/var/empty"
            ],
            "HostConfig": {"Binds": [format!("{}:/etc/pihole", c.pihole_volume)], "CapAdd": ["NET_ADMIN"]}
        })
    };
    spec["Image"] = json!(image(name));
    spec["Hostname"] = json!(name);
    spec["HostConfig"]["RestartPolicy"] = json!({"Name": "unless-stopped"});
    spec["HostConfig"]["NetworkMode"] = json!(network);
    spec["HostConfig"]["LogConfig"] = json!({"Type": "json-file", "Config": {"max-size": "10m", "max-file": "3"}});
    spec["NetworkingConfig"] = json!({"EndpointsConfig": {network: {"IPAMConfig": {"IPv4Address": ip}}}});
    Ok(spec)
}
