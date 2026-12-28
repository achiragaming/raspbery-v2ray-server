//! Where the VPN servers are. Without this only the router could say, and it can't when the data plan is used up.
use crate::{
    clash::Clash,
    state::{State, node_name, write_atomic},
};
use gateway_runtime::join_all;
use serde_json::{Value, json};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    fs,
    net::Ipv4Addr,
    path::PathBuf,
};

/// Addresses by name.
pub type Known = BTreeMap<String, Vec<Ipv4Addr>>;

/// While nothing works, the router is asked once in this many rounds, as a server may have moved.
const ROUNDS: u32 = 8;

pub struct Servers {
    file: PathBuf,
    known: RefCell<Known>,
    /// Rounds in a row without a working node.
    down: Cell<u32>,
}

impl Servers {
    pub fn new(file: PathBuf) -> Self {
        let known = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Servers { file, known: RefCell::new(known), down: Cell::new(0) }
    }

    fn asks_router(&self) -> bool {
        self.down.get() % ROUNDS == ROUNDS - 1
    }

    /// Clash looks up every name that isn't here at the router.
    pub fn pin(&self, config: &mut Value) {
        if !self.asks_router() {
            pin(config, &self.known.borrow());
        }
    }

    /// Learn addresses over the way DNS takes. One that works is kept, so that Clash isn't given a new config for nothing.
    pub async fn follow(&self, clash: &Clash, s: &State) {
        let Ok(all) = clash.get(&["proxies"]).await else { return };
        let nodes: Vec<(&str, bool)> = s
            .nodes
            .iter()
            .filter_map(|n| Some((n["server"].as_str()?, all["proxies"][node_name(n)]["alive"] == true)))
            .filter(|(host, _)| host.parse::<Ipv4Addr>().is_err())
            .collect();
        if !nodes.iter().any(|(_, alive)| *alive) {
            self.down.set(self.down.get().wrapping_add(1));
            return;
        }
        let unsure = |host: &str, alive: bool| !alive || self.asks_router() || !self.known.borrow().contains_key(host);
        let ask = nodes.iter().filter(|(host, alive)| unsure(host, *alive)).map(async |(host, _)| (*host, clash.lookup(host).await));
        let answers = join_all(ask).await;
        // What the router said works, but it is lost with the next config unless it was learned.
        if !self.asks_router() || answers.iter().any(|(_, found)| !found.is_empty()) {
            self.down.set(0);
        }
        let mut known = self.known.borrow().clone();
        for (host, found) in answers {
            learn(&mut known, host, found);
        }
        if known != *self.known.borrow() {
            if let Err(e) = write_atomic(&self.file, json!(known).to_string().as_bytes()) {
                eprintln!("[dashboard] couldn't save where the VPN servers are: {e}");
            }
            self.known.replace(known);
        }
    }
}

/// A name with many addresses gives other ones each time. It moved only when none of the old ones is left.
fn learn(known: &mut Known, host: &str, found: Vec<Ipv4Addr>) {
    let moved = known.get(host).is_none_or(|old| !old.iter().any(|ip| found.contains(ip)));
    if moved && !found.is_empty() {
        known.insert(host.into(), found);
    }
}

/// Local names of your own win.
fn pin(config: &mut Value, known: &Known) {
    let used: Vec<String> =
        config["proxies"].as_array().into_iter().flatten().filter_map(|n| n["server"].as_str()).map(String::from).collect();
    let Some(hosts) = config["hosts"].as_object_mut() else { return };
    for (host, ips) in known.iter().filter(|(host, _)| used.contains(host)) {
        hosts.entry(host.to_lowercase()).or_insert(json!(ips));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn servers_are_found_without_the_router() {
        let ip = |s: &str| s.parse::<Ipv4Addr>().unwrap();
        let mut known = Known::new();
        learn(&mut known, "a.com", vec![]);
        assert!(known.is_empty());
        learn(&mut known, "a.com", vec![ip("1.0.0.1"), ip("1.0.0.2")]);
        learn(&mut known, "a.com", vec![ip("1.0.0.2"), ip("1.0.0.3")]);
        learn(&mut known, "a.com", vec![]);
        assert_eq!(known["a.com"], [ip("1.0.0.1"), ip("1.0.0.2")]);
        learn(&mut known, "a.com", vec![ip("2.0.0.1")]);
        assert_eq!(known["a.com"], [ip("2.0.0.1")]);

        learn(&mut known, "own.com", vec![ip("3.0.0.1")]);
        learn(&mut known, "unused.com", vec![ip("4.0.0.1")]);
        let config =
            json!({"proxies": [{"server": "a.com"}, {"server": "own.com"}, {"server": "9.9.9.9"}], "hosts": {"own.com": "10.0.0.1"}});
        let servers = Servers { file: PathBuf::new(), known: RefCell::new(known), down: Cell::new(0) };
        let hosts = |down: u32| {
            servers.down.set(down);
            let mut config = config.clone();
            servers.pin(&mut config);
            config["hosts"].clone()
        };
        assert_eq!(hosts(0), json!({"own.com": "10.0.0.1", "a.com": ["2.0.0.1"]}));
        // The router gets its turn, and only for one round.
        assert_eq!(hosts(ROUNDS - 1), config["hosts"]);
        assert_eq!(hosts(ROUNDS), hosts(0));
    }
}
