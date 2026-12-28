//! The server and the client against each other, and both against peers that misbehave.
#![cfg(target_os = "linux")]
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::expect_used,
    clippy::cast_possible_truncation
)]

use std::cell::Cell;
use std::io::{Read, Write};
use std::net::SocketAddr;
use std::rc::Rc;
use std::time::{Duration, Instant};

use gateway_http::client::{self, Client, Request};
use gateway_http::server::{self, Options, Response, serve};
use gateway_runtime::net::{TcpListener, TcpStream};
use gateway_runtime::sync::Queue;
use gateway_runtime::{Runtime, join_all, sleep, spawn, timeout};

fn run<F: Future>(main: F) -> F::Output {
    Runtime::new(64).unwrap().block_on(main).unwrap()
}

fn options() -> Options {
    Options {
        max_body: 1 << 20,
        request_timeout: Duration::from_millis(300),
        idle_timeout: Duration::from_secs(5),
        max_connections: 100,
    }
}

thread_local! {
    static ABANDONED: Cell<u32> = const { Cell::new(0) };
}

struct Abandon(bool);
impl Drop for Abandon {
    fn drop(&mut self) {
        if !self.0 {
            ABANDONED.with(|n| n.set(n.get() + 1));
        }
    }
}

async fn answer(request: server::Request) -> Response {
    match request.url.path() {
        "/echo" => Response::new(200, "application/octet-stream", request.body),
        "/what" => {
            let q = request.url.param("q").unwrap_or_default();
            Response::new(200, "text/plain", format!("{} {q}", request.method))
        }
        "/slow" => {
            let mut watch = Abandon(false);
            sleep(Duration::from_millis(700)).await;
            watch.0 = true;
            Response::new(200, "text/plain", "slow")
        }
        "/live" => {
            let queue = Rc::new(Queue::new(8));
            let mut response = Response::new(200, "text/plain", "");
            let feed = Rc::clone(&queue);
            let forever = request.url.param("q").is_some();
            let work = async move {
                let _watch = Abandon(!forever);
                for piece in ["one", "two"] {
                    feed.push(piece.into()).unwrap();
                    sleep(Duration::from_millis(20)).await;
                }
                if forever {
                    std::future::pending::<()>().await;
                }
            };
            response.live = Some((queue, Box::pin(work)));
            response
        }
        "/none" => Response::new(204, "", ""),
        _ => Response::new(404, "", ""),
    }
}

fn start(options: Options) -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0".parse().unwrap()).unwrap();
    let address = listener.local_addr();
    spawn(serve(listener, options, answer));
    address
}

fn client(address: SocketAddr) -> Client {
    Client::new(client::Server::Tcp(address.ip().to_string(), address.port()))
}

fn get(target: &str) -> Request {
    Request { method: "GET", target: target.into(), ..Request::default() }
}

const LIMIT: Duration = Duration::from_secs(5);

/// Send raw bytes and return everything that comes back.
async fn raw(address: SocketAddr, bytes: &[u8]) -> Vec<u8> {
    let stream = TcpStream::connect(address).await.unwrap();
    let _ = stream.write_all(bytes.to_vec()).await;
    let mut got = Vec::new();
    loop {
        let (count, buffer) = stream.read(got).await;
        got = buffer;
        if !matches!(count, Ok(n) if n > 0) {
            return got;
        }
    }
}

#[test]
fn pipelined_requests_are_answered_in_order_and_split_ones_are_put_together() {
    run(async {
        let address = start(options());
        let text = "GET /what?q=1 HTTP/1.1\r\n\r\nPOST /echo HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n\
                    3\r\nabc\r\n4;x=y\r\ndefg\r\n0\r\nTrailer: 1\r\n\r\nHEAD /what?q=2 HTTP/1.1\r\n\r\n\
                    GET /what?q=3 HTTP/1.1\r\nConnection: close\r\n\r\n";
        let whole = raw(address, text.as_bytes()).await;
        let shown = String::from_utf8(whole.clone()).unwrap();
        let places: Vec<_> = ["GET 1", "abcdefg", "content-length: 6", "GET 3"]
            .map(|p| shown.find(p).unwrap())
            .into();
        assert!(places.is_sorted(), "{shown}");
        assert!(!shown.contains("HEAD 2"), "{shown}");
        // Byte by byte it is the same.
        let stream = TcpStream::connect(address).await.unwrap();
        for byte in text.bytes() {
            stream.write_all(vec![byte]).await.0.unwrap();
        }
        let mut got = Vec::new();
        while got.len() < whole.len() {
            got = stream.read(got).await.1;
        }
        assert_eq!(got, whole);
    });
}

