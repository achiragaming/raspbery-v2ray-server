//! Whether the internet works well right now, and if not, who or what is in the way. In words for everyone.
use crate::usage::site;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    collections::{BTreeMap, HashMap, VecDeque},
    net::IpAddr,
};

/// Rates are averages over about this many seconds, so that a short burst is no news.
const SMOOTH: f64 = 10.0;
/// One response time a minute, for a day.
const REMEMBER: usize = 1440;
/// Enough response times to know what is usual.
const ENOUGH: usize = 10;
/// In bytes a second. Less can't fill a line.
const BUSY: f64 = 60_000.0;

/// What someone does there, and the name that goes with it. The first match by the end of the host name counts.
const SERVICES: [(&str, Kind, &str); 41] = [
    ("backup.googleapis.com", Kind::Backup, "Google"),
    ("photos.googleapis.com", Kind::Backup, "Google Photos"),
    ("photosdata-pa.googleapis.com", Kind::Backup, "Google Photos"),
    ("photoslibrary.googleapis.com", Kind::Backup, "Google Photos"),
    ("icloud-content.com", Kind::Backup, "iCloud"),
    ("icloud.com", Kind::Backup, "iCloud"),
    ("onedrive.live.com", Kind::Backup, "OneDrive"),
    ("1drv.com", Kind::Backup, "OneDrive"),
    ("sharepoint.com", Kind::Backup, "OneDrive"),
    ("dropbox.com", Kind::Backup, "Dropbox"),
    ("dropboxusercontent.com", Kind::Backup, "Dropbox"),
    ("googlevideo.com", Kind::Watch, "YouTube"),
    ("youtube.com", Kind::Watch, "YouTube"),
    ("nflxvideo.net", Kind::Watch, "Netflix"),
    ("aiv-cdn.net", Kind::Watch, "Prime Video"),
    ("dssott.com", Kind::Watch, "Disney+"),
    ("ttvnw.net", Kind::Watch, "Twitch"),
    ("tiktokcdn.com", Kind::Watch, "TikTok"),
    ("tiktokv.com", Kind::Watch, "TikTok"),
    ("windowsupdate.com", Kind::Update, "Windows"),
    ("delivery.mp.microsoft.com", Kind::Update, "Windows"),
    ("cdn-apple.com", Kind::Update, "Apple"),
    ("gvt1.com", Kind::Update, "Google"),
    ("zoom.us", Kind::Call, "Zoom"),
    ("teams.microsoft.com", Kind::Call, "Teams"),
    ("discord.media", Kind::Call, "Discord"),
    ("drive.google.com", Kind::Other, "Google Drive"),
    ("play.googleapis.com", Kind::Other, "the Play Store"),
    ("mzstatic.com", Kind::Other, "the App Store"),
    ("fbcdn.net", Kind::Other, "Facebook"),
    ("cdninstagram.com", Kind::Other, "Instagram"),
    ("whatsapp.net", Kind::Other, "WhatsApp"),
    ("telegram.org", Kind::Other, "Telegram"),
    ("steamcontent.com", Kind::Other, "Steam"),
    ("steamserver.net", Kind::Other, "Steam"),
    ("epicgames.com", Kind::Other, "Epic Games"),
    ("xboxlive.com", Kind::Other, "Xbox"),
    ("playstation.net", Kind::Other, "PlayStation"),
    ("spotify.com", Kind::Other, "Spotify"),
    ("docker.io", Kind::Other, "Docker"),
    ("github.com", Kind::Other, "GitHub"),
];

#[derive(Clone, Copy)]
enum Kind {
    Backup,
    Watch,
    Update,
    Call,
    Other,
}

/// What a device does there, such as "backing up to iCloud". Goes after "is" and "was".
pub fn doing(host: &str, upload: bool) -> String {
    let known = SERVICES.iter().find(|(end, ..)| host == *end || host.strip_suffix(end).is_some_and(|start| start.ends_with('.')));
    match known {
        Some((_, Kind::Backup, name)) if upload => format!("backing up to {name}"),
        Some((_, Kind::Watch, name)) if !upload => format!("watching {name}"),
        Some((_, Kind::Update, name)) if !upload => format!("downloading {name} updates"),
        Some((_, Kind::Call, name)) => format!("in a {name} call"),
        Some((.., name)) if upload => format!("uploading to {name}"),
        Some((.., name)) => format!("downloading from {name}"),
        // A bare address says nothing to anyone.
        None if host.is_empty() || host.parse::<IpAddr>().is_ok() => if upload { "uploading" } else { "downloading" }.into(),
        None if upload => format!("uploading to {}", site(host)),
        None => format!("downloading from {}", site(host)),
    }
}

