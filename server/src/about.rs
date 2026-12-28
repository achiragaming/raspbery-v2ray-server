//! What a device is and what it is used for, worked out from its name, its maker and what it looks up.
use crate::{app::App, clash::now};
use serde::Serialize;
use serde_json::Value;
use std::{cell::RefCell, cmp::Reverse, collections::BTreeMap};

const DAYS: u64 = 3;
const LOOKUPS: &str = "3000";

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Phone,
    Computer,
    Tv,
    Console,
    Home,
    Server,
    Unknown,
}

#[derive(Clone, Debug, Serialize)]
pub struct About {
    pub kind: Kind,
    /// Such as "Android phone".
    pub what: String,
    /// What it is used for most, by name.
    pub apps: Vec<&'static str>,
    pub first: u64,
    pub last: u64,
    pub lookups: u64,
    /// The hardware address is made up, as phones do, so it says nothing about the maker.
    pub private: bool,
}

/// By part of the name that a device gives itself, which says the most.
const NAMES: [(&str, Kind, &str); 31] = [
    ("iphone", Kind::Phone, "iPhone"),
    ("ipad", Kind::Phone, "iPad"),
    ("macbook", Kind::Computer, "MacBook"),
    ("imac", Kind::Computer, "iMac"),
    ("mac-mini", Kind::Computer, "Mac mini"),
    ("galaxy", Kind::Phone, "Samsung phone"),
    ("redmi", Kind::Phone, "Xiaomi phone"),
    ("poco", Kind::Phone, "Xiaomi phone"),
    ("xiaomi", Kind::Phone, "Xiaomi phone"),
    ("oppo", Kind::Phone, "OPPO phone"),
    ("vivo", Kind::Phone, "vivo phone"),
    ("realme", Kind::Phone, "realme phone"),
    ("oneplus", Kind::Phone, "OnePlus phone"),
    ("huawei", Kind::Phone, "Huawei phone"),
    ("honor", Kind::Phone, "HONOR phone"),
    ("pixel", Kind::Phone, "Pixel phone"),
    ("nokia", Kind::Phone, "Nokia phone"),
    ("desktop-", Kind::Computer, "Windows PC"),
    ("laptop-", Kind::Computer, "Windows laptop"),
    ("chromecast", Kind::Tv, "Chromecast"),
    ("appletv", Kind::Tv, "Apple TV"),
    ("apple-tv", Kind::Tv, "Apple TV"),
    ("bravia", Kind::Tv, "Sony TV"),
    ("webos", Kind::Tv, "LG TV"),
    ("roku", Kind::Tv, "Roku"),
    ("firetv", Kind::Tv, "Fire TV"),
    ("playstation", Kind::Console, "PlayStation"),
    ("xbox", Kind::Console, "Xbox"),
    ("nintendo", Kind::Console, "Nintendo console"),
    ("printer", Kind::Home, "Printer"),
    ("raspberrypi", Kind::Server, "Raspberry Pi"),
];

/// Samsung phones are called like `Anna-s-A54`.
fn samsung(name: &str) -> bool {
    let mut parts = name.rsplit('-');
    let model = parts.next().unwrap_or("");
    let digits = model.trim_start_matches(['a', 's', 'm', 'f']).trim_end_matches(['s', 'g', '5', '4', 'e', '-']);
    parts.next() == Some("s")
        && model.starts_with(['a', 's', 'm', 'f'])
        && model.len() <= 5
        && digits.len() <= 3
        && model.contains(|c: char| c.is_ascii_digit())
}

/// By part of the maker's name.
const MAKERS: [(&str, Kind, &str); 12] = [
    ("espressif", Kind::Home, "Smart home device"),
    ("tuya", Kind::Home, "Smart home device"),
    ("shelly", Kind::Home, "Smart home device"),
    ("sonoff", Kind::Home, "Smart home device"),
    ("hikvision", Kind::Home, "Camera"),
    ("dahua", Kind::Home, "Camera"),
    ("proxmox", Kind::Server, "Virtual server"),
    ("raspberry", Kind::Server, "Raspberry Pi"),
    ("nintendo", Kind::Console, "Nintendo console"),
    ("sony interactive", Kind::Console, "PlayStation"),
    ("tp-link", Kind::Home, "Network device"),
    ("canon", Kind::Home, "Printer"),
];

