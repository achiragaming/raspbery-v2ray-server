//! New versions of the dashboard, from the releases on GitHub. Nothing is asked or installed until someone wants it.
use crate::{app::App, clash::now, engine};
use gateway_runtime::{Either, race, sleep, spawn_blocking};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    cell::{Cell, RefCell},
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};

const REPO: &str = "achiragaming/raspbery-v2ray-server";
const FILE: &str = "gateway-install.sh";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const FRESH_SECS: u64 = 10 * 60;
const DOWNLOAD_SECS: u64 = 30 * 60;
const MAX_BYTES: u64 = 1 << 30;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Release {
    version: String,
    notes: String,
    published: String,
    size: u64,
    #[serde(skip)]
    sha256: String,
}

#[derive(Default)]
pub struct Updates {
    latest: RefCell<Option<Release>>,
    checked: Cell<u64>,
    looking: Cell<bool>,
    /// What it is doing right now, and how far it is.
    step: RefCell<Option<(&'static str, Option<u64>)>>,
    problem: RefCell<Option<String>>,
}

/// `1.10.0` is newer than `1.9.2`.
fn number(version: &str) -> Option<Vec<u32>> {
    let parts: Option<Vec<u32>> = version.split('.').map(|p| p.parse().ok()).collect();
    parts.filter(|p| p.len() == 3)
}

/// GitHub counts the file's checksum itself. A release without one can't be installed.
fn release(v: &Value) -> Result<Release, String> {
    let odd = || "The newest release has nothing to install".to_string();
    let version = v["tag_name"].as_str().and_then(|t| t.strip_prefix('v')).filter(|t| number(t).is_some()).ok_or_else(odd)?;
    let file = v["assets"].as_array().into_iter().flatten().find(|a| a["name"] == FILE).ok_or_else(odd)?;
    let sha256 = file["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")).filter(|d| d.len() == 64).ok_or_else(odd)?;
    Ok(Release {
        version: version.into(),
        notes: v["body"].as_str().unwrap_or("").chars().take(8000).collect(),
        published: v["published_at"].as_str().unwrap_or("").into(),
        size: file["size"].as_u64().filter(|s| *s > 0 && *s < MAX_BYTES).ok_or_else(odd)?,
        sha256: sha256.into(),
    })
}

fn checksum(path: &Path) -> io::Result<String> {
    let (mut file, mut hash, mut piece) = (File::open(path)?, Sha256::new(), vec![0; 1 << 20]);
    loop {
        match file.read(&mut piece)? {
            0 => return Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect()),
            n => hash.update(&piece[..n]),
        }
    }
}

fn folder(app: &App) -> PathBuf {
    app.cfg.data_dir.join("update")
}

impl Updates {
    fn newer(&self) -> Option<Release> {
        self.latest.borrow().clone().filter(|r| number(&r.version) > number(VERSION))
    }

    pub fn show(&self, app: &App) -> Value {
        json!({
            "version": VERSION, "latest": *self.latest.borrow(), "newer": self.newer().is_some(), "looking": self.looking.get(),
            "step": self.step.borrow().map(|(text, percent)| json!({"text": text, "percent": percent})),
            "problem": *self.problem.borrow(), "card": app.cfg.card
        })
    }

    /// Docker's helper runs in the machine's own network, so this never goes through Clash.
    pub async fn check(&self, app: &App, now_please: bool) -> Result<(), String> {
        if self.step.borrow().is_some() || (!now_please && now() < self.checked.get() + FRESH_SECS) {
            return Ok(());
        }
        self.checked.set(now());
        self.looking.set(true);
        let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
        let answer = app.docker.on_host("wget -q -T 15 -O - \"$URL\" 2>&1", &[format!("URL={url}")]).await;
        self.looking.set(false);
        let answer = answer?;
        let found = match serde_json::from_str::<Value>(&answer) {
            Ok(v) => release(&v).map(Some),
            Err(_) if answer.contains("404") => Ok(None),
            Err(_) => Err("GitHub doesn't answer".into()),
        };
        self.problem.replace(found.as_ref().err().cloned());
        if let Ok(found) = found {
            self.latest.replace(found);
        }
        Ok(())
    }

