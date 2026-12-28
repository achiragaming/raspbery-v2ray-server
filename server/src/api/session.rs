use super::{Fail, Res};
use crate::{app::App, auth::SESSION_SECS, engine};
use gateway_http::server::Request;
use serde::Deserialize;
use serde_json::json;
use std::net::Ipv4Addr;

#[derive(Deserialize)]
pub struct Creds {
    #[serde(default)]
    code: String,
    #[serde(default)]
    old: String,
    pub password: String,
}

fn token(request: &Request) -> Option<&str> {
    request.headers.get("cookie")?.split(';').find_map(|c| c.trim().strip_prefix("gateway-session="))
}

/// An address on the home network. A website can point its own name at this address, but can't fake the name in the request.
fn local(host: &str) -> bool {
    let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
    name.parse::<Ipv4Addr>().is_ok()
        || !name.contains('.')
        || [".lan", ".local", ".home", ".home.arpa"].iter().any(|end| name.ends_with(end))
}

/// The visitor's address when they come through the tunnel. Cloudflare always sets it.
fn outside(request: &Request) -> Option<&str> {
    request.headers.get("cf-connecting-ip")
}

pub fn signed_in(app: &App, request: &Request) -> bool {
    if app.auth.is_open() {
        return outside(request).is_none() && request.headers.get("host").is_some_and(local);
    }
    token(request).is_some_and(|t| app.auth.valid(t))
}

fn keep(request: &Request, token: &str) -> Option<String> {
    let secure = if outside(request).is_some() { "; Secure" } else { "" };
    Some(format!("gateway-session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_SECS}{secure}"))
}

fn open(request: &Request, token: Result<String, String>, cookie: &mut Option<String>) -> Res {
    *cookie = keep(request, &token.map_err(Fail::from)?);
    Ok(json!({"ok": true}))
}

pub fn me(app: &App, request: &Request, cookie: &mut Option<String>) -> Res {
    if let Some(t) = token(request).filter(|t| app.auth.renew(t)) {
        *cookie = keep(request, t);
    }
    Ok(
        json!({"setup": app.auth.needs_setup(), "signed_in": signed_in(app, request), "open": app.auth.is_open(), "installed": engine::ready(app)}),
    )
}

pub async fn setup(app: &App, request: &Request, c: Creds, cookie: &mut Option<String>) -> Res {
    if outside(request).is_some() {
        return Err("The first password can only be set at home".into());
    }
    open(request, app.auth.setup(&c.code, &c.password).await, cookie)
}

pub async fn login(app: &App, request: &Request, c: Creds, cookie: &mut Option<String>) -> Res {
    let Some(address) = outside(request) else {
        return open(request, app.auth.login(&c.password).await, cookie);
    };
    let (result, waits) = app.auth.login_from(address, &c.password).await;
    let place = request.headers.get("cf-ipcountry").filter(|c| c.len() == 2).map(|c| format!(", {c}")).unwrap_or_default();
    if result.is_ok() {
        app.monitor.note(None, format!("Signed in from outside home ({address}{place})"));
    } else if waits {
        app.monitor.note(Some(false), format!("Someone outside home tried 5 wrong passwords ({address}{place})"));
    }
    open(request, result, cookie)
}

pub async fn password(app: &App, request: &Request, c: Creds, cookie: &mut Option<String>) -> Res {
    if c.password.is_empty() && app.tunnel.is_on() {
        return Err("Turn off remote access first. Without a password anyone could get in".into());
    }
    open(request, app.auth.change(&c.old, &c.password).await, cookie)
}

pub fn logout(app: &App, request: &Request, cookie: &mut Option<String>) -> Res {
    if let Some(t) = token(request) {
        app.auth.logout(t);
    }
    *cookie = Some("gateway-session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0".into());
    Ok(json!({"ok": true}))
}

#[cfg(test)]
mod tests {
    use super::local;

    #[test]
    fn local_names() {
        assert!(["192.168.8.3:8088", "gateway", "localhost:8088", "gw.lan:8088"].iter().all(|h| local(h)));
        assert!(["evil.com", "evil.com:8088", "192.168.8.3.evil.com", "notlan.com"].iter().all(|h| !local(h)));
    }
}