/// Addresses that only one kind of system asks for, by the end of the name.
const SYSTEMS: [(&str, Kind, &str); 16] = [
    ("lgtvsdp.com", Kind::Tv, "LG TV"),
    ("samsungcloudsolution.com", Kind::Tv, "Samsung TV"),
    ("samsungcloudsolution.net", Kind::Tv, "Samsung TV"),
    ("roku.com", Kind::Tv, "Roku"),
    ("srv.nintendo.net", Kind::Console, "Nintendo console"),
    ("msftconnecttest.com", Kind::Computer, "Windows PC"),
    ("settings-win.data.microsoft.com", Kind::Computer, "Windows PC"),
    ("wns.windows.com", Kind::Computer, "Windows PC"),
    ("mtalk.google.com", Kind::Phone, "Android phone"),
    ("time.android.com", Kind::Phone, "Android phone"),
    ("android.clients.google.com", Kind::Phone, "Android phone"),
    ("android.apis.google.com", Kind::Phone, "Android phone"),
    ("gs-loc.apple.com", Kind::Phone, "Apple device"),
    ("captive.apple.com", Kind::Phone, "Apple device"),
    ("push.apple.com", Kind::Phone, "Apple device"),
    ("deb.debian.org", Kind::Server, "Linux computer"),
];

const APPS: [(&str, &str); 52] = [
    ("whatsapp.net", "WhatsApp"),
    ("whatsapp.com", "WhatsApp"),
    ("facebook.com", "Facebook"),
    ("fbcdn.net", "Facebook"),
    ("messenger.com", "Messenger"),
    ("instagram.com", "Instagram"),
    ("cdninstagram.com", "Instagram"),
    ("youtube.com", "YouTube"),
    ("ytimg.com", "YouTube"),
    ("ggpht.com", "YouTube"),
    ("googlevideo.com", "YouTube"),
    ("youtubei.googleapis.com", "YouTube"),
    ("tiktokv.com", "TikTok"),
    ("tiktokcdn.com", "TikTok"),
    ("tiktok.com", "TikTok"),
    ("netflix.com", "Netflix"),
    ("nflxvideo.net", "Netflix"),
    ("spotify.com", "Spotify"),
    ("scdn.co", "Spotify"),
    ("discord.com", "Discord"),
    ("discord.gg", "Discord"),
    ("discordapp.com", "Discord"),
    ("telegram.org", "Telegram"),
    ("t.me", "Telegram"),
    ("snapchat.com", "Snapchat"),
    ("sc-cdn.net", "Snapchat"),
    ("twitter.com", "X"),
    ("twimg.com", "X"),
    ("x.com", "X"),
    ("reddit.com", "Reddit"),
    ("redd.it", "Reddit"),
    ("steampowered.com", "Steam"),
    ("steamcontent.com", "Steam"),
    ("steamserver.net", "Steam"),
    ("epicgames.com", "Epic Games"),
    ("roblox.com", "Roblox"),
    ("rbxcdn.com", "Roblox"),
    ("openai.com", "ChatGPT"),
    ("chatgpt.com", "ChatGPT"),
    ("anthropic.com", "Claude"),
    ("claude.ai", "Claude"),
    ("github.com", "GitHub"),
    ("daraz.com", "Daraz"),
    ("daraz.lk", "Daraz"),
    ("aliexpress.com", "AliExpress"),
    ("amazon.com", "Amazon"),
    ("zoom.us", "Zoom"),
    ("teams.microsoft.com", "Teams"),
    ("office.com", "Office"),
    ("office365.com", "Office"),
    ("mail.google.com", "Gmail"),
    ("tuyaeu.com", "Tuya"),
];

fn within(host: &str, end: &str) -> bool {
    host.strip_suffix(end).is_some_and(|start| start.is_empty() || start.ends_with('.'))
}

fn recognize(name: &str, maker: &str, hosts: &BTreeMap<String, u64>) -> (Kind, String) {
    let (name, maker) = (name.to_lowercase(), maker.to_lowercase());
    let name = name.trim_end_matches(".lan");
    let by = |list: &[(&str, Kind, &str)], text: &str| {
        list.iter().find(|(part, ..)| text.contains(part)).map(|(_, kind, what)| (*kind, (*what).to_string()))
    };
    let system = SYSTEMS.iter().find(|(end, ..)| hosts.keys().any(|h| within(h, end))).map(|(_, kind, what)| (*kind, (*what).to_string()));
    by(&NAMES, name)
        .or_else(|| samsung(name).then(|| (Kind::Phone, "Samsung phone".into())))
        .or_else(|| by(&MAKERS, &maker))
        .or(system)
        .unwrap_or((Kind::Unknown, "Unknown device".into()))
}

