//! Whether the internet works well right now, and if not, who or what is in the way. In words for everyone.
use crate::usage::site;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    collections::{BTreeMap, HashMap, VecDeque},
};

/// Rates are averages over about this many seconds, so that a short burst is no news.
const SMOOTH: f64 = 10.0;
/// One response time a minute, for a day.
const REMEMBER: usize = 1440;
/// Enough response times to know what is usual.
const ENOUGH: usize = 10;
/// In bytes a second. Less can't fill a line.
const BUSY: f64 = 60_000.0;

/// Services by the end of a host name. The first match counts.
const SERVICES: [(&str, &str); 40] = [
    ("backup.googleapis.com", "Google backup"),
    ("photos.googleapis.com", "Google Photos"),
    ("photosdata-pa.googleapis.com", "Google Photos"),
    ("photoslibrary.googleapis.com", "Google Photos"),
    ("drive.google.com", "Google Drive"),
    ("play.googleapis.com", "Play Store"),
    ("gvt1.com", "Google updates"),
    ("googlevideo.com", "YouTube"),
    ("youtube.com", "YouTube"),
    ("icloud-content.com", "iCloud"),
    ("icloud.com", "iCloud"),
    ("mzstatic.com", "App Store"),
    ("cdn-apple.com", "Apple updates"),
    ("windowsupdate.com", "Windows Update"),
    ("delivery.mp.microsoft.com", "Windows Update"),
    ("onedrive.live.com", "OneDrive"),
    ("1drv.com", "OneDrive"),
    ("sharepoint.com", "OneDrive"),
    ("dropbox.com", "Dropbox"),
    ("dropboxusercontent.com", "Dropbox"),
    ("nflxvideo.net", "Netflix"),
    ("tiktokcdn.com", "TikTok"),
    ("tiktokv.com", "TikTok"),
    ("fbcdn.net", "Facebook and Instagram"),
    ("cdninstagram.com", "Instagram"),
    ("whatsapp.net", "WhatsApp"),
    ("telegram.org", "Telegram"),
    ("steamcontent.com", "Steam"),
    ("steamserver.net", "Steam"),
    ("epicgames.com", "Epic Games"),
    ("xboxlive.com", "Xbox"),
    ("playstation.net", "PlayStation"),
    ("ttvnw.net", "Twitch"),
    ("spotify.com", "Spotify"),
    ("scdn.co", "Spotify"),
    ("discord.media", "Discord"),
    ("zoom.us", "Zoom"),
    ("docker.io", "Docker"),
    ("github.com", "GitHub"),
    ("githubusercontent.com", "GitHub"),
];

pub fn service(host: &str) -> String {
    let known = SERVICES.iter().find(|(end, _)| host == *end || host.strip_suffix(end).is_some_and(|start| start.ends_with('.')));
    known.map_or_else(|| site(host), |(_, name)| (*name).into())
}

/// Bytes a second, down and up.
type Rate = [f64; 2];

#[derive(Default)]
struct Watch {
    seen: HashMap<String, [u64; 2]>,
    /// By device and service.
    rates: BTreeMap<(String, String), Rate>,
    /// The latest response times in milliseconds. None when there was no answer.
    now: VecDeque<Option<u64>>,
    usual: VecDeque<u64>,
    checks: u32,
    /// Since when, and why, for the event that is written when it is over.
    slow: Option<(u64, String)>,
}

#[derive(Default)]
pub struct Status(RefCell<Watch>);

#[derive(Debug, PartialEq, Clone)]
pub struct Culprit {
    pub ip: String,
    pub service: String,
    pub upload: bool,
    pub rate: f64,
    /// Of everything that goes that way, from 0 to 1.
    pub share: f64,
}

impl Status {
    pub fn load(&self, usual: Vec<u64>) {
        self.0.borrow_mut().usual = usual.into();
    }

    pub fn usual_times(&self) -> Vec<u64> {
        self.0.borrow().usual.iter().copied().collect()
    }

    /// Called every second with Clash's connections.
    pub fn record(&self, connections: &Value) {
        let mut w = self.0.borrow_mut();
        let mut moved: BTreeMap<(String, String), Rate> = BTreeMap::new();
        let mut seen = HashMap::new();
        for c in connections["connections"].as_array().into_iter().flatten() {
            let (Some(id), m) = (c["id"].as_str(), &c["metadata"]) else { continue };
            let now = [c["download"].as_u64().unwrap_or(0), c["upload"].as_u64().unwrap_or(0)];
            let host = [&m["host"], &m["sniffHost"], &m["destinationIP"]].into_iter().find_map(|h| h.as_str().filter(|h| !h.is_empty()));
            if let (Some(before), Some(ip)) = (w.seen.get(id), m["sourceIP"].as_str().filter(|ip| !ip.is_empty())) {
                let rate = moved.entry((ip.into(), service(host.unwrap_or("")))).or_default();
                for way in 0..2 {
                    rate[way] += now[way].saturating_sub(before[way]) as f64;
                }
            }
            seen.insert(id.to_string(), now);
        }
        w.seen = seen;
        for key in moved.keys() {
            w.rates.entry(key.clone()).or_default();
        }
        for (key, rate) in &mut w.rates {
            let new = moved.get(key).copied().unwrap_or_default();
            for way in 0..2 {
                rate[way] += (new[way] - rate[way]) / SMOOTH;
            }
        }
        w.rates.retain(|_, r| r[0] + r[1] > 100.0);
    }

