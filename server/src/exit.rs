//! What websites see of this network: the address behind the VPN, and where it is.
use crate::{app::App, clash::now, state::VPN};
use gateway_runtime::sleep;
use serde::Serialize;
use serde_json::Value;
use std::{cell::RefCell, time::Duration};

const LOOK: Duration = Duration::from_secs(5);
const AGAIN_SECS: u64 = 30 * 60;
const RETRY_SECS: u64 = 60;
/// Without encryption, as Clash's test port only takes that. It learns nothing but the address it is asked from.
const PLACE: (&str, &str) = ("ip-api.com", "/json/?fields=status,countryCode,city,isp,query");
/// Cloudflare, and IPv4 only like the one above, so that the two addresses can be compared.
const TRACE: (&str, &str) = ("ipv4.icanhazip.com", "/cdn-cgi/trace");

#[derive(Clone, Default, Serialize, Debug, PartialEq)]
pub struct Place {
    address: String,
    /// Two letters.
    country: String,
    city: String,
    provider: String,
}

#[derive(Default, Serialize)]
pub struct Exit {
    seen: RefCell<Option<Place>>,
    /// Your own address, which the VPN hides.
    home: RefCell<Option<Place>>,
}

/// Goes on a page, so anything odd is left out.
fn word(v: &Value) -> String {
    v.as_str().unwrap_or("").chars().filter(|c| !c.is_control()).take(60).collect()
}

fn place(body: &[u8]) -> Option<Place> {
    let v: Value = serde_json::from_slice(body).ok()?;
    (v["status"] == "success").then(|| Place {
        address: word(&v["query"]),
        country: word(&v["countryCode"]),
        city: word(&v["city"]),
        provider: word(&v["isp"]),
    })
}

fn trace(body: &[u8]) -> Option<Place> {
    let text = std::str::from_utf8(body).ok()?;
    let line = |key: &str| text.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix('=')).map(|v| word(&v.into()));
    Some(Place { address: line("ip")?, country: line("loc")?, ..Place::default() })
}

impl Exit {
    pub async fn run(&self, app: &App) {
        let (mut through, mut next) = (String::new(), 0);
        loop {
            let state = app.state();
            let hidden_only = state.protect.vpn_only;
            let via = app.clash.exit(VPN).await.unwrap_or_default();
            let key = format!("{via} {hidden_only}");
            if key != through {
                // The old one would be wrong now.
                self.seen.replace(None);
                (through, next) = (key, 0);
            }
            if !via.is_empty() && now() >= next {
                let seen = app.clash.ask(VPN, PLACE.0, PLACE.1).await.ok().and_then(|b| place(&b));
                // With the kill switch on, nothing asks without the VPN.
                let home = if hidden_only { None } else { app.clash.ask("DIRECT", TRACE.0, TRACE.1).await.ok().and_then(|b| trace(&b)) };
                next = now() + if seen.is_some() { AGAIN_SECS } else { RETRY_SECS };
                self.seen.replace(seen);
                self.home.replace(home);
            }
            sleep(LOOK).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_both_answers() {
        let p = place(br#"{"status":"success","countryCode":"SG","city":"Singapore","isp":"Example\u0007 Hosting","query":"203.0.113.7"}"#)
            .unwrap();
        assert_eq!((p.address.as_str(), p.country.as_str(), p.provider.as_str()), ("203.0.113.7", "SG", "Example Hosting"));
        assert!(place(br#"{"status":"fail"}"#).is_none() && place(b"<html>").is_none());
        let t = trace(b"fl=1\nip=198.51.100.4\nts=1\nloc=LK\n").unwrap();
        assert_eq!((t.address.as_str(), t.country.as_str()), ("198.51.100.4", "LK"));
        assert!(trace(b"nope").is_none());
    }
}
