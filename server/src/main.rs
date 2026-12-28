mod about;
mod api;
mod app;
mod auth;
mod builder;
mod clash;
mod docker;
mod engine;
mod exit;
mod http;
mod lines;
mod links;
mod monitor;
mod newline;
mod pihole;
mod pihole_backups;
mod second;
mod servers;
mod state;
mod status;
mod tunnel;
mod updates;
mod usage;

use std::{
    io::{Read, Write},
    net::TcpStream,
    path::PathBuf,
    rc::Rc,
    time::Duration,
};

use gateway_http::server::{Options, serve};
use gateway_runtime::{Runtime, net::TcpListener, race, signal::Shutdown, sleep, spawn};

/// Where the three parts are found on the home network.
#[derive(Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Addresses {
    pub web: String,
    /// The card the dashboard is on. It can be a third one.
    pub web_card: String,
    pub pihole: String,
    pub clash: String,
    /// Nothing when the devices and the router share one card.
    #[serde(default)]
    pub home: Option<Home>,
}

/// A network card that is only for the devices, with an address range of its own.
#[derive(Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Home {
    pub card: String,
    /// Clash's address at the router, on the main card.
    pub line: String,
    /// The machine's own address there, which the dashboard has too when it is on the same card.
    #[serde(default)]
    pub inner: String,
    #[serde(default, skip_serializing)]
    pub mac: String,
}

impl Addresses {
    /// The range of the devices. With a card of their own it is the 256 addresses around Clash's.
    pub fn subnet(&self, router_subnet: &str) -> String {
        match self.clash.rsplit_once('.') {
            Some((net, _)) if self.home.is_some() => format!("{net}.0/24"),
            _ => router_subnet.into(),
        }
    }
}

#[derive(Clone)]
pub struct Config {
    /// The dashboard's own address. The machine gets it in addition to the one it has.
    pub web_ip: String,
    pub web_card: String,
    /// Where Clash and Pi-hole find the machine.
    pub machine_ip: String,
    /// The machine's address at the router.
    pub outer_ip: String,
    pub clash_ip: String,
    pub clash_port: u16,
    pub clash_secret: String,
    pub pihole_ip: String,
    pub pihole_host: String,
    pub pihole_port: u16,
    pub pihole_password: String,
    /// The range of the devices.
    pub lan_subnet: String,
    /// The router's range. The same one, unless the devices have a card of their own.
    pub router_subnet: String,
    pub lan_gateway: String,
    pub lan_dns: String,
    pub preferred: String,
    pub dhcp_start: String,
    pub dhcp_end: String,
    pub dhcp_lease: String,
    pub dhcp_domain: String,
    pub data_dir: PathBuf,
    pub profiles_dir: PathBuf,
    pub clash_dir: PathBuf,
    pub docker_socket: String,
    /// The machine's main network card.
    pub card: String,
    pub home: Option<Home>,
    pub clash_network: String,
    pub pihole_network: String,
    pub pihole_volume: String,
    pub listen: String,
}