    pub fn start(&self, app: &Rc<App>) -> Result<(), String> {
        if cfg!(not(target_arch = "x86_64")) {
            return Err("Releases are only made for x86 computers. Build it from the source instead".into());
        }
        if self.step.borrow().is_some() {
            return Err("It is already updating".into());
        }
        let new = self.newer().ok_or("This is the newest version")?;
        self.problem.replace(None);
        self.step.replace(Some(("Downloading", Some(0))));
        let app = app.clone();
        gateway_runtime::spawn(async move {
            let u = &app.updates;
            if let Err(e) = u.install(&app, &new).await {
                eprintln!("[dashboard] update: {e}");
                let _ = fs::remove_dir_all(folder(&app));
                u.problem.replace(Some(e));
                u.step.replace(None);
            }
        });
        Ok(())
    }

    async fn install(&self, app: &App, new: &Release) -> Result<(), String> {
        let (inside, file) = (folder(app), folder(app).join(FILE));
        let _ = fs::remove_dir_all(&inside);
        fs::create_dir_all(&inside).map_err(|e| e.to_string())?;
        let outside = format!("{}/update", engine::outside(&app.docker, &app.cfg.data_dir).await?);
        let url = format!("https://github.com/{REPO}/releases/download/v{}/{FILE}", new.version);
        let progress = async {
            loop {
                sleep(Duration::from_millis(500)).await;
                let got = fs::metadata(&file).map_or(0, |m| m.len());
                self.step.replace(Some(("Downloading", Some((got * 100 / new.size).min(100)))));
            }
        };
        let output = match race(app.docker.fetch(&url, &outside, FILE, Duration::from_secs(DOWNLOAD_SECS)), progress).await {
            Either::Left(result) => result?,
            Either::Right(()) => unreachable!("the progress never ends"),
        };
        self.step.replace(Some(("Checking", None)));
        let got = spawn_blocking(move || checksum(&file)).await.map_err(|e| e.to_string())?;
        match got {
            Ok(sum) if sum == new.sha256 => {}
            Ok(_) if output.trim().is_empty() => return Err("The download isn't what GitHub says it is, so it was thrown away".into()),
            _ => return Err("The download from GitHub broke off".into()),
        }
        self.step.replace(Some(("Installing", None)));
        // Takes the place of this container, and puts it back if the new one doesn't work.
        app.docker.run_installer(&outside, FILE).await?;
        sleep(Duration::from_secs(180)).await;
        Err("The update didn't start".into())
    }

    /// The installer leaves how it went, for whichever version runs afterwards.
    pub async fn run(&self, app: &App) {
        let done = folder(app).join("result");
        loop {
            if let Ok(result) = fs::read_to_string(&done) {
                if result.trim() == "0" {
                    app.monitor.note(Some(true), format!("The dashboard was updated to {VERSION}"));
                } else {
                    let log = fs::read_to_string(folder(app).join("log")).unwrap_or_default();
                    eprintln!("[dashboard] the update failed:\n{}", log.trim_end());
                    let text = format!("The update didn't work, so {VERSION} is back");
                    app.monitor.note(Some(false), text.clone());
                    self.problem.replace(Some(text));
                }
                self.step.replace(None);
                if let Err(e) = fs::remove_dir_all(folder(app)) {
                    eprintln!("[dashboard] cleaning up after the update: {e}");
                    return;
                }
            }
            sleep(Duration::from_secs(2)).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_and_releases() {
        assert!(number("1.10.0") > number("1.9.2") && number(VERSION).is_some());
        assert!(["1.0", "1.0.0-beta", "", "1.0.x"].iter().all(|v| number(v).is_none()));
        let sum = "a".repeat(64);
        let mut v = json!({
            "tag_name": "v1.2.0", "body": "- new", "published_at": "2026-12-28T10:00:00Z",
            "assets": [{"name": FILE, "size": 9, "digest": format!("sha256:{sum}")}]
        });
        let r = release(&v).unwrap();
        assert_eq!((r.version.as_str(), r.size, r.sha256.as_str()), ("1.2.0", 9, sum.as_str()));
        v["assets"][0]["digest"] = Value::Null;
        assert!(release(&v).is_err());
        assert!(release(&json!({"tag_name": "v1.2.0;reboot"})).is_err());
    }
}
