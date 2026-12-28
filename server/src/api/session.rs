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

pub fn signed_in(app: &App, request: &Request) -> bool {
    if app.auth.is_open() {
        return request.headers.get("host").is_some_and(local);
    }
    token(request).is_some_and(|t| app.auth.valid(t))
}

fn keep(token: &str) -> Option<String> {
    Some(format!("gateway-session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_SECS}"))
}

fn open(token: Result<String, String>, cookie: &mut Option<String>) -> Res {
    *cookie = keep(&token.map_err(Fail::from)?);
    Ok(json!({"ok": true}))
}

pub fn me(app: &App, request: &Request, cookie: &mut Option<String>) -> Res {
    if let Some(t) = token(request).filter(|t| app.auth.renew(t)) {
        *cookie = keep(t);
    }
    Ok(
        json!({"setup": app.auth.needs_setup(), "signed_in": signed_in(app, request), "open": app.auth.is_open(), "installed": engine::ready(app)}),
    )
}

pub async fn setup(app: &App, c: Creds, cookie: &mut Option<String>) -> Res {
    open(app.auth.setup(&c.code, &c.password).await, cookie)
}

pub async fn login(app: &App, c: Creds, cookie: &mut Option<String>) -> Res {
    open(app.auth.login(&c.password).await, cookie)
}

pub async fn password(app: &App, c: Creds, cookie: &mut Option<String>) -> Res {
    open(app.auth.change(&c.old, &c.password).await, cookie)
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