impl Config {
    fn from_env() -> Result<Config, String> {
        let data_dir: PathBuf = std::env::var("DATA_DIR").unwrap_or("/data".into()).into();
        // Addresses that were changed on the dashboard win over the installer's.
        let changed = std::fs::read_to_string(data_dir.join("addresses")).unwrap_or_default();
        let value = |k: &str| {
            let changed = changed.lines().filter_map(|l| l.split_once('=')).find(|(name, _)| *name == k).map(|(_, v)| v.to_string());
            changed.or_else(|| std::env::var(k).ok()).filter(|v| !v.is_empty())
        };
        let opt = |k: &str, d: &str| value(k).unwrap_or_else(|| d.to_string());
        let need = |k: &str| value(k).ok_or(format!("{k} is missing from .env"));
        let port = |k: &str, d: &str| opt(k, d).parse::<u16>().map_err(|_| format!("{k} is not a port"));
        let router_subnet = need("LAN_SUBNET")?;
        let home = match value("HOME_CARD") {
            Some(card) => Some(Home { card, line: need("LINE_IP")?, inner: need("HOME_IP")?, mac: opt("HOME_MAC", "") }),
            None => None,
        };
        let known = Addresses { web: String::new(), web_card: String::new(), pihole: String::new(), clash: opt("CLASH_IP", ""), home };
        let lan_subnet = known.subnet(&router_subnet);
        let outer_ip = opt("MACHINE_IP", "");
        let card = opt("HOST_IFACE", "the main network card");
        // Until setup has asked, these are suggestions.
        let suggested = |part: u32| state::address_at(&lan_subnet, part).unwrap_or_default();
        let pihole_ip = opt("PIHOLE_IP", &suggested(202));
        Ok(Config {
            clash_ip: opt("CLASH_IP", &suggested(206)),
            clash_port: port("CLASH_PORT", "9090")?,
            clash_secret: opt("CLASH_SECRET", "changeme"),
            pihole_host: opt("PIHOLE_HOST", &pihole_ip),
            pihole_port: port("PIHOLE_PORT", "80")?,
            pihole_ip,
            pihole_password: opt("PIHOLE_PASSWORD", ""),
            lan_gateway: need("LAN_GATEWAY")?,
            lan_dns: need("LAN_DNS")?,
            preferred: opt("VPS_PROFILE_NAME", ""),
            dhcp_start: opt("DHCP_START", &suggested(150)),
            dhcp_end: opt("DHCP_END", &suggested(200)),
            lan_subnet,
            dhcp_lease: opt("DHCP_LEASE_TIME", "24h"),
            dhcp_domain: opt("DHCP_DOMAIN", "lan"),
            data_dir,
            web_ip: opt("WEB_IP", ""),
            web_card: opt("WEB_CARD", &card),
            machine_ip: known.home.as_ref().map_or(outer_ip.clone(), |h| h.inner.clone()),
            outer_ip,
            home: known.home,
            router_subnet,
            profiles_dir: opt("PROFILES_DIR", "/profiles").into(),
            clash_dir: opt("CLASH_DIR", "/clash").into(),
            card,
            clash_network: opt("CLASH_NETWORK", "clash_net"),
            pihole_network: opt("PIHOLE_NETWORK", "pihole_net"),
            pihole_volume: opt("PIHOLE_VOLUME", "pihole_pihole_data"),
            docker_socket: opt("DOCKER_SOCKET", "/var/run/docker.sock"),
            listen: opt("LISTEN", "0.0.0.0:8088"),
        })
    }

    pub fn addresses(&self) -> Addresses {
        Addresses {
            web: self.web_ip.clone(),
            web_card: self.web_card.clone(),
            pihole: self.pihole_ip.clone(),
            clash: self.clash_ip.clone(),
            home: self.home.clone(),
        }
    }

    /// The same with other addresses, to check settings against them before they are used.
    pub fn at(&self, new: &Addresses) -> Config {
        Config {
            web_ip: new.web.clone(),
            web_card: new.web_card.clone(),
            pihole_ip: new.pihole.clone(),
            clash_ip: new.clash.clone(),
            lan_subnet: new.subnet(&self.router_subnet),
            home: new.home.clone(),
            ..self.clone()
        }
    }

    #[cfg(test)]
    pub fn for_tests() -> Config {
        let s = String::from;
        Config {
            clash_ip: s("192.168.8.206"),
            clash_port: 9090,
            clash_secret: s("x"),
            pihole_ip: s("192.168.8.202"),
            pihole_host: s("192.168.8.202"),
            pihole_port: 80,
            pihole_password: s(""),
            lan_subnet: s("192.168.8.0/24"),
            router_subnet: s("192.168.8.0/24"),
            lan_gateway: s("192.168.8.1"),
            lan_dns: s("192.168.8.1"),
            preferred: s("A"),
            dhcp_start: s("192.168.8.150"),
            dhcp_end: s("192.168.8.200"),
            dhcp_lease: s("24h"),
            dhcp_domain: s("lan"),
            data_dir: "/tmp".into(),
            web_ip: s("192.168.8.3"),
            machine_ip: s("192.168.8.3"),
            profiles_dir: "/tmp".into(),
            clash_dir: "/tmp".into(),
            docker_socket: s("/x"),
            card: s("eth0"),
            home: None,
            web_card: s("eth0"),
            outer_ip: s("192.168.8.3"),
            clash_network: s("c"),
            pihole_network: s("p"),
            pihole_volume: s("v"),
            listen: s(""),
        }
    }
}