#[test]
fn bad_requests_get_an_answer_and_never_reach_the_handler() {
    run(async {
        let address = start(options());
        let long = format!("GET /what HTTP/1.1\r\nx: {}\r\n\r\n", "a".repeat(40_000));
        let many = format!("GET /what HTTP/1.1\r\n{}\r\n", "x: y\r\n".repeat(200));
        for (status, bytes) in [
            (400, "nonsense\r\n\r\n"),
            (400, "\x16\x03\x01\x02\r\n\r\n"),
            (400, "GET what HTTP/1.1\r\n\r\n"),
            (
                400,
                "POST /echo HTTP/1.1\r\ncontent-length: 3\r\ntransfer-encoding: chunked\r\n\r\n0\r\n\r\n",
            ),
            (
                400,
                "POST /echo HTTP/1.1\r\ntransfer-encoding: chunked\r\n\r\nzz\r\n",
            ),
            (
                400,
                "POST /echo HTTP/1.1\r\ntransfer-encoding: chunked\r\n\r\n2\r\nabcd\r\n",
            ),
            (
                413,
                "POST /echo HTTP/1.1\r\ncontent-length: 99999999\r\n\r\n",
            ),
            (
                413,
                "POST /echo HTTP/1.1\r\ntransfer-encoding: chunked\r\n\r\nffffffffffffffff\r\n",
            ),
            (408, "GET /what HTTP/1.1\r\nhost: "),
            (408, "POST /echo HTTP/1.1\r\ncontent-length: 10\r\n\r\nabc"),
            (431, &long),
            (400, &many),
        ] {
            let got = timeout(Duration::from_secs(3), raw(address, bytes.as_bytes()))
                .await
                .unwrap();
            let shown = String::from_utf8_lossy(&got);
            assert!(
                shown.starts_with(&format!("HTTP/1.1 {status} ")),
                "{bytes:.60?} got {shown:.80?}"
            );
            assert_eq!(shown.matches("content-length").count(), 1);
        }
        // And it still serves.
        assert_eq!(
            client(address)
                .send(&get("/what"), LIMIT)
                .await
                .unwrap()
                .status,
            200
        );
    });
}

#[test]
fn random_damage_never_stops_the_server() {
    run(async {
        let address = start(options());
        let samples: [&[u8]; 3] = [
            b"POST /echo HTTP/1.1\r\nTransfer-Encoding: chunked\r\nHost: a\r\n\r\n3\r\nabc\r\n0\r\n\r\n",
            b"GET /what?q=%41 HTTP/1.1\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
            b"GET /ws HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n\x81\x83\x01\x02\x03\x04abc\x88\x80\x01\x02\x03\x04",
        ];
        let mut seed = 0x2545_f491_4f6c_dd1d_u64;
        let mut random = move |below: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed >> 16) as usize % below
        };
        for _ in 0..60 {
            let attacks = (0..50).map(|_| {
                let mut bytes = samples[random(3)].to_vec();
                for _ in 0..=random(4) {
                    let at = random(bytes.len());
                    match random(3) {
                        0 => bytes[at] = random(256) as u8,
                        1 => bytes.truncate(at.max(1)),
                        _ => bytes.insert(at, random(256) as u8),
                    }
                }
                async move { timeout(Duration::from_millis(20), raw(address, &bytes)).await }
            });
            join_all(attacks.collect::<Vec<_>>()).await;
        }
        assert_eq!(
            client(address)
                .send(&get("/what"), LIMIT)
                .await
                .unwrap()
                .status,
            200
        );
    });
}

#[test]
fn work_for_a_client_that_left_is_dropped_and_too_many_connections_are_closed() {
    run(async {
        let address = start(Options {
            max_connections: 3,
            ..options()
        });
        let stream = TcpStream::connect(address).await.unwrap();
        stream
            .write_all(b"GET /slow HTTP/1.1\r\n\r\n".to_vec())
            .await
            .0
            .unwrap();
        sleep(Duration::from_millis(50)).await;
        drop(stream);
        sleep(Duration::from_millis(50)).await;
        assert_eq!(ABANDONED.with(Cell::get), 1);
        let mut open = Vec::new();
        for _ in 0..3 {
            open.push(TcpStream::connect(address).await.unwrap());
        }
        sleep(Duration::from_millis(20)).await;
        assert!(raw(address, b"GET /what HTTP/1.1\r\n\r\n").await.is_empty());
        open.clear();
        sleep(Duration::from_millis(20)).await;
        assert!(
            !raw(address, b"GET /what HTTP/1.1\r\nconnection: close\r\n\r\n")
                .await
                .is_empty()
        );
    });
}

/// A server on a thread that answers each connection with fixed bytes, for answers our own server never gives.
fn canned(answers: Vec<&'static [u8]>) -> SocketAddr {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for answer in answers {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 4096];
            let _ = stream.read(&mut request).unwrap();
            stream.write_all(answer).unwrap();
        }
    });
    address
}