/// Servers of one service have many names. This is one name for all of them.
fn key(host: &str) -> String {
    SERVICES
        .iter()
        .find(|(end, ..)| host == *end || host.strip_suffix(end).is_some_and(|start| start.ends_with('.')))
        .map_or_else(|| site(host), |s| s.0.into())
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
    pub doing: String,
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
                let rate = moved.entry((ip.into(), key(host.unwrap_or("")))).or_default();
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
            let ((ip, host), rate) = w.rates.iter().max_by(|a, b| a.1[way].total_cmp(&b.1[way]))?;
            let (rate, share) = (rate[way], rate[way] / total.max(1.0));
            (rate > BUSY && share >= 0.4).then(|| Culprit { ip: ip.clone(), doing: doing(host, way == 1), upload: way == 1, rate, share })
        };
        // A full upload hurts everybody more than a full download, because even answers have to wait for it.
        of(1).or_else(|| of(0))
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

    /// It takes more to become slow than to stay slow, so that it doesn't go back and forth.
    pub fn slow(&self) -> bool {
        let (factor, more) = if self.0.borrow().slow.is_some() { (3, 100) } else { (5, 200) };
        matches!(self.times(), (Some(now), Some(usual)) if now * 2 > usual * factor && now > usual + more)
    }

    /// The devices that use the most right now, each with what it mostly does.
    fn top(&self) -> Vec<Value> {
        let w = self.0.borrow();
        let mut devices: BTreeMap<&str, (Rate, f64, String)> = BTreeMap::new();
        for ((ip, host), [down, up]) in &w.rates {
            let (sum, most, what) = devices.entry(ip).or_default();
            sum[0] += down;
            sum[1] += up;
            if down + up > *most {
                *most = down + up;
                *what = doing(host, up > down);
            }
        }
        let mut list: Vec<_> = devices.into_iter().filter(|(_, (r, ..))| r[0] + r[1] > 2000.0).collect();
        list.sort_by(|a, b| (b.1.0[0] + b.1.0[1]).total_cmp(&(a.1.0[0] + a.1.0[1])));
        list.truncate(3);
        list.into_iter().map(|(ip, ([down, up], _, what))| json!({"ip": ip, "doing": what, "down": down, "up": up})).collect()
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
        let reason = if why.is_empty() { why } else { format!(" while {why}") };
        (minutes >= 2).then(|| format!("Internet was slow for {minutes} minutes{reason}"))
    }

    pub fn describe(&self) -> Value {
        let (now, usual) = self.times();
        let since = self.0.borrow().slow.as_ref().map(|(since, _)| *since);
        json!({
            "slow": self.slow(), "silent": self.silent(), "ms": now, "usual": usual, "since": since, "top": self.top(),
            "culprit": self.culprit().map(|c| json!({"ip": c.ip, "doing": c.doing, "upload": c.upload, "share": c.share}))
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
    fn says_it_like_people_do() {
        assert_eq!(doing("backup.googleapis.com", true), "backing up to Google");
        assert_eq!(doing("r5---sn-x.googlevideo.com", false), "watching YouTube");
        assert_eq!(doing("dl.delivery.mp.microsoft.com", false), "downloading Windows updates");
        assert_eq!(doing("notyoutube.com", false), "downloading from notyoutube.com");
        assert_eq!(doing("a.b.example.com", true), "uploading to example.com");
        assert_eq!(doing("104.29.141.141", true), "uploading");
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
        assert_eq!((c.ip.as_str(), c.doing.as_str(), c.upload), ("10.0.0.2", "backing up to Google", true));
        assert!(s.slow() && c.share > 0.9 && (400_000.0..=500_000.0).contains(&c.rate), "{c:?}");
        assert_eq!(s.times(), (Some(900), Some(100)));
        assert_eq!(s.follow(true, "why".into(), 1000), None);
        assert_eq!(s.follow(false, String::new(), 1300).unwrap(), "Internet was slow for 5 minutes while why");
        assert_eq!(s.describe()["top"][0]["doing"], "backing up to Google");
        s.answered(None);
        s.answered(None);
        assert!(s.silent());
        for _ in 0..60 {
            s.record(&connections(0, 0));
        }
        assert!(s.culprit().is_none());
    }
}
