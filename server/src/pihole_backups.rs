//! One backup of Pi-hole's lists, domains, groups and settings a day. The queries aren't part of it.
use crate::{app::App, auth::random_token, engine, pihole::refusal, state::stamps, state::write_atomic};
use gateway_runtime::sleep;
use serde_json::Value;
use std::{
    fs,
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const KEEP: usize = 7;
const DAY_MS: u64 = 24 * 3600 * 1000;

fn folder(app: &App) -> PathBuf {
    app.cfg.data_dir.join("pihole-backups")
}

pub fn list(app: &App) -> Vec<u64> {
    stamps(&folder(app), ".zip")
}

pub async fn run(app: &App) {
    loop {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        let due = list(app).first().is_none_or(|last| last + DAY_MS <= now);
        if due
            && engine::ready(app)
            && let Err(e) = save(app, now).await
        {
            eprintln!("[dashboard] backing up Pi-hole: {e}");
        }
        sleep(Duration::from_secs(600)).await;
    }
}

async fn save(app: &App, id: u64) -> Result<(), String> {
    let answer = app.pihole.forward("GET", "/api/teleporter".into(), "", &[]).await?;
    if !answer.is_ok() || !answer.body.starts_with(b"PK") {
        return Err("it sent no backup".into());
    }
    let folder = folder(app);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    write_atomic(&folder.join(format!("{id}.zip")), &answer.body).map_err(|e| e.to_string())?;
    for old in list(app).into_iter().skip(KEEP) {
        let _ = fs::remove_file(folder.join(format!("{old}.zip")));
    }
    Ok(())
}

pub async fn restore(app: &App, id: u64) -> Result<(), String> {
    let file = fs::read(folder(app).join(format!("{id}.zip"))).map_err(|_| "That backup no longer exists")?;
    let mark = random_token(16);
    let mut body = format!(
        "--{mark}\r\ncontent-disposition: form-data; name=\"file\"; filename=\"backup.zip\"\r\ncontent-type: application/zip\r\n\r\n"
    )
    .into_bytes();
    body.extend(file);
    body.extend(format!("\r\n--{mark}--\r\n").into_bytes());
    let kind = format!("multipart/form-data; boundary={mark}");
    let answer = app.pihole.forward("POST", "/api/teleporter".into(), &kind, &body).await?;
    if answer.is_ok() { Ok(()) } else { Err(refusal(&serde_json::from_slice(&answer.body).unwrap_or(Value::Null))) }
}
