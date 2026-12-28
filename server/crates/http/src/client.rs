//! An HTTP client for one server, which keeps connections open for the next request.
//!
//! Dropping the future of a request cancels it.

use std::cell::RefCell;
use std::io;
use std::path::PathBuf;
use std::time::Duration;

use gateway_runtime::net::{TcpStream, connect};
use gateway_runtime::{Instant, timeout};

use crate::body::Connection;
use crate::head::{self, Headers, Length, ResponseHead, body_length};

/// A connection of this age may be closed by the server at any moment, which would cost a retry.
const IDLE: Duration = Duration::from_secs(30);
const MAX_IDLE: usize = 8;
const MAX_HEAD: usize = 64 << 10;
const MAX_BODY: usize = 32 << 20;

pub enum Server {
    Tcp(String, u16),
    Unix(PathBuf),
}

#[derive(Default)]
pub struct Request {
    pub method: &'static str,
    pub target: String,
    pub headers: Headers,
    pub body: Vec<u8>,
}

pub struct Response {
    pub status: u16,
    pub headers: Headers,
    pub body: Vec<u8>,
}

impl Response {
    #[must_use]
    pub fn is_ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

pub struct Client {
    server: Server,
    idle: RefCell<Vec<(Connection, Instant)>>,
}

/// What went wrong with one attempt, and whether the server cannot have acted on it.
struct Failed {
    error: io::Error,
    untouched: bool,
}

impl Client {
    #[must_use]
    pub fn new(server: Server) -> Self {
        Self { server, idle: RefCell::default() }
    }

    /// Everything, from connecting to the last byte of the body, must happen within `limit`.
    pub async fn send(&self, request: &Request, limit: Duration) -> io::Result<Response> {
        timeout(limit, self.exchange(request)).await.map_err(|_| io::ErrorKind::TimedOut)?
    }

    /// Hand over each piece of an endless answer as it arrives. Only the head must come within `limit`.
    pub async fn follow(&self, request: &Request, limit: Duration, mut piece: impl FnMut(&[u8])) -> io::Result<()> {
        let started = timeout(limit, async {
            let mut connection = Connection::new(self.connect().await?);
            let head = self.head(&mut connection, request).await.map_err(|failed| failed.error)?;
            io::Result::Ok((connection, head))
        });
        let (mut connection, head) = started.await.map_err(|_| io::ErrorKind::TimedOut)??;
        if head.status != 200 {
            // What went wrong is worth knowing, but not worth waiting for.
            let length = body_length(&head.headers)?.unwrap_or(Length::Known(0));
            let body = timeout(Duration::from_secs(2), connection.body(length, 64 << 10)).await;
            let body = body.ok().and_then(Result::ok).unwrap_or_default();
            return Err(io::Error::other(format!("status {} {}", head.status, String::from_utf8_lossy(&body))));
        }
        if body_length(&head.headers)? == Some(Length::Chunked) {
            while let Some(chunk) = connection.chunk(MAX_BODY).await? {
                piece(&chunk);
            }
            return Ok(());
        }
        loop {
            piece(&std::mem::take(&mut connection.ahead));
            if connection.fill().await? == 0 {
                return Ok(());
            }
        }
    }

    async fn connect(&self) -> io::Result<TcpStream> {
        match &self.server {
            Server::Tcp(host, port) => connect(host, *port).await,
            Server::Unix(path) => TcpStream::connect_unix(path).await,
        }
    }

    async fn exchange(&self, request: &Request) -> io::Result<Response> {
        while let Some(connection) = self.take_idle() {
            match self.once(connection, request).await {
                // The server closed the connection while it was idle. That is no answer to this request.
                Err(failed) if failed.untouched => {}
                result => return result.map_err(|failed| failed.error),
            }
        }
        let connection = Connection::new(self.connect().await?);
        self.once(connection, request).await.map_err(|failed| failed.error)
    }

    fn take_idle(&self) -> Option<Connection> {
        let mut idle = self.idle.borrow_mut();
        idle.retain(|(_, since)| since.elapsed() < IDLE);
        idle.pop().map(|(connection, _)| connection)
    }

    async fn head(&self, connection: &mut Connection, request: &Request) -> Result<ResponseHead, Failed> {
        let untouched = |error| Failed { error, untouched: true };
        let touched = |error| Failed { error, untouched: false };
        connection.stream.write_all(self.encode(request)).await.0.map_err(untouched)?;
        loop {
            match head::response(&connection.ahead).map_err(touched)? {
                Some((head, length)) => {
                    connection.take(length);
                    // An interim answer, such as 103 Early Hints.
                    if !(100..200).contains(&head.status) {
                        return Ok(head);
                    }
                }
                None if connection.ahead.len() > MAX_HEAD => {
                    return Err(touched(io::Error::new(io::ErrorKind::InvalidData, "the response head is too large")));
                }
                None => {
                    let untouched = connection.ahead.is_empty();
                    let count = connection.fill().await.map_err(|error| Failed { error, untouched })?;
                    if count == 0 {
                        return Err(Failed { error: io::ErrorKind::UnexpectedEof.into(), untouched });
                    }
                }
            }
        }
    }

    async fn once(&self, mut connection: Connection, request: &Request) -> Result<Response, Failed> {
        let ResponseHead { status, headers, keep_alive } = self.head(&mut connection, request).await?;
        let touched = |error| Failed { error, untouched: false };
        let length = if request.method == "HEAD" || status == 204 || status == 304 {
            Length::Known(0)
        } else {
            body_length(&headers).map_err(touched)?.unwrap_or(Length::UntilClose)
        };
        let body = connection.body(length, MAX_BODY).await.map_err(touched)?;
        if keep_alive && length != Length::UntilClose && connection.ahead.is_empty() {
            let mut idle = self.idle.borrow_mut();
            if idle.len() < MAX_IDLE {
                idle.push((connection, Instant::now()));
            }
        }
        Ok(Response { status, headers, body })
    }

    fn encode(&self, request: &Request) -> Vec<u8> {
        let mut out = Vec::with_capacity(512 + request.body.len());
        out.extend_from_slice(format!("{} {} HTTP/1.1\r\n", request.method, request.target).as_bytes());
        let mut headers = request.headers.clone();
        // A request through a proxy names the site it is for.
        if headers.get("host").is_none() {
            match &self.server {
                Server::Tcp(host, port) => headers.set("host", &format!("{host}:{port}")),
                Server::Unix(_) => headers.set("host", "localhost"),
            }
        }
        if !request.body.is_empty() || request.method != "GET" {
            headers.set("content-length", &request.body.len().to_string());
        }
        headers.write(&mut out);
        out.extend_from_slice(b"\r\n");
        out.extend_from_slice(&request.body);
        out
    }
}