const SERVER: Options =
    Options { max_body: 32 << 20, request_timeout: Duration::from_secs(10), idle_timeout: Duration::from_secs(60), max_connections: 256 };

fn main() {
    // The image has no shell or curl, so the binary doubles as its own health check.
    let result = match std::env::args().nth(1).as_deref() {
        Some("health") => health(),
        Some("version") => {
            println!("{}", updates::VERSION);
            Ok(())
        }
        _ => run(),
    };
    if let Err(e) = result {
        eprintln!("[dashboard] fatal: {e}");
        std::process::exit(1);
    }
}

fn health() -> Result<(), String> {
    let port = std::env::var("LISTEN").ok().and_then(|l| l.rsplit(':').next().map(String::from)).unwrap_or("8088".into());
    let ask = || -> std::io::Result<[u8; 12]> {
        let mut stream = TcpStream::connect(format!("127.0.0.1:{port}"))?;
        stream.set_read_timeout(Some(Duration::from_secs(4)))?;
        stream.write_all(b"GET /health HTTP/1.1\r\nhost: localhost\r\nconnection: close\r\n\r\n")?;
        let mut head = [0; 12];
        stream.read_exact(&mut head)?;
        Ok(head)
    };
    match ask() {
        Ok(head) if head.ends_with(b"200") => Ok(()),
        _ => Err("not healthy".into()),
    }
}

fn run() -> Result<(), String> {
    let text = |e: std::io::Error| e.to_string();
    let shutdown = Shutdown::block().map_err(text)?;
    let cfg = Config::from_env()?;
    let address = cfg.listen.parse().map_err(|_| format!("LISTEN is not an address: {}", cfg.listen))?;
    let app = Rc::new(app::App::new(cfg)?);
    Runtime::new(256)
        .map_err(text)?
        .block_on(async move {
            let listener = TcpListener::bind(address).map_err(|e| format!("{address}: {e}"))?;
            println!("[dashboard] listening on {address}");
            if let Some(code) = app.auth.setup_code() {
                println!("[dashboard] SETUP CODE: {code}  (enter it in the browser to create your login)");
            }
            let a = app.clone();
            spawn(async move { a.clash.watch_traffic().await });
            let a = app.clone();
            spawn(async move { a.clash.watch_problems().await });
            let a = app.clone();
            spawn(async move { a.engine.run(&a).await });
            let a = app.clone();
            spawn(async move { a.sync_forever().await });
            let a = app.clone();
            spawn(async move { a.tunnel.run(&a).await });

            let a = app.clone();
            spawn(async move { a.monitor.run(&a).await });
            let a = app.clone();
            spawn(async move { a.exit.run(&a).await });
            let a = app.clone();
            spawn(async move { a.updates.run(&a).await });
            let a = app.clone();
            spawn(async move { pihole_backups::run(&a).await });
            let a = app.clone();
            spawn(async move {
                loop {
                    a.monitor.about.refresh(&a).await;
                    sleep(Duration::from_secs(300)).await;
                }
            });

            let a = app.clone();
            let server = serve(listener, SERVER, move |request| api::handle(a.clone(), request));
            race(server, race(shutdown.requested(), app.restart.notified())).await;
            app.monitor.save(&app.state());
            app.pihole.logout().await;
            Ok(())
        })
        .map_err(text)?
}
