//! Check the public IPv4 of one selected route only when requested.
use super::Res;
use crate::{app::App, state::MAIN_LINE};
use serde::Deserialize;
use serde_json::json;
use std::net::Ipv4Addr;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Route {
    Line(String),
    Group(String),
}

fn address(body: &[u8]) -> Option<Ipv4Addr> {
    std::str::from_utf8(body).ok()?.lines().find_map(|l| l.strip_prefix("ip=")?.parse().ok())
}

pub async fn lookup(app: &App, route: Route) -> Res {
    let target = match route {
        Route::Line(name) if name == MAIN_LINE => "DIRECT".to_owned(),
        Route::Line(name) if app.lines.ready().iter().any(|(line, _)| line == &name) => format!("DIRECT/{name}"),
        Route::Group(name) if app.state().groups.iter().any(|g| g.name == name) => name,
        _ => return Err("That route is unavailable".into()),
    };
    let body = app.clash.ask(&target, "ipv4.icanhazip.com", "/cdn-cgi/trace").await?;
    Ok(json!({"address": address(&body).ok_or("No public IPv4 returned")?}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_an_ipv4_from_the_trace() {
        assert_eq!(address(b"fl=1\nip=198.51.100.4\nloc=LK\n"), Some(Ipv4Addr::new(198, 51, 100, 4)));
        assert_eq!(address(b"ip=not-an-address"), None);
        assert_eq!(address(b"<html>blocked</html>"), None);
    }
}