    /// Called after every health check with the response time of the node in use.
    pub fn answered(&self, ms: Option<u64>) {
        let mut w = self.0.borrow_mut();
        w.now.push_back(ms);
        if w.now.len() > 3 {
            w.now.pop_front();
        }
        w.checks += 1;
        if w.checks.is_multiple_of(4) {
            if let Some(best) = w.now.iter().flatten().min().copied() {
                w.usual.push_back(best);
            }
            if w.usual.len() > REMEMBER {
                w.usual.pop_front();
            }
        }
    }

    /// The device and service that take most of the line, if they take enough to be felt.
    pub fn culprit(&self) -> Option<Culprit> {
        let w = self.0.borrow();
        let of = |way: usize| {
            let total: f64 = w.rates.values().map(|r| r[way]).sum();
            let ((ip, service), rate) = w.rates.iter().max_by(|a, b| a.1[way].total_cmp(&b.1[way]))?;
            let (rate, share) = (rate[way], rate[way] / total.max(1.0));
            (rate > BUSY && share >= 0.4).then(|| Culprit { ip: ip.clone(), service: service.clone(), upload: way == 1, rate, share })
        };
        // A full upload hurts everybody more than a full download, because even answers have to wait for it.
        of(1).or_else(|| of(0))
    }

    /// Down and up, of everything.
    pub fn rates(&self) -> Rate {
        self.0.borrow().rates.values().fold([0.0; 2], |a, r| [a[0] + r[0], a[1] + r[1]])
    }

    /// The middle one of the last response times, and what is usual at a quiet moment.
    pub fn times(&self) -> (Option<u64>, Option<u64>) {
        let w = self.0.borrow();
        let mut now: Vec<u64> = w.now.iter().flatten().copied().collect();
        now.sort_unstable();
        let mut usual: Vec<u64> = w.usual.iter().copied().collect();
        usual.sort_unstable();
        (now.get(now.len() / 2).copied(), (usual.len() >= ENOUGH).then(|| usual[usual.len() / 4]))
    }

    /// The last checks all failed.
    pub fn silent(&self) -> bool {
        let w = self.0.borrow();
        w.now.len() >= 2 && w.now.iter().rev().take(2).all(Option::is_none)
    }

    pub fn slow(&self) -> bool {
        matches!(self.times(), (Some(now), Some(usual)) if now > usual * 5 / 2 && now > usual + 200)
    }

    /// Remember when it got slow. Gives what to write down once it is over, unless it was short.
    pub fn follow(&self, slow: bool, reason: String, time: u64) -> Option<String> {
        let mut w = self.0.borrow_mut();
        if slow {
            let (_, why) = w.slow.get_or_insert((time, String::new()));
            if !reason.is_empty() {
                *why = reason;
            }
            return None;
        }
        let (since, why) = w.slow.take()?;
        let minutes = (time - since) / 60;
        (minutes >= 2).then(|| format!("Internet was slow for {minutes} minutes{}", if why.is_empty() { why } else { format!(": {why}") }))
    }

    pub fn describe(&self) -> Value {
        let (now, usual) = self.times();
        let [down, up] = self.rates();
        let c = self.culprit();
        json!({
            "slow": self.slow(), "silent": self.silent(), "ms": now, "usual": usual, "down": down, "up": up,
            "culprit": c.map(|c| json!({"ip": c.ip, "service": c.service, "upload": c.upload, "rate": c.rate, "share": c.share}))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connections(phone: u64, tv: u64) -> Value {
        json!({"connections": [
            {"id": "a", "upload": phone, "download": 0, "metadata": {"sourceIP": "10.0.0.2", "host": "backup.googleapis.com"}},
            {"id": "b", "upload": 0, "download": tv, "metadata": {"sourceIP": "10.0.0.3", "host": "r1---sn.googlevideo.com"}}
        ]})
    }

    #[test]
    fn names_people_know() {
        assert_eq!(service("backup.googleapis.com"), "Google backup");
        assert_eq!(service("r5---sn-x.googlevideo.com"), "YouTube");
        assert_eq!(service("notyoutube.com"), "notyoutube.com");
        assert_eq!(service("a.b.example.com"), "example.com");
    }

    #[test]
    fn a_backup_that_fills_the_line_is_named_and_written_down() {
        let s = Status::default();
        for _ in 0..80 {
            s.answered(Some(100));
        }
        assert!(!s.slow() && s.culprit().is_none());
        for second in 0..60 {
            s.record(&connections(second * 500_000, second * 40_000));
        }
        for _ in 0..3 {
            s.answered(Some(900));
        }
        let c = s.culprit().unwrap();
        assert_eq!((c.ip.as_str(), c.service.as_str(), c.upload), ("10.0.0.2", "Google backup", true));
        assert!(s.slow() && c.share > 0.9 && (400_000.0..=500_000.0).contains(&c.rate), "{c:?}");
        assert_eq!(s.times(), (Some(900), Some(100)));
        assert_eq!(s.follow(true, "why".into(), 1000), None);
        assert_eq!(s.follow(false, String::new(), 1300).unwrap(), "Internet was slow for 5 minutes: why");
        s.answered(None);
        s.answered(None);
        assert!(s.silent());
        for _ in 0..60 {
            s.record(&connections(0, 0));
        }
        assert!(s.culprit().is_none());
    }
}
