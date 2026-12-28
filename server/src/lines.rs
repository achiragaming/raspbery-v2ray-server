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
[ -e $d/device ] && echo "card $n $(cat $d/carrier 2>/dev/null || echo 0) $(cat $d/speed 2>/dev/null || echo 0)"
done; true"#;

/// Ask the router behind a card what network it has, without taking the address it offers.
const ASK: &str = r#"ip link set $CARD up; sleep 2
printf '#!/bin/sh\n[ "$1" = bound ] && echo "lease $ip $mask $router"\nexit 0\n' > /tmp/lease; chmod +x /tmp/lease
udhcpc -i $CARD -f -n -q -t 4 -T 2 -s /tmp/lease 2>/dev/null; true"#;

/// A card without a router: its hardware address, which of these addresses are taken there, and whether a router answers after all.
const CARD: &str = r#"ip link set $CARD up || exit 0
sleep 2; echo "mac $(cat /sys/class/net/$CARD/address)"
printf '#!/bin/sh\n[ "$1" = bound ] && echo "lease $ip"\nexit 0\n' > /tmp/lease; chmod +x /tmp/lease
[ -z "$ALONE" ] || udhcpc -i $CARD -f -n -q -t 3 -T 2 -s /tmp/lease 2>/dev/null &
for ip in $IPS; do { arping -D -q -c 2 -w 2 -I $CARD $ip || echo "taken $ip"; } & done; wait; true"#;

/// Devices can open the page of the router on `$card`, but nobody there starts a connection to them, or uses Clash.
pub const GUARD: &str = r#"range=$(ip -4 route show dev $card scope link | awk '/\// {print $1; exit}')
while read -r rule; do iptables -t ${rule%% *} -C ${rule#* } 2>/dev/null || iptables -t ${rule%% *} -A ${rule#* }; done <<END
nat POSTROUTING -o $card -d $range -j MASQUERADE
filter INPUT -i $card -m conntrack --ctstate NEW -j DROP
filter FORWARD -i $card -m conntrack --ctstate NEW -j DROP
END
"#;

/// Tell the kernel about the second router. The first one stays the default.
const WIRE: &str = r#"main=$(ip -o -4 addr show to ${LINE_IP:-$CLASH_IP} | awk '{print $2; exit}')
[ -z "$GATEWAY_IP" ] || ip route replace default via $GATEWAY_IP dev $main
metric=200
for l in $LINES; do a=${l%%=*}; r=${l#*=}
dev=$(ip -o -4 addr show to $a | awk '{print $2; exit}'); [ -n "$dev" ] || continue
ip route replace default via $r dev $dev metric $metric && echo "wired $a $dev"
card=$dev
@GUARD@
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
    let list = words(&text, "card").map(|w| {
        json!({
            "name": w.get(1), "cable": w.get(2) == Some(&"1"), "speed": w.get(3).and_then(|s| s.parse::<i64>().ok()).filter(|s| *s > 0),
            "main": w.get(1) == Some(&cfg.card.as_str()), "home": cfg.home.as_ref().is_some_and(|h| w.get(1) == Some(&h.card.as_str()))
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

pub fn is_card(name: &str) -> bool {
    !name.is_empty() && name.len() <= 15 && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// Whether these addresses are free on this card, and with `alone` that no router is there. Two that give out addresses there would get in each other's way.
pub async fn look_at_card(docker: &Docker, card: &str, alone: bool, ips: &[&str]) -> Result<String, String> {
    let env = [format!("CARD={card}"), format!("IPS={}", ips.join(" ")), format!("ALONE={}", if alone { "yes" } else { "" })];
    let text = docker.on_host(CARD, &env).await?;
    let mac = words(&text, "mac").next().and_then(|w| w.get(1).map(|m| m.to_string())).ok_or(format!("There is no network card {card}"))?;
    if let Some(ip) = words(&text, "taken").next().and_then(|w| w.get(1).copied()) {
        return Err(format!("{ip} is taken by another device"));
    }
    if words(&text, "lease").next().is_some() {
        return Err(format!("A router already gives out addresses on {card}. Turn off its DHCP server, or use that card for the internet"));
    }
    Ok(mac)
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
        let text = docker.in_clash(&WIRE.replace("@GUARD@", GUARD), &[format!("LINES={}", pairs.join(" "))]).await?;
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
