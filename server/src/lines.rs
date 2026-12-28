//! More than one internet connection: each extra network card becomes a second way out of Clash's container.
use crate::{Config, docker::Docker, state::Line};
use serde_json::{Value, json};
use std::{
    cell::{Cell, RefCell},
    collections::{BTreeMap, BTreeSet},
    hash::{DefaultHasher, Hash, Hasher},
};

const NETWORK: &str = "gateway-line-";

/// Physical cards, with whether a cable is in, and which one has the gateway's own address.
const LIST: &str = r#"for d in /sys/class/net/*; do n=${d##*/}
[ -e $d/device ] || continue
ip link set $n up
done; sleep 2
for d in /sys/class/net/*; do n=${d##*/}
[ -e $d/device ] && echo "card $n $(cat $d/carrier 2>/dev/null || echo 0) $(cat $d/speed 2>/dev/null || echo 0) $(ip -o -4 addr show dev $n | awk '{print $4; exit}')"
done; true"#;

/// Ask the router behind a card what network it has, without taking the address it offers.
const ASK: &str = r#"ip link set $CARD up; sleep 2
printf '#!/bin/sh\n[ "$1" = bound ] && echo "lease $ip $mask $router"\nexit 0\n' > /tmp/lease; chmod +x /tmp/lease
udhcpc -i $CARD -f -n -q -t 4 -T 2 -s /tmp/lease 2>/dev/null; true"#;

/// Tell the kernel about the second router. The first one stays the default.
const WIRE: &str = r#"main=$(ip -o -4 addr show to $CLASH_IP | awk '{print $2; exit}')
[ -z "$GATEWAY_IP" ] || ip route replace default via $GATEWAY_IP dev $main
metric=200
for l in $LINES; do a=${l%%=*}; r=${l#*=}
dev=$(ip -o -4 addr show to $a | awk '{print $2; exit}'); [ -n "$dev" ] || continue
ip route replace default via $r dev $dev metric $metric && echo "wired $a $dev"
metric=$((metric+1))
done; true"#;

/// An extra line that Clash can use right now, and the name its card has inside the container.
pub type Ready = Vec<(String, String)>;

#[derive(Default)]
pub struct Lines {
    ready: RefCell<Ready>,
    pub errors: RefCell<BTreeMap<String, String>>,
    /// What was wired up last, to skip it while nothing changed.
    done: Cell<u64>,
}

fn words<'a>(text: &'a str, first: &'a str) -> impl Iterator<Item = Vec<&'a str>> {
    text.lines().map(|l| l.split_whitespace().collect::<Vec<_>>()).filter(move |w| w.first() == Some(&first))
}

pub async fn cards(docker: &Docker, cfg: &Config) -> Result<Value, String> {
    let text = docker.on_host(LIST, &[]).await?;
    let inside =
        |a: &str| a.split('/').next().and_then(|ip| ip.parse().ok()).is_some_and(|ip| crate::state::in_subnet(ip, &cfg.lan_subnet));
    let list = words(&text, "card").map(|w| {
        json!({
            "name": w.get(1), "cable": w.get(2) == Some(&"1"), "speed": w.get(3).and_then(|s| s.parse::<i64>().ok()).filter(|s| *s > 0),
            "main": w.get(4).is_some_and(|a| inside(a))
        })
    });
    Ok(json!(list.collect::<Vec<_>>()))
}

/// The router behind a card, and an address near the end of its range that is unlikely to be taken.
pub async fn detect(docker: &Docker, card: &str) -> Result<Value, String> {
    let text = docker.on_host(ASK, &[format!("CARD={card}")]).await?;
    let lease = words(&text, "lease").next().ok_or("No router answered on that card. Check its cable")?;
    let (Some(ip), Some(mask), Some(router)) = (lease.get(1), lease.get(2), lease.get(3)) else {
        return Err("The router on that card gave no usable address".into());
    };
    let net = ip.rsplit_once('.').map_or(*ip, |(net, _)| net);
    let last = if router.ends_with(".250") { 249 } else { 250 };
    Ok(json!({"router": router, "address": format!("{net}.{last}/{mask}")}))
}

impl Lines {
    pub fn ready(&self) -> Ready {
        self.ready.borrow().clone()
    }

    /// Attach what is wanted, detach what is not. Says whether what Clash can use changed.
    pub async fn sync(&self, docker: &Docker, wanted: &[Line]) -> Result<(), String> {
        if wanted.is_empty() && self.done.get() == 0 && self.ready.borrow().is_empty() {
            // Nothing to do, unless the dashboard restarted right after the last line was removed.
            self.done.set(1);
            return self.remove(docker, &BTreeSet::new()).await;
        }
        if wanted.is_empty() && self.ready.borrow().is_empty() && self.errors.borrow().is_empty() {
            return Ok(());
        }
        let clash = docker.inspect("clash").await?;
        let mut hash = DefaultHasher::new();
        (clash["State"]["StartedAt"].as_str(), serde_json::to_string(wanted).unwrap_or_default()).hash(&mut hash);
        let networks = clash["NetworkSettings"]["Networks"].as_object();
        let attached = |l: &Line| networks.is_some_and(|n| n.contains_key(&format!("{NETWORK}{}", l.card)));
        if self.done.get() == hash.finish() && self.errors.borrow().is_empty() && wanted.iter().all(attached) {
            return Ok(());
        }

        let keep = wanted.iter().map(|l| format!("{NETWORK}{}", l.card)).collect();
        self.remove(docker, &keep).await?;
        let mut errors = BTreeMap::new();
        for l in wanted {
            if let Err(e) = attach(docker, l, &clash).await {
                errors.insert(l.name.clone(), e);
            }
        }
        let pairs: Vec<String> = wanted.iter().map(|l| format!("{}={}", l.ip(), l.router)).collect();
        let text = docker.in_clash(WIRE, &[format!("LINES={}", pairs.join(" "))]).await?;
        let devices: BTreeMap<&str, &str> = words(&text, "wired").filter_map(|w| Some((*w.get(1)?, *w.get(2)?))).collect();
        let ready: Ready = wanted.iter().filter_map(|l| Some((l.name.clone(), devices.get(l.ip())?.to_string()))).collect();
        for l in wanted.iter().filter(|l| !devices.contains_key(l.ip())) {
            errors.entry(l.name.clone()).or_insert("Clash's container didn't get this card".into());
        }
        *self.ready.borrow_mut() = ready;
        *self.errors.borrow_mut() = errors;
        self.done.set(hash.finish());
        Ok(())
    }

    async fn remove(&self, docker: &Docker, keep: &BTreeSet<String>) -> Result<(), String> {
        for name in docker.networks(NETWORK).await?.into_iter().filter(|n| !keep.contains(n)) {
            docker.drop_network(&name).await?;
        }
        Ok(())
    }
}

async fn attach(docker: &Docker, l: &Line, clash: &Value) -> Result<(), String> {
    let name = format!("{NETWORK}{}", l.card);
    let here = &clash["NetworkSettings"]["Networks"][&name];
    let bits = l.address.split_once('/').and_then(|(_, bits)| bits.parse().ok());
    if here["IPAMConfig"]["IPv4Address"] == l.ip() && here["IPPrefixLen"].as_u64() == bits {
        return Ok(());
    }
    if docker.networks(&name).await?.contains(&name) {
        docker.drop_network(&name).await?;
    }
    docker.on_host("ip link set $CARD up", &[format!("CARD={}", l.card)]).await?;
    docker.create_line(&name, &l.card, &l.subnet(), &l.router).await?;
    docker.join_clash(&name, l.ip()).await
}
