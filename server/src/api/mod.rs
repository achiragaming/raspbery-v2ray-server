mod addresses;
mod assets;
mod clash;
mod configs;
mod device_dns;
mod device_queries;
mod devices;
mod exit;
mod install;
mod lines;
mod lookup;
mod overview;
mod pihole;
mod routing;
mod session;
mod settings;
mod stream;
mod tunnel;
mod updates;
mod usage;

pub use device_dns::resume_due;
pub use devices::hold;

use crate::app::App;
use gateway_http::{
    server::{Request, Response},
    url::decode,
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use std::rc::Rc;

pub struct Fail(u16, String);
pub type Res = Result<Value, Fail>;

impl From<String> for Fail {
    fn from(message: String) -> Self {
        Fail(400, message)
    }
}

impl From<&str> for Fail {
    fn from(message: &str) -> Self {
        Fail(400, message.into())
    }
}

fn done(warning: Option<String>) -> Res {
    Ok(json!({"ok": true, "warning": warning}))
}

fn body<T: DeserializeOwned>(request: &Request) -> Result<T, Fail> {
    serde_json::from_slice(&request.body).map_err(|_| "That request isn't valid".into())
}

/// What a page may load and run. `scripts` are the inline ones it brings, by hash.
fn policy(scripts: &str) -> String {
    format!(
        "default-src 'none'; script-src 'self'{scripts}; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; \
         connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    )
}

pub async fn handle(app: Rc<App>, request: Request) -> Response {
    let path = request.url.path().to_string();
    let mut response = match path.strip_prefix("/api/") {
        Some("stream") => match guard(&app, &request, &["stream"]) {
            Ok(()) => stream::open(&app, request),
            Err(fail) => refuse(fail),
        },
        Some(rest) => answer(&app, &request, rest).await,
        None if path == "/health" => Response::new(200, "text/plain", "ok"),
        None => assets::file(&path),
    };
    if response.headers.get("content-security-policy").is_none() {
        response.headers.set("content-security-policy", &policy(""));
    }
    response.headers.set("x-content-type-options", "nosniff");
    response.headers.set("referrer-policy", "no-referrer");
    if response.headers.get("cache-control").is_none() {
        response.headers.set("cache-control", "no-store");
    }
    response
}

async fn answer(app: &Rc<App>, request: &Request, path: &str) -> Response {
    let path: Vec<String> = path.split('/').map(decode).collect();
    let path: Vec<&str> = path.iter().map(String::as_str).collect();
    let mut cookie = None;
    if let (Ok(()), ["pihole", rest @ ..]) = (guard(app, request, &path), path.as_slice()) {
        return pihole::forward(app, request, rest).await.unwrap_or_else(refuse);
    }
    let result = match guard(app, request, &path) {
        Ok(()) => route(app, request, &path, &mut cookie).await,
        Err(fail) => Err(fail),
    };
    let mut response = match result {
        Ok(value) => Response::new(200, "application/json", value.to_string()),
        Err(fail) => refuse(fail),
    };
    if let Some(cookie) = cookie {
        response.headers.set("set-cookie", &cookie);
    }
    response
}

fn refuse(Fail(status, message): Fail) -> Response {
    Response::new(status, "application/json", json!({"error": message}).to_string())
}

fn guard(app: &App, request: &Request, path: &[&str]) -> Result<(), Fail> {
    let open = matches!(path, ["me" | "login" | "setup"]);
    if !open && !session::signed_in(app, request) {
        return Err(Fail(401, "Sign in first".into()));
    }
    // Other sites can't add this header, so they can't trigger changes from your browser.
    if request.method != "GET" && request.headers.get("x-dashboard").is_none() {
        return Err(Fail(403, "Blocked request".into()));
    }
    Ok(())
}

async fn route(app: &Rc<App>, r: &Request, path: &[&str], cookie: &mut Option<String>) -> Res {
    match (r.method.as_str(), path) {
        ("GET", ["me"]) => session::me(app, r, cookie),
        ("POST", ["setup"]) => session::setup(app, r, body(r)?, cookie).await,
        ("POST", ["login"]) => session::login(app, r, body(r)?, cookie).await,
        ("POST", ["logout"]) => session::logout(app, r, cookie),
        ("POST", ["password"]) => session::password(app, r, body(r)?, cookie).await,

        ("GET", ["sessions"]) => session::sessions(app, r),
        ("DELETE", ["sessions"]) => session::sign_out_others(app, r),
        ("DELETE", ["sessions", id]) => session::sign_out(app, id),
        ("GET", ["two-factor"]) => session::second(app),
        ("POST", ["two-factor"]) => session::offer_second(app, body(r)?).await,
        ("PUT", ["two-factor"]) => session::accept_second(app, body(r)?),
        ("DELETE", ["two-factor"]) => session::drop_second(app, body(r)?).await,

        ("GET", ["install"]) => install::show(app).await,
        ("POST", ["install", "download"]) => install::download(app),
        ("POST", ["install", "check"]) => install::check(app, body(r)?).await,
        ("POST", ["install"]) => install::start(app, body(r)?).await,

        ("POST", ["public-ip"]) => exit::lookup(app, body(r)?).await,
        ("GET", ["overview"]) => overview::overview(app).await,

        ("GET", ["routing"]) => routing::routing(app),
        ("POST", ["default"]) => routing::set_default(app, body(r)?).await,
        ("POST", ["dns-route"]) => routing::set_dns(app, body(r)?).await,
        ("GET", ["nodes"]) => routing::copy_nodes(app, None),
        ("GET", ["nodes", name]) => routing::copy_nodes(app, Some(name)),
        ("POST", ["nodes"]) => routing::add_nodes(app, body(r)?).await,
        ("PUT", ["nodes", name]) => routing::edit_node(app, name, body(r)?).await,
        ("DELETE", ["nodes", name]) => routing::delete_node(app, name).await,
        ("POST", ["groups"]) => routing::set_group(app, None, body(r)?).await,
        ("PUT", ["groups", name]) => routing::set_group(app, Some(name), body(r)?).await,
        ("DELETE", ["groups", name]) => routing::delete_group(app, name).await,
        ("GET", ["rule-sets"]) => clash::rule_sets(app).await,
        ("PUT", ["rule-sets"]) => routing::set_rule_sets(app, body(r)?).await,
        ("POST", ["rule-sets", name]) => clash::refresh_rule_set(app, name).await,
        ("PUT", ["rules"]) => routing::set_rules(app, body(r)?).await,
        ("GET", ["lookup"]) => lookup::lookup(app, &r.url.param("site").unwrap_or_default()).await,

        ("GET", ["devices"]) => devices::devices(app).await,
        ("PUT", ["devices", ip]) => devices::set_device(app, ip, body(r)?).await,

        ("POST", ["devices", ip, "dns-pause"]) => device_dns::pause(app, ip, body::<devices::Pause>(r)?.minutes).await,
        ("POST", ["devices", ip, "pause"]) => devices::pause(app, ip, body(r)?).await,
        ("PUT", ["devices", ip, "sites-only"]) => devices::sites_only(app, ip, body(r)?).await,
        ("GET", ["devices", ip, "queries"]) => device_queries::show(app, ip, r).await,
        ("GET", ["devices", ip, "dns"]) => device_dns::show(app, ip).await,
        ("GET", ["dns-groups"]) => device_dns::all_groups(app).await,
        ("PUT", ["devices", ip, "groups"]) => device_dns::set_groups(app, ip, body(r)?).await,
        ("PUT", ["devices", ip, "dns"]) => device_dns::set(app, ip, r).await,
        ("PUT", ["protect"]) => devices::protect(app, body(r)?).await,
        ("PUT", ["approval"]) => devices::approve(app, body(r)?).await,
        ("PUT", ["ask-first"]) => devices::ask_first(app, body(r)?).await,
        ("PUT", ["schedules"]) => devices::set_schedules(app, body(r)?).await,

        ("GET", ["traffic"]) => clash::traffic(app),
        ("GET", ["live"]) => usage::live(app),
        ("GET", ["usage"]) => usage::usage(app, r),
        ("PUT", ["usage"]) => usage::set_usage(app, body(r)?).await,

        ("GET", ["lines"]) => lines::lines(app).await,
        ("PUT", ["lines"]) => lines::set(app, body(r)?).await,
        ("GET", ["cards"]) => crate::lines::cards(&app.docker, &app.cfg).await.map_err(Into::into),
        ("POST", ["cards", card]) => lines::detect(app, card).await,

        ("GET", ["system"]) => configs::system(app),
        ("GET", ["configs"]) => configs::configs(app),
        ("POST", ["configs"]) => configs::create(app, body(r)?).await,
        ("PUT", ["configs", name]) => configs::rename(app, name, body(r)?).await,
        ("DELETE", ["configs", name]) => configs::delete(app, name).await,
        ("POST", ["configs", name, "use"]) => configs::switch(app, name).await,
        ("GET", ["config-file"]) => configs::yaml(app),

        ("GET", ["proxies"]) => clash::proxies(app).await,
        ("POST", ["proxies", name, "pick"]) => clash::pick(app, name, body(r)?).await,
        ("POST", ["proxies", name, "test"]) => clash::delay(app, name).await,
        ("POST", ["proxies", name, "speed"]) => clash::speed(app, name).await,
        ("GET", ["connections"]) => clash::connections(app).await,
        ("DELETE", ["connections"]) => clash::close(app, None).await,
        ("DELETE", ["connections", id]) => clash::close(app, Some(id)).await,

        ("GET", ["lists-update"]) => Ok(json!({"state": *app.gravity.borrow()})),
        ("POST", ["lists-update"]) => pihole::update_lists(app),

        ("GET", ["addresses"]) => addresses::show(app),
        ("PUT", ["addresses"]) => addresses::change(app, body(r)?).await,

        ("GET", ["updates"]) => updates::show(app, r).await,
        ("POST", ["updates", "check"]) => updates::check(app).await,
        ("POST", ["updates"]) => updates::start(app),

        ("GET", ["tunnel"]) => app.tunnel.show(app).await.map_err(Into::into),
        ("PUT", ["tunnel"]) => tunnel::set(app, body(r)?).await,

        ("GET", ["settings"]) => settings::settings(app).await,
        ("PUT", ["settings"]) => settings::set_settings(app, body(r)?).await,
        ("POST", ["sync"]) => settings::sync(app).await,
        ("GET", ["pihole-password"]) => settings::show_pihole_password(app),
        ("POST", ["pihole-password"]) => settings::set_pihole_password(app, body(r)?).await,
        ("GET", ["clash-password"]) => settings::show_clash_password(app),
        ("POST", ["clash-password"]) => settings::set_clash_password(app, body(r)?).await,
        ("GET", ["containers", name, "logs"]) => settings::logs(app, name).await,
        ("POST", ["containers", name, "update"]) => settings::update_container(app, name),
        ("POST", ["containers", name, action]) => settings::container(app, name, action).await,
        ("POST", ["power", action]) => settings::power(app, action).await,
        ("GET", ["backups"]) => settings::backups(app),
        ("POST", ["backups", "pihole", id]) => settings::restore_pihole(app, id).await,
        ("POST", ["backups", id]) => settings::restore(app, id).await,

        _ => Err(Fail(404, "Not found".into())),
    }
}
