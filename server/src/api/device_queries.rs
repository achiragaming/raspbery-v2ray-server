//! What one device looked up, summed by site.
use super::Res;
use crate::{app::App, clash::now, usage::site};
use gateway_http::server::Request;
use serde_json::{json, Value};
use std::{cmp::Reverse, collections::HashMap};

const PAGE: usize = 5000;
const PAGES: usize = 20;
const POINTS: u64 = 48;
const SITES: usize = 100;

#[derive(Default)]
struct Count {
    total: u64,
    blocked: u64,
    last: u64,
}

fn blocked(status: &str) -> bool {
    ["GRAVITY", "DENYLIST", "REGEX", "BLOCKED"].iter().any(|s| status.contains(s))
}

pub async fn show(app: &App, ip: &str, request: &Request) -> Res {
    ip.parse::<std::net::IpAddr>().map_err(|_| "That isn't an address")?;
    let days = request.url.param("days").and_then(|d| d.parse().ok()).unwrap_or(1).clamp(1, 30);
    let step = days * 86400 / POINTS;
    let until = (now() / step + 1) * step;
    let from = until - days * 86400;
    let mut points: Vec<(u64, u64)> = vec![(0, 0); POINTS as usize];
    let mut sites: HashMap<String, Count> = HashMap::new();
    let (mut total, mut stopped) = (Count::default(), 0);

    let (from_text, until_text, length) = (from.to_string(), until.to_string(), PAGE.to_string());
    for page in 0..PAGES {
        let start = (page * PAGE).to_string();
        let mut query = vec![("client_ip", ip), ("from", &from_text), ("until", &until_text), ("length", &length), ("start", &start)];
        if days > 1 {
            query.push(("disk", "true"));
        }
        let answer = app.pihole.call("GET", &["queries"], &query, None).await?;
        let rows = answer["queries"].as_array().map(Vec::as_slice).unwrap_or_default();
        for q in rows {
            let time = q["time"].as_f64().unwrap_or(0.0) as u64;
            let stop = u64::from(blocked(q["status"].as_str().unwrap_or("")));
            if let Some(p) = time.checked_sub(from).and_then(|t| points.get_mut((t / step) as usize)) {
                p.0 += 1;
                p.1 += stop;
            }
            let entry = sites.entry(site(q["domain"].as_str().unwrap_or(""))).or_default();
            for count in [entry, &mut total] {
                count.total += 1;
                count.blocked += stop;
                count.last = count.last.max(time);
            }
        }
        if rows.len() < PAGE {
            break;
        }
        stopped = page + 1;
    }

    let mut sites: Vec<_> = sites.into_iter().collect();
    let unique = sites.len();
    sites.sort_by_key(|(_, c)| Reverse(c.total));
    sites.truncate(SITES);
    let sites: Vec<Value> =
        sites.into_iter().map(|(name, c)| json!({"name": name, "count": c.total, "blocked": c.blocked, "last": c.last})).collect();
    let points: Vec<Value> =
        points.iter().zip(0..).map(|((all, stop), i)| json!({"timestamp": from + i * step, "total": all, "blocked": stop})).collect();
    Ok(json!({
        "total": total.total, "blocked": total.blocked, "last": total.last, "unique": unique,
        "points": points, "sites": sites, "partial": stopped == PAGES
    }))
}
