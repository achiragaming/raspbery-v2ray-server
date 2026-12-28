//! An HTTP/1.1 server. One task per connection; requests on a connection are answered in turn.

use std::future::Future;
use std::io;
use std::pin::Pin;
use std::rc::Rc;
use std::time::Duration;

use gateway_runtime::net::TcpListener;
use gateway_runtime::sync::Queue;
use gateway_runtime::{Either, race, sleep, spawn, timeout};

use crate::body::{Connection, is_too_large};
use crate::head::{self, Headers, Length, RequestHead, body_length};
use crate::url::Url;

const MAX_HEAD: usize = 32 << 10;
/// For a client to take one piece of a live answer.
const PIECE_TIMEOUT: Duration = Duration::from_secs(20);

/// Pieces of a body as they come up, and the work that makes them. It stops when the client leaves.
pub type Live = (Rc<Queue<Vec<u8>>>, Pin<Box<dyn Future<Output = ()>>>);

pub struct Request {
    pub method: String,
    pub url: Url,
    pub headers: Headers,
    pub body: Vec<u8>,
}

pub struct Response {
    pub status: u16,
    pub headers: Headers,
    pub body: Vec<u8>,
    /// Sent instead of the body.
    pub live: Option<Live>,
}

impl Response {
    #[must_use]
    pub fn new(status: u16, content_type: &str, body: impl Into<Vec<u8>>) -> Self {
        let mut headers = Headers::default();
        if !content_type.is_empty() {
            headers.add("content-type", content_type);
        }
        Self {
            status,
            headers,
            body: body.into(),
            live: None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub max_body: usize,
    /// For a request to arrive in full, once it began.
    pub request_timeout: Duration,
    /// For the next request on an open connection.
    pub idle_timeout: Duration,
    /// Connections served at a time. More are closed at once.
    pub max_connections: usize,
}

/// Accept connections until the future is dropped. Connections that are open then are served on.
pub async fn serve<H, F>(listener: TcpListener, options: Options, handler: H)
where
    H: Fn(Request) -> F + 'static,
    F: Future<Output = Response> + 'static,
{
    let handler = Rc::new(handler);
    let open = Rc::new(());
    loop {
        let stream = match listener.accept().await {
            Ok(stream) => stream,
            Err(_) => {
                // Usually the limit of open files. Waiting lets connections end instead of spinning.
                sleep(Duration::from_millis(50)).await;
                continue;
            }
        };
        if Rc::strong_count(&open) > options.max_connections {
            continue;
        }
        let (handler, open) = (Rc::clone(&handler), Rc::clone(&open));
        spawn(async move {
            let _open = open;
            // An error here is a client that went away or talks nonsense, and it was answered if it could be.
            let _ = connection(Connection::new(stream), options, &*handler).await;
        });
    }
}

/// A request that cannot be answered by the handler.
struct Refused(u16, &'static str);

async fn connection<H, F>(
    mut connection: Connection,
    options: Options,
    handler: &H,
) -> io::Result<()>
where
    H: Fn(Request) -> F,
    F: Future<Output = Response> + 'static,
{
    loop {
        if connection.ahead.is_empty() {
            match timeout(options.idle_timeout, connection.fill()).await {
                Ok(Ok(count)) if count > 0 => {}
                _ => return Ok(()),
            }
        }
        let received = match timeout(
            options.request_timeout,
            receive(&mut connection, options.max_body),
        )
        .await
        {
            Ok(Ok(received)) => received?,
            Ok(Err(refused)) => return refuse(&connection, &refused).await,
            Err(_) => {
                return refuse(
                    &connection,
                    &Refused(408, "the request took too long to arrive"),
                )
                .await;
            }
        };
        let (request, keep_alive) = received;
        let (is_head, is_get) = (request.method == "HEAD", request.method == "GET");
        let answering = handler(request);
        let response = if is_get {
            // Nobody waits for the answer once the client is gone, so the work for it stops.
            match race(answering, gone(&mut connection)).await {
                Either::Left(response) => response,
                Either::Right(()) => return Ok(()),
            }
        } else {
            answering.await
        };
        let Response {
            status,
            headers,
            body,
            live,
        } = response;
        if let Some(live) = live.filter(|_| !is_head) {
            return stream(&connection, status, headers, live).await;
        }
        let mut out = head_of(
            status,
            &headers,
            Some(body.len()),
            keep_alive,
        );
        if !is_head {
            out.extend_from_slice(&body);
        }
        drop(body);
        connection.stream.write_all(out).await.0?;
        if !keep_alive {
            connection.stream.shutdown(false);
            return Ok(());
        }
    }
}

async fn stream(connection: &Connection, status: u16, mut headers: Headers, (queue, work): Live) -> io::Result<()> {
    headers.set("transfer-encoding", "chunked");
    let out = head_of(status, &headers, None, false);
    connection.stream.write_all(out).await.0?;
    let send = async {
        while let Some(piece) = queue.pop().await {
            let mut out = format!("{:x}\r\n", piece.len()).into_bytes();
            out.extend_from_slice(&piece);
            out.extend_from_slice(b"\r\n");
            if !matches!(timeout(PIECE_TIMEOUT, connection.stream.write_all(out)).await, Ok((Ok(()), _))) {
                return;
            }
        }
        let _ = connection.stream.write_all(b"0\r\n\r\n".to_vec()).await;
    };
    // The queue is closed when the work is done, so what is in it still goes out.
    let work = async {
        work.await;
        queue.close();
        std::future::pending::<()>().await;
    };
    let gone = async { while let (Ok(1..), _) = connection.stream.read(Vec::with_capacity(1 << 10)).await {} };
    race(race(send, work), gone).await;
    connection.stream.shutdown(false);
    Ok(())
}

/// Resolves when the client closes the connection. What it sends meanwhile is the start of its next request.
async fn gone(connection: &mut Connection) {
    loop {
        if connection.ahead.len() > MAX_HEAD {
            return std::future::pending().await;
        }
        if !matches!(connection.fill().await, Ok(count) if count > 0) {
            return;
        }
    }
}

async fn receive(
    connection: &mut Connection,
    max_body: usize,
) -> Result<io::Result<(Request, bool)>, Refused> {
    let (head, length) = loop {
        match head::request(&connection.ahead) {
            Ok(Some(found)) if found.1 <= MAX_HEAD => break found,
            Ok(found) if found.is_some() || connection.ahead.len() > MAX_HEAD => {
                return Err(Refused(431, "the request head is too large"));
            }
            Ok(_) => match connection.fill().await {
                Ok(0) => return Ok(Err(io::ErrorKind::UnexpectedEof.into())),
                Ok(_) => {}
                Err(error) => return Ok(Err(error)),
            },
            Err(_) => return Err(Refused(400, "not an HTTP/1.1 request")),
        }
    };
    connection.take(length);
    let RequestHead {
        method,
        target,
        headers,
        keep_alive,
    } = head;
    let body = match body_length(&headers).map_err(|_| Refused(400, "unclear body length"))? {
        None | Some(Length::Known(0)) => Vec::new(),
        Some(length) => {
            if headers
                .get("expect")
                .is_some_and(|e| e.eq_ignore_ascii_case("100-continue"))
                && let Err(error) = connection
                    .stream
                    .write_all(b"HTTP/1.1 100 Continue\r\n\r\n".to_vec())
                    .await
                    .0
            {
                return Ok(Err(error));
            }
            match connection.body(length, max_body).await {
                Ok(body) => body,
                Err(error) if is_too_large(&error) => {
                    return Err(Refused(413, "the request body is too large"));
                }
                Err(error) if error.kind() == io::ErrorKind::InvalidData => {
                    return Err(Refused(400, "the request body is not valid"));
                }
                Err(error) => return Ok(Err(error)),
            }
        }
    };
    let url = Url::parse(&if target.starts_with('/') {
        format!("http://server{target}")
    } else {
        target
    })
    .map_err(|_| Refused(400, "not a valid request target"))?;
    Ok(Ok((
        Request {
            method,
            url,
            headers,
            body,
        },
        keep_alive,
    )))
}

async fn refuse(connection: &Connection, &Refused(status, message): &Refused) -> io::Result<()> {
    let headers: Headers = [("content-type", "text/plain")].into_iter().collect();
    let mut out = head_of(status, &headers, Some(message.len()), false);
    out.extend_from_slice(message.as_bytes());
    connection.stream.write_all(out).await.0?;
    connection.stream.shutdown(false);
    // Closing with unread bytes would reset the connection, and the client would lose the answer.
    let _ = timeout(Duration::from_secs(1), async {
        while let (Ok(1..), _) = connection.stream.read(Vec::with_capacity(16 << 10)).await {}
    })
    .await;
    Ok(())
}

fn head_of(status: u16, headers: &Headers, length: Option<usize>, keep_alive: bool) -> Vec<u8> {
    let mut out = Vec::with_capacity(256);
    out.extend_from_slice(format!("HTTP/1.1 {status} {}\r\n", reason(status)).as_bytes());
    headers.write(&mut out);
    if let Some(length) = length.filter(|_| status != 204) {
        out.extend_from_slice(format!("content-length: {length}\r\n").as_bytes());
    }
    if !keep_alive {
        out.extend_from_slice(b"connection: close\r\n");
    }
    out.extend_from_slice(b"\r\n");
    out
}

fn reason(status: u16) -> &'static str {
    match status {
        100 => "Continue",
        200 => "OK",
        202 => "Accepted",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        413 => "Payload Too Large",
        429 => "Too Many Requests",
        431 => "Request Header Fields Too Large",
        500 => "Internal Server Error",
        503 => "Service Unavailable",
        _ => "Error",
    }
}
