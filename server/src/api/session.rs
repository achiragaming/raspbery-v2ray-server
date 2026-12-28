use super::{Fail, Res};
use crate::{
    app::App,
    auth::{SESSION_SECS, Visitor},
    engine,
};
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

/// Edge and Opera also say Chrome, and everything says Safari.
fn browser(agent: &str) -> String {
    let named = |known: &[(&str, &'static str)]| known.iter().find(|(mark, _)| agent.contains(mark)).map(|(_, name)| *name);
    let program = named(&[
        ("Edg", "Edge"),
        ("OPR/", "Opera"),
        ("SamsungBrowser", "Samsung Internet"),
        ("Firefox", "Firefox"),
        ("FxiOS", "Firefox"),
        ("Chrome", "Chrome"),
        ("CriOS", "Chrome"),
        ("Safari", "Safari"),
    ]);
    let system = named(&[
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Android", "Android"),
        ("Windows", "Windows"),
        ("Mac OS", "Mac"),
        ("CrOS", "ChromeOS"),
        ("Linux", "Linux"),
    ]);
    match (program, system) {
        (Some(program), Some(system)) => format!("{program} on {system}"),
        (Some(one), None) | (None, Some(one)) => one.into(),
        (None, None) => "Unknown browser".into(),
    }
}

fn visitor(request: &Request) -> Visitor {
    Visitor {
        browser: browser(request.headers.get("user-agent").unwrap_or("")),
        from: outside(request).map(|a| format!("{a}{}", place(request))),
    }
}

/// The country, as Cloudflare sees it.
fn place(request: &Request) -> String {
    request.headers.get("cf-ipcountry").filter(|c| c.len() == 2).map(|c| format!(", {c}")).unwrap_or_default()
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
    if let Some(t) = token(request).filter(|t| app.auth.renew(t, visitor(request))) {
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
    open(request, app.auth.setup(&c.code, &c.password, visitor(request)).await, cookie)
}

pub async fn login(app: &App, request: &Request, c: Creds, cookie: &mut Option<String>) -> Res {
    let who = visitor(request);
    let result = match (outside(request), who.from.clone()) {
        (Some(address), Some(from)) => {
            let (result, waits) = app.auth.login_from(address, &c.password, &c.code, who).await;
            if let Ok(Some(_)) = result {
                app.monitor.note(None, format!("Signed in from outside home ({from})"));
            } else if waits {
                app.monitor.note(Some(false), format!("Someone outside home failed to sign in 5 times ({from})"));
            }
            result
        }
        _ => {
            let browser = who.browser.clone();
            let result = app.auth.login(&c.password, &c.code, who).await;
            if let Ok(Some(_)) = result {
                app.monitor.note(None, format!("Signed in at home ({browser})"));
            }
            result
        }
    };
    match result? {
        Some(token) => open(request, Ok(token), cookie),
        None => Ok(json!({"code": true})),
    }
}

pub fn sessions(app: &App, request: &Request) -> Res {
    Ok(json!(app.auth.sessions(token(request).unwrap_or(""))))
}

pub fn sign_out(app: &App, id: &str) -> Res {
    app.auth.sign_out(id);
    Ok(json!({"ok": true}))
}

pub fn sign_out_others(app: &App, request: &Request) -> Res {
    app.auth.sign_out_others(token(request).unwrap_or(""));
    Ok(json!({"ok": true}))
}

#[derive(Deserialize)]
pub struct Proof {
    #[serde(default)]
    password: String,
    #[serde(default)]
    code: String,
}

pub fn second(app: &App) -> Res {
    let left = app.auth.second();
    Ok(json!({"on": left.is_some(), "recovery": left, "password": !app.auth.is_open()}))
}

pub async fn offer_second(app: &App, p: Proof) -> Res {
    let (secret, link) = app.auth.offer_second(&p.password).await?;
    Ok(json!({"secret": secret, "link": link}))
}

pub fn accept_second(app: &App, p: Proof) -> Res {
    let codes = app.auth.accept_second(&p.code)?;
    app.monitor.note(None, "Two-step sign-in was turned on".into());
    Ok(json!({"recovery": codes}))
}

pub async fn drop_second(app: &App, p: Proof) -> Res {
    app.auth.drop_second(&p.password, &p.code).await?;
    app.monitor.note(None, "Two-step sign-in was turned off".into());
    Ok(json!({"ok": true}))
}

pub async fn password(app: &App, request: &Request, c: Creds, cookie: &mut Option<String>) -> Res {
    if c.password.is_empty() && app.tunnel.is_on() {
        return Err("Turn off remote access first. Without a password anyone could get in".into());
    }
    open(request, app.auth.change(&c.old, &c.password, visitor(request)).await, cookie)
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
    use super::{browser, local};

    #[test]
    fn browsers() {
        for (agent, name) in [
            (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0",
                "Edge on Windows",
            ),
            (
                "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
                "Chrome on Android",
            ),
            (
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1",
                "Safari on iPhone",
            ),
            ("curl/8.9", "Unknown browser"),
        ] {
            assert_eq!(browser(agent), name);
        }
    }

    #[test]
    fn local_names() {
        assert!(["192.168.8.3:8088", "gateway", "localhost:8088", "gw.lan:8088"].iter().all(|h| local(h)));
        assert!(["evil.com", "evil.com:8088", "192.168.8.3.evil.com", "notlan.com"].iter().all(|h| !local(h)));
    }
}
