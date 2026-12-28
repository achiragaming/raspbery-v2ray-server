//! Ties the parts together: saving, applying, rolling back, and keeping Pi-hole and Clash in step.
use crate::{
    Config,
    auth::{Auth, random_token},
    builder,
    clash::Clash,
    docker::Docker,
    engine::{self, Engine},
    exit::Exit,
    lines::Lines,
    monitor::Monitor,
    pihole::{BAD_PASSWORD, Pihole},
    servers::Servers,
    state::{self, Clock, State, write_atomic},
    tunnel::Tunnel,
    updates::Updates,
};
use gateway_runtime::{
    sleep,
    sync::{Mutex, Notify},
};
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    fs,
    path::Path,
    rc::Rc,
    time::Duration,
};

/// Clash's password, next to its config so that Clash's own scripts find it too.
const SECRET: &str = "secret";

const GEO: [&str; 2] = ["GeoSite.dat", "geoip.metadb"];

pub type Hosts = BTreeMap<String, String>;

pub struct App {
    pub cfg: Config,
    pub auth: Auth,
    pub clash: Clash,
    pub pihole: Pihole,
    pub docker: Docker,
    pub engine: Engine,
    pub monitor: Monitor,
    pub exit: Exit,
    pub lines: Lines,
    pub servers: Servers,
    pub tunnel: Tunnel,
    pub updates: Updates,
    state: RefCell<Rc<State>>,
    hosts: RefCell<Rc<Hosts>>,
    /// Where Clash sends each device right now.
    routes: RefCell<BTreeMap<String, String>>,
    pub sync_error: RefCell<Option<String>>,
    pub gravity: RefCell<String>,
    /// Ends this process, for Docker to start it again.
    pub restart: Notify,
    /// Held for a whole change, so two changes can't overwrite each other.
    pub change: Mutex<()>,
}