fn apps(hosts: &BTreeMap<String, u64>) -> Vec<&'static str> {
    let mut found: BTreeMap<&'static str, u64> = BTreeMap::new();
    for (host, count) in hosts {
        if let Some((_, app)) = APPS.iter().find(|(end, _)| within(host, end)) {
            *found.entry(app).or_default() += count;
        }
    }
    let mut list: Vec<_> = found.into_iter().filter(|(_, count)| *count >= 5).collect();
    list.sort_by_key(|(_, count)| Reverse(*count));
    list.into_iter().take(4).map(|(app, _)| app).collect()
}

/// The second digit of a made-up hardware address is 2, 6, a or e.
fn private(mac: &str) -> bool {
    mac.chars().nth(1).is_some_and(|c| "26aeAE".contains(c)) && mac.len() == 17
}

#[derive(Default)]
pub struct Known(RefCell<BTreeMap<String, About>>);

impl Known {
    pub fn get(&self, ip: &str) -> Option<About> {
        self.0.borrow().get(ip).cloned()
    }

    /// Have a look at every device that was there lately.
    pub async fn refresh(&self, app: &App) {
        let query = [("max_devices", "200"), ("max_addresses", "5")];
        let Ok(all) = app.pihole.call("GET", &["network", "devices"], &query, None).await else { return };
        let mut found = BTreeMap::new();
        for d in all["devices"].as_array().into_iter().flatten() {
            for a in d["ips"].as_array().into_iter().flatten() {
                let ip = a["ip"].as_str().unwrap_or("");
                let lately = now().saturating_sub(a["lastSeen"].as_u64().unwrap_or(0)) < 7 * 86400;
                if lately
                    && ip.parse().is_ok_and(|i| crate::state::in_subnet(i, &app.cfg.lan_subnet))
                    && let Ok(about) = look(app, ip, d, a).await
                {
                    found.insert(ip.to_string(), about);
                }
            }
        }
        *self.0.borrow_mut() = found;
    }
}

async fn look(app: &App, ip: &str, device: &Value, address: &Value) -> Result<About, String> {
    let from = (now() - DAYS * 86400).to_string();
    let query = [("client_ip", ip), ("from", &from), ("length", LOOKUPS), ("disk", "true")];
    let answer = app.pihole.call("GET", &["queries"], &query, None).await?;
    let mut hosts: BTreeMap<String, u64> = BTreeMap::new();
    for q in answer["queries"].as_array().into_iter().flatten() {
        *hosts.entry(q["domain"].as_str().unwrap_or("").to_lowercase()).or_default() += 1;
    }
    let (kind, what) = recognize(address["name"].as_str().unwrap_or(""), device["macVendor"].as_str().unwrap_or(""), &hosts);
    let number = |v: &Value| v.as_u64().unwrap_or(0);
    Ok(About {
        kind,
        what,
        apps: apps(&hosts),
        first: number(&device["firstSeen"]),
        last: number(&device["lastQuery"]).max(number(&address["lastSeen"])),
        lookups: number(&device["numQueries"]),
        private: private(device["hwaddr"].as_str().unwrap_or("")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hosts(list: &[(&str, u64)]) -> BTreeMap<String, u64> {
        list.iter().map(|(h, n)| ((*h).to_string(), *n)).collect()
    }

    #[test]
    fn tells_what_a_device_is() {
        let what = |name, maker, list: &[(&str, u64)]| recognize(name, maker, &hosts(list)).1;
        assert_eq!(what("Hirun.lan", "", &[("mtalk.google.com", 9)]), "Android phone");
        assert_eq!(what("bandu-s-A06.lan", "", &[]), "Samsung phone");
        assert_eq!(what("REDMI-Note-15-Pro-5G.lan", "", &[]), "Xiaomi phone");
        assert_eq!(what("DESKTOP-IA7D09M.lan", "Giga-Byte", &[]), "Windows PC");
        assert_eq!(what("GW_WIFILAN_2.lan", "Espressif Inc.", &[]), "Smart home device");
        assert_eq!(what("my-s-laptop", "Quanta", &[("www.msftconnecttest.com", 1)]), "Windows PC");
        assert_eq!(what("", "", &[("example.com", 3)]), "Unknown device");
    }

    #[test]
    fn tells_what_it_is_used_for() {
        let list = hosts(&[
            ("g.whatsapp.net", 60),
            ("graph.facebook.com", 90),
            ("i.ytimg.com", 20),
            ("www.youtube.com", 20),
            ("x.com", 2),
            ("notx.com", 99),
        ]);
        assert_eq!(apps(&list), ["Facebook", "WhatsApp", "YouTube"]);
        assert!(private("66:9f:7b:61:ab:a8") && !private("1c:69:20:7c:bb:c0"));
    }
}
