use super::{Res, done};
use crate::{
    app::App,
    tunnel::{Wanted, token},
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct Change {
    on: bool,
    /// Whatever was copied from Cloudflare's website. Empty for a random address.
    #[serde(default)]
    token: String,
    #[serde(default)]
    password: String,
}

pub async fn set(app: &App, c: Change) -> Res {
    if !c.on {
        app.tunnel.set(Wanted::default())?;
        app.monitor.note(None, "Remote access was turned off".into());
        return done(None);
    }
    if app.auth.is_open() {
        return Err("Set a dashboard password first. Without one anyone could get in".into());
    }
    let found = token(&c.token);
    if found.is_none() && !c.token.trim().is_empty() {
        return Err("There is no tunnel token in that text. Copy the whole command from Cloudflare".into());
    }
    app.auth.confirm(&c.password).await?;
    app.tunnel.set(Wanted { on: true, token: found.unwrap_or_default() })?;
    app.monitor.note(None, "Remote access was turned on".into());
    done(None)
}
