//! One stream of server-sent events per open page, for everything on it that changes by itself.
//! A topic has the same name as the request that answers it once. `set` replaces what the page has, `add` extends it.
use super::{answer, session};
use crate::app::App;
use gateway_http::{
    server::{Request, Response},
    url::Url,
};
use gateway_runtime::{join_all, race, sleep, sync::Queue};
use serde_json::{Value, json};
use std::{cell::RefCell, rc::Rc, time::Duration};

/// Messages waiting for a slow browser. Beyond that it is disconnected, and starts afresh when it comes back.
const WAITING: usize = 512;
const LOG_PAUSE: Duration = Duration::from_millis(150);

struct Topic {
    app: Rc<App>,
    queue: Rc<Queue<Vec<u8>>>,
    name: String,
    every: Duration,
    /// The browser that asks, for its cookie.
    from: Rc<Request>,
}

pub fn open(app: &Rc<App>, request: Request) -> Response {
    let queue = Rc::new(Queue::new(WAITING));
    let request = Rc::new(request);
    // Each with the seconds between two looks.
    let wanted: Vec<(String, u64)> = serde_json::from_str(&request.url.param("topics").unwrap_or_default()).unwrap_or_default();
    let topic = |(name, seconds): (String, u64)| {
        let every = Duration::from_secs(seconds.clamp(1, 3600));
        Topic { app: app.clone(), queue: queue.clone(), name, every, from: request.clone() }
    };
    let topics: Vec<Topic> = wanted.into_iter().take(24).map(topic).collect();
    let (app, beat) = (app.clone(), queue.clone());
    let producer = async move {
        let signed_in = async {
            while session::signed_in(&app, &request) {
                // The page starts over when these stop, since a connection can die without anyone noticing.
                let _ = beat.push(b"data: {\"topic\":\"beat\"}\n\n".to_vec());
                sleep(Duration::from_secs(4)).await;
            }
        };
        race(signed_in, join_all(topics.iter().map(Topic::run))).await;
    };
    let mut response = Response::new(200, "text/event-stream", "");
    response.headers.set("x-accel-buffering", "no");
    response.live = Some((queue, Box::pin(producer)));
    response
}

impl Topic {
    fn send(&self, kind: &str, value: &Value) {
        let message = format!("data: {{\"topic\":{},\"{kind}\":{value}}}\n\n", json!(self.name));
        if self.queue.push(message.into_bytes()).is_err() {
            self.queue.close();
        }
    }

    async fn run(&self) {
        let path: Vec<&str> = self.name.split('/').collect();
        match path.as_slice() {
            ["traffic"] => self.traffic().await,
            ["containers", name, "logs"] => self.container_log(name).await,
            ["pihole", "logs", file] if ["dnsmasq", "ftl", "webserver"].contains(file) => self.pihole_log(file).await,
            _ => self.repeat().await,
        }
    }

    /// Ask again and again like a page would, and send the answer when it is a different one.
    async fn repeat(&self) {
        let Ok(url) = Url::parse(&format!("http://server/api/{}", self.name)) else {
            return std::future::pending().await;
        };
        let path = url.path().trim_start_matches("/api/").to_string();
        let request = Request { method: "GET".into(), url, headers: self.from.headers.clone(), body: vec![] };
        let mut last = Vec::new();
        loop {
            let answer = answer(&self.app, &request, &path).await;
            if answer.status == 200 && answer.body != last {
                if let Ok(value) = serde_json::from_slice(&answer.body) {
                    self.send("set", &value);
                }
                last = answer.body;
            }
            sleep(self.every).await;
        }
    }

    async fn traffic(&self) {
        let mut seen = 0;
        loop {
            let fresh: Vec<_> = self.app.clash.traffic.borrow().iter().filter(|s| s.0 > seen).copied().collect();
            if let Some(last) = fresh.last() {
                self.send(if seen == 0 { "set" } else { "add" }, &json!(fresh));
                seen = last.0;
            }
            sleep(Duration::from_millis(200)).await;
        }
    }

    async fn container_log(&self, name: &str) {
        loop {
            let text = RefCell::new(Vec::new());
            let read = self.app.docker.follow(name, |piece| text.borrow_mut().extend_from_slice(piece));
            let pass_on = async {
                let mut kind = "set";
                loop {
                    sleep(LOG_PAUSE).await;
                    let end = text.borrow().iter().rposition(|b| *b == b'\n');
                    if let Some(end) = end {
                        let lines: Vec<u8> = text.borrow_mut().drain(..=end).collect();
                        self.send(
                            kind,
                            &if kind == "set" {
                                json!({"text": String::from_utf8_lossy(&lines)})
                            } else {
                                json!(String::from_utf8_lossy(&lines))
                            },
                        );
                        kind = "add";
                    }
                }
            };
            race(read, pass_on).await;
            sleep(Duration::from_secs(1)).await;
        }
    }

    async fn pihole_log(&self, file: &str) {
        let mut next: Option<u64> = None;
        loop {
            let from = next.map(|n| n.to_string()).unwrap_or_default();
            let query = [("nextID", from.as_str())];
            let query = if next.is_some() { &query[..] } else { &[] };
            let Ok(answer) = self.app.pihole.call("GET", &["logs", file], query, None).await else {
                next = None;
                sleep(Duration::from_secs(2)).await;
                continue;
            };
            let now = answer["nextID"].as_u64();
            match (next, now) {
                (None, _) => self.send("set", &answer),
                // Pi-hole restarted and counts from the start again.
                (Some(before), Some(now)) if now < before => {
                    next = None;
                    continue;
                }
                _ if answer["log"].as_array().is_some_and(|l| !l.is_empty()) => self.send("add", &answer["log"]),
                _ => {}
            }
            next = now;
            sleep(Duration::from_millis(500)).await;
        }
    }
}