#[test]
fn nothing_is_lost_when_a_wait_is_given_up_halfway() {
    run(async {
        let address = start(options());
        // The second request arrives while the first is being answered, in two parts.
        let stream = TcpStream::connect(address).await.unwrap();
        stream
            .write_all(
                b"GET /slow HTTP/1.1

GET /what?q=sec"
                    .to_vec(),
            )
            .await
            .0
            .unwrap();
        sleep(Duration::from_millis(600)).await;
        stream
            .write_all(
                b"ond HTTP/1.1
Connection: close

"
                .to_vec(),
            )
            .await
            .0
            .unwrap();
        let mut got = Vec::new();
        loop {
            let (count, buffer) = stream.read(got).await;
            got = buffer;
            if count.unwrap() == 0 {
                break;
            }
        }
        let shown = String::from_utf8(got).unwrap();
        assert!(
            shown.contains("slow") && shown.ends_with("GET second"),
            "{shown}"
        );
    });
}

#[test]
fn requests_of_every_kind_reuse_their_connection() {
    run(async {
        let address = start(options());
        let client = client(address);
        let big: Vec<u8> = (0..1u32 << 20).map(|i| ((i * 7) >> 3) as u8).collect();
        for body in [Vec::new(), b"x".to_vec(), big] {
            let request = Request { method: "POST", target: "/echo".into(), body: body.clone(), ..Request::default() };
            let response = client.send(&request, LIMIT).await.unwrap();
            assert!(response.status == 200 && response.body == body);
        }
        assert_eq!(client.send(&get("/none"), LIMIT).await.unwrap().status, 204);
        assert!(client.send(&get("/slow"), Duration::from_millis(50)).await.is_err());
        let started = Instant::now();
        for n in 0..500 {
            let response = client.send(&get(&format!("/what?q={n}")), LIMIT).await.unwrap();
            assert_eq!(response.body, format!("GET {n}").into_bytes());
        }
        assert!(started.elapsed() < Duration::from_secs(2));
    });
}

#[test]
fn the_client_reads_every_kind_of_answer_and_refuses_broken_ones() {
    run(async {
        let client = client(canned(vec![
            b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\n\r\nuntil the end",
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nabcde\r\n1\r\nf\r\n0\r\n\r\n",
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nabcde\r\n1\r\nf\r\n0\r\n\r\n",
            b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nshort",
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nabc",
            b"HTTP/1.1 200 OK\r\nContent-Length: 100000000\r\n\r\n",
            b"SSH-2.0-OpenSSH\r\n\r\n",
            b"",
        ]));
        let ask = async || client.send(&get("/"), LIMIT).await.map(|r| r.body);
        assert_eq!(ask().await.unwrap(), b"until the end");
        assert_eq!(ask().await.unwrap(), b"abcdef");
        let mut pieces = Vec::new();
        client.follow(&get("/"), LIMIT, |piece| pieces.push(piece.to_vec())).await.unwrap();
        assert_eq!(pieces, [b"abcde".to_vec(), b"f".to_vec()]);
        for _ in 0..5 {
            assert!(ask().await.is_err());
        }
    });
}

#[test]
fn a_live_answer_arrives_in_pieces_and_stops_when_the_client_leaves() {
    run(async {
        let client = client(start(options()));
        let mut pieces = Vec::new();
        client.follow(&get("/live"), LIMIT, |piece| pieces.push(piece.to_vec())).await.unwrap();
        assert_eq!(pieces, [b"one".to_vec(), b"two".to_vec()]);
        let before = ABANDONED.with(Cell::get);
        assert!(timeout(Duration::from_millis(100), client.follow(&get("/live?q=1"), LIMIT, |_| {})).await.is_err());
        sleep(Duration::from_millis(50)).await;
        assert_eq!(ABANDONED.with(Cell::get), before + 1);
    });
}

#[test]
fn a_client_retries_when_an_idle_connection_was_closed() {
    run(async {
        let client = client(start(Options { idle_timeout: Duration::from_millis(30), ..options() }));
        for _ in 0..5 {
            assert_eq!(client.send(&get("/what"), LIMIT).await.unwrap().status, 200);
            sleep(Duration::from_millis(60)).await;
        }
    });
}

#[test]
fn a_unix_socket_works_like_any_other() {
    let path = std::env::temp_dir().join(format!("web-{}.sock", std::process::id()));
    let _ = std::fs::remove_file(&path);
    let listener = std::os::unix::net::UnixListener::bind(&path).unwrap();
    std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let _ = stream.read(&mut [0; 4096]).unwrap();
        stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nhi").unwrap();
    });
    run(async {
        let client = Client::new(client::Server::Unix(path.clone()));
        assert_eq!(client.send(&get("/"), LIMIT).await.unwrap().body, b"hi");
        assert!(Client::new(client::Server::Unix("/nowhere".into())).send(&get("/"), LIMIT).await.is_err());
    });
    let _ = std::fs::remove_file(path);
}