impl App {
    pub fn new(cfg: Config) -> Result<App, String> {
        fs::create_dir_all(&cfg.data_dir).map_err(|e| format!("{}: {e}", cfg.data_dir.display()))?;
        let st = match state::load(&cfg.data_dir)? {
            Some(s) => s,
            None => {
                let s = State::import(&builder::load_profiles(&cfg.profiles_dir)?, &cfg);
                s.validate(&cfg)?;
                state::save(&cfg.data_dir, &s)?;
                println!("[dashboard] imported {} node(s) and {} rule(s) from your existing files", s.nodes.len(), s.rules.len());
                s
            }
        };
        let hosts = fs::read(cfg.data_dir.join("hosts.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let pw_file = cfg.data_dir.join("pihole-password");
        let password = match fs::read_to_string(&pw_file) {
            Ok(p) => p,
            Err(_) => {
                let p = if cfg.pihole_password.is_empty() { random_token(12) } else { cfg.pihole_password.clone() };
                write_atomic(&pw_file, p.as_bytes()).map_err(|e| e.to_string())?;
                p
            }
        };
        Ok(App {
            auth: Auth::new(cfg.data_dir.join("login"))?,
            clash: Clash::new(&cfg, fs::read_to_string(cfg.clash_dir.join(SECRET)).unwrap_or(cfg.clash_secret.clone())),
            pihole: Pihole::new(&cfg, password),
            docker: Docker::new(&cfg.docker_socket),
            engine: Engine::default(),
            monitor: Monitor::new(cfg.data_dir.clone()),
            exit: Exit::default(),
            lines: Lines::default(),
            servers: Servers::new(cfg.data_dir.join("servers.json")),
            tunnel: Tunnel::new(cfg.data_dir.join("tunnel")),
            updates: Updates::default(),
            routes: RefCell::new(st.at(Clock::now()).device_routes()),
            state: RefCell::new(Rc::new(st)),
            hosts: RefCell::new(Rc::new(hosts)),
            sync_error: RefCell::default(),
            gravity: RefCell::default(),
            restart: Notify::default(),
            change: Mutex::default(),
            cfg,
        })
    }

    pub fn state(&self) -> Rc<State> {
        self.state.borrow().clone()
    }

    pub fn hosts(&self) -> Rc<Hosts> {
        self.hosts.borrow().clone()
    }

    fn render(&self, s: &State, hosts: &Hosts) -> Result<String, String> {
        let profile = builder::load_profiles(&self.cfg.profiles_dir)?;
        let mut config = builder::build(&profile, s, hosts, &self.cfg, &self.lines.ready());
        self.servers.pin(&mut config);
        config["secret"] = self.clash.secret.borrow().as_str().into();
        serde_yaml_ng::to_string(&config).map_err(|e| e.to_string())
    }

    pub async fn online(&self, s: &State) -> bool {
        for n in s.vpn_members() {
            if self.clash.delay(n, &s.clash.health_url, 6000).await.is_ok() {
                return true;
            }
        }
        false
    }

    fn on_disk(&self) -> Option<String> {
        fs::read_to_string(self.cfg.clash_dir.join("config.yaml")).ok()
    }

    /// Clash checks the config, then we check the VPN still works. If not, the old config goes back.
    async fn push(&self, new: &State, hosts: &Hosts) -> Result<(), String> {
        let new = &new.at(Clock::now());
        let yaml = self.render(new, hosts)?;
        let old_yaml = self.on_disk();
        if old_yaml.as_deref() == Some(yaml.as_str()) {
            return Ok(());
        }
        let was_online = self.online(&self.state()).await;
        self.clash.load(&yaml).await.map_err(|e| format!("Nothing was changed. {e}"))?;
        if was_online
            && !self.online(new).await
            && !self.online(new).await
            && let Some(o) = old_yaml
        {
            self.clash.load(&o).await.map_err(|e| format!("No node worked, and undoing it failed: {e}. Restart Clash"))?;
            return Err("Undone: no VPN node worked with the new settings".into());
        }
        let io = |e: std::io::Error| format!("It's live, but couldn't be saved: {e}");
        write_atomic(&self.cfg.clash_dir.join("config.yaml"), yaml.as_bytes()).map_err(io)?;
        // Tells Clash's entrypoint to boot this file rather than build its own.
        write_atomic(&self.cfg.clash_dir.join("dashboard-managed"), b"1\n").map_err(io)?;
        self.move_devices(new.device_routes()).await;
        Ok(())
    }

    /// Open connections stay on their old route, so close those of devices that got another one.
    async fn move_devices(&self, new: BTreeMap<String, String>) {
        let old = self.routes.replace(new.clone());
        let ips: BTreeSet<_> = old.keys().chain(new.keys()).collect();
        for ip in ips {
            if old.get(ip) != new.get(ip) {
                self.clash.close_connections(Some(ip)).await;
            }
        }
    }

    /// Change settings while there is no Clash yet that could take them.
    pub async fn preset(&self, cfg: &Config, f: impl FnOnce(&mut State) -> Result<(), String>) -> Result<(), String> {
        let _g = self.change.lock().await;
        let mut new = State::clone(&self.state());
        f(&mut new)?;
        new.validate(cfg)?;
        state::save(&self.cfg.data_dir, &new)?;
        *self.state.borrow_mut() = Rc::new(new);
        Ok(())
    }

    /// Every settings change goes through here.
    pub async fn update(&self, f: impl FnOnce(&mut State) -> Result<(), String>) -> Result<Option<String>, String> {
        let _g = self.change.lock().await;
        let old = self.state();
        let mut new = State::clone(&old);
        f(&mut new)?;
        if new == *old {
            return Ok(None);
        }
        new.validate(&self.cfg)?;
        let hosts = self.hosts();
        self.push(&new, &hosts).await?;
        state::save(&self.cfg.data_dir, &new)?;
        let new = Rc::new(new);
        *self.state.borrow_mut() = new.clone();

        let protection = new.protect.on_connections() != old.protect.on_connections();
        if new.default_target != old.default_target || new.config != old.config || protection || new.blocks_more_than(&old) {
            self.clash.close_connections(None).await;
        }
        if new.protect.forget && !old.protect.forget {
            self.monitor.save(&new);
        }
        if (new.pihole != old.pihole || new.devices != old.devices || new.protect != old.protect)
            && let Err(e) = self.follow_pihole(&old, &new).await
        {
            return Ok(Some(format!("Saved, but Pi-hole hasn't taken it yet: {e}")));
        }
        Ok(None)
    }

    async fn follow_pihole(&self, old: &State, new: &State) -> Result<(), String> {
        self.pihole.follow(old, new, &self.cfg).await?;
        if new.protect.rebind != old.protect.rebind { self.set_dns_lines(new.protect.rebind).await } else { Ok(()) }
    }

    /// Whether names on the internet may point at devices at home, and that the machine itself takes no address from Pi-hole.
    async fn set_dns_lines(&self, no_rebind: bool) -> Result<(), String> {
        let own_card = self.cfg.home.as_ref().map(|h| h.mac.as_str()).filter(|mac| !mac.is_empty());
        match self.pihole.own_lines(no_rebind, own_card).await? {
            Some(lines) => self.docker.set_pihole_option("misc.dnsmasq_lines", &lines.to_string()).await,
            None => Ok(()),
        }
    }

    /// Set Pi-hole's password and wait until it works, which takes a moment.
    pub async fn give_password(&self, password: &str) -> Result<Hosts, String> {
        self.docker.set_pihole_password(password).await?;
        for _ in 0..40 {
            sleep(Duration::from_millis(250)).await;
            if let Ok(hosts) = self.pihole.hosts().await {
                return Ok(hosts);
            }
        }
        Err("Pi-hole took the password but isn't accepting it yet".into())
    }

    /// Clash reads its password only when it starts.
    pub async fn set_clash_secret(&self, secret: String) -> Result<(), String> {
        let _g = self.change.lock().await;
        let old = self.clash.secret.replace(secret);
        let result = self.restart_clash().await;
        if result.is_err() {
            *self.clash.secret.borrow_mut() = old;
            self.restart_clash().await?;
        }
        result
    }

    fn keep_clash(&self, yaml: &str, secret: &str) -> Result<(), String> {
        let files = [("config.yaml", yaml.as_bytes()), (SECRET, secret.as_bytes()), ("dashboard-managed", b"1\n")];
        for (name, content) in files {
            write_atomic(&self.cfg.clash_dir.join(name), content).map_err(|e| format!("{name}: {e}"))?;
        }
        Ok(())
    }

    /// What Clash needs before its container starts for the first time.
    pub async fn prepare_clash(&self) -> Result<(), String> {
        let _g = self.change.lock().await;
        let dir = &self.cfg.clash_dir;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        for file in GEO {
            // Part of our image, so rules with countries and services work before anything can be downloaded.
            if !dir.join(file).exists() && Path::new("/geo").join(file).exists() {
                fs::copy(Path::new("/geo").join(file), dir.join(file)).map_err(|e| format!("{file}: {e}"))?;
            }
        }
        if !dir.join(SECRET).exists() {
            *self.clash.secret.borrow_mut() = random_token(16);
        }
        let yaml = self.render(&self.state().at(Clock::now()), &self.hosts())?;
        let secret = self.clash.secret.borrow().clone();
        self.keep_clash(&yaml, &secret)
    }

    /// Restart Clash with the current settings and password.
    async fn restart_clash(&self) -> Result<(), String> {
        let yaml = self.render(&self.state().at(Clock::now()), &self.hosts())?;
        let secret = self.clash.secret.borrow().clone();
        self.keep_clash(&yaml, &secret)?;
        self.docker.action("clash", "restart").await?;
        for _ in 0..60 {
            sleep(Duration::from_millis(500)).await;
            if self.clash.get(&["version"]).await.is_ok() {
                return Ok(());
            }
        }
        Err("Clash didn't come back with the new password".into())
    }

    /// Swap the password from .env for one that only the dashboard knows, once Clash is under control.
    async fn secure_clash(&self) {
        let file = self.cfg.clash_dir.join(SECRET);
        if !file.exists() && self.cfg.clash_dir.join("dashboard-managed").exists() {
            match self.set_clash_secret(random_token(16)).await {
                Ok(()) => println!("[dashboard] set Clash's password"),
                Err(e) => eprintln!("[dashboard] Clash's password: {e}"),
            }
        }
    }

    pub async fn sync(&self) -> Result<(), String> {
        let _g = self.change.lock().await;
        let hosts = match self.pihole.hosts().await {
            Err(e) if e == BAD_PASSWORD => {
                // New or reset Pi-hole: give it the password we manage.
                let password = self.pihole.password.borrow().clone();
                let hosts = self.give_password(&password).await?;
                println!("[dashboard] set Pi-hole's password");
                hosts
            }
            r => r?,
        };
        let st = self.state();
        if let Err(e) = self.lines.sync(&self.docker, &st.lines).await {
            eprintln!("[dashboard] lines: {e}");
        }
        self.servers.follow(&self.clash, &st).await;
        self.push(&st, &hosts).await?;
        if **self.hosts.borrow() != hosts {
            let b = serde_json::to_vec(&hosts).map_err(|e| e.to_string())?;
            write_atomic(&self.cfg.data_dir.join("hosts.json"), &b).map_err(|e| e.to_string())?;
            *self.hosts.borrow_mut() = Rc::new(hosts);
        }
        if st.protect.rebind || self.cfg.home.is_some() {
            self.set_dns_lines(st.protect.rebind).await?;
        }
        if self.pihole.wire(&st, &self.cfg).await? {
            println!("[dashboard] Pi-hole settings updated to point at Clash");
        }
        Ok(())
    }

    pub async fn sync_now(&self) -> Result<(), String> {
        let r = self.sync().await;
        let mut last = self.sync_error.borrow_mut();
        if let Err(e) = &r
            && last.as_ref() != Some(e)
        {
            eprintln!("[dashboard] sync: {e}");
        }
        *last = r.clone().err();
        r
    }

    pub async fn sync_forever(&self) {
        loop {
            if !engine::ready(self) {
                sleep(Duration::from_millis(500)).await;
                continue;
            }
            let synced = self.sync_now().await.is_ok();
            if synced {
                self.secure_clash().await;
            }
            let wait = if synced { 15 } else { 5 };
            sleep(Duration::from_secs(wait)).await;
        }
    }
}
