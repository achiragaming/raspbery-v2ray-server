use super::{Fail, Res, done, session::Creds};
use crate::{
    app::App,
    auth,
    docker::CONTAINERS,
    pihole::Pihole,
    pihole_backups,
    state::{self, ClashSettings, PiholeSettings},
};
use gateway_runtime::spawn;
use serde::Deserialize;
use serde_json::json;
use std::rc::Rc;

#[derive(Deserialize)]
pub struct NewSettings {
    clash: ClashSettings,
    pihole: PiholeSettings,
}

pub async fn settings(app: &App) -> Res {
    let st = app.state();
    let drift = app.pihole.drift(&st, &app.cfg).await;
    Ok(json!({
        "clash": st.clash, "pihole": st.pihole, "subnet": app.cfg.lan_subnet,
        "clash_ip": app.cfg.clash_ip, "pihole_ip": app.cfg.pihole_ip,
        "wanted": Pihole::wanted(&st, &app.cfg), "drift": drift.as_ref().ok(), "drift_error": drift.as_ref().err()
    }))
}

pub async fn set_settings(app: &App, n: NewSettings) -> Res {
    done(
        app.update(|s| {
            s.clash = n.clash;
            s.pihole = n.pihole;
            Ok(())
        })
        .await?,
    )
}

pub async fn sync(app: &App) -> Res {
    app.sync_now().await?;
    done(None)
}

pub fn show_pihole_password(app: &App) -> Res {
    Ok(json!({"password": *app.pihole.password.borrow()}))
}

pub async fn set_pihole_password(app: &App, c: Creds) -> Res {
    auth::check_strength(&c.password)?;
    if c.password.starts_with('-') || c.password.chars().any(char::is_control) {
        return Err("The password can't start with a dash".into());
    }
    let _g = app.change.lock().await;
    app.pihole.logout().await;
    let old = app.pihole.password.replace(c.password.clone());
    if let Err(e) = app.give_password(&c.password).await {
        *app.pihole.password.borrow_mut() = old;
        return Err(e.into());
    }
    state::write_atomic(&app.cfg.data_dir.join("pihole-password"), c.password.as_bytes()).map_err(|e| e.to_string())?;
    done(None)
}

pub fn show_clash_password(app: &App) -> Res {
    Ok(json!({"password": *app.clash.secret.borrow()}))
}

pub async fn set_clash_password(app: &App, c: Creds) -> Res {
    auth::check_strength(&c.password)?;
    if !c.password.chars().all(|c| c.is_ascii_graphic()) {
        return Err("Use letters, digits and symbols, without spaces".into());
    }
    app.set_clash_secret(c.password).await?;
    done(None)
}

pub async fn logs(app: &App, name: &str) -> Res {
    Ok(json!({"text": app.docker.logs(name).await?}))
}

/// The machine everything runs on.
pub async fn power(app: &App, action: &str) -> Res {
    if !["reboot", "poweroff"].contains(&action) {
        return Err(Fail(404, "Not found".into()));
    }
    app.docker.power(action).await?;
    done(None)
}

/// Goes on in the background, and the list of containers shows how far it is.
pub fn update_container(app: &Rc<App>, name: &str) -> Res {
    if !CONTAINERS.contains(&name) {
        return Err(Fail(404, "Not found".into()));
    }
    if app.engine.busy(name) {
        return Err("Already on it".into());
    }
    let (app, name) = (app.clone(), name.to_string());
    spawn(async move { app.engine.update(&app, &name).await });
    done(None)
}

pub async fn container(app: &App, name: &str, action: &str) -> Res {
    if app.engine.busy(name) {
        return Err("It is being updated. Try again in a minute".into());
    }
    app.docker.action(name, action).await?;
    done(None)
}

pub fn backups(app: &App) -> Res {
    Ok(json!({"dashboard": state::list_backups(&app.cfg.data_dir), "pihole": pihole_backups::list(app)}))
}

pub async fn restore_pihole(app: &App, id: &str) -> Res {
    pihole_backups::restore(app, id.parse().map_err(|_| "Unknown backup")?).await?;
    done(app.sync_now().await.err())
}

pub async fn restore(app: &App, id: &str) -> Res {
    let id = id.parse().map_err(|_| "Unknown backup".to_string())?;
    let old = state::load_backup(&app.cfg.data_dir, id)?.at_home_in(&app.cfg.lan_subnet)?;
    done(
        app.update(|s| {
            *s = old;
            Ok(())
        })
        .await?,
    )
}
