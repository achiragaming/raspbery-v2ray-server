//! TCP sockets.

use std::io;
use std::net::{Ipv6Addr, SocketAddr, SocketAddrV6, TcpListener as StdListener, ToSocketAddrs};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::rc::Rc;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;
use std::time::Duration;

use crate::driver::{Kind, Operation, Payload, owned};
use crate::executor::context;
use crate::{Either, race, sleep, spawn_blocking};

/// How long one address of a host gets before the next is tried beside it (RFC 8305).
const NEXT_ADDRESS: Duration = Duration::from_millis(250);

fn operation(socket: &Rc<OwnedFd>, kind: &Kind, payload: Payload) -> io::Result<Operation> {
    context(|c| Operation::start(&c.driver, socket, kind, payload))
}

pub struct TcpListener {
    socket: Rc<OwnedFd>,
    address: SocketAddr,
}

impl TcpListener {
    pub fn bind(address: SocketAddr) -> io::Result<Self> {
        let listener = StdListener::bind(address)?;
        let address = listener.local_addr()?;
        Ok(Self {
            socket: Rc::new(listener.into()),
            address,
        })
    }

    #[must_use]
    pub fn local_addr(&self) -> SocketAddr {
        self.address
    }

    pub async fn accept(&self) -> io::Result<TcpStream> {
        let (result, _) = operation(&self.socket, &Kind::Accept, Payload::Nothing)?.await;
        let fd = i32::try_from(result?).map_err(io::Error::other)?;
        // SAFETY: a successful accept returns a new descriptor that nothing else owns.
        TcpStream::new(unsafe { OwnedFd::from_raw_fd(fd) })
    }
}

/// A connection. Clones share it, so one task can read while another writes.
#[derive(Clone)]
pub struct TcpStream {
    socket: Rc<OwnedFd>,
}

impl TcpStream {
    fn new(fd: OwnedFd) -> io::Result<Self> {
        let on: libc::c_int = 1;
        let size = libc::socklen_t::try_from(size_of_val(&on)).map_err(io::Error::other)?;
        // SAFETY: the descriptor is live and `on` is readable for its size.
        let set = unsafe {
            libc::setsockopt(
                fd.as_raw_fd(),
                libc::IPPROTO_TCP,
                libc::TCP_NODELAY,
                (&raw const on).cast(),
                size,
            )
        };
        if set < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self {
            socket: Rc::new(fd),
        })
    }

    pub async fn connect(address: SocketAddr) -> io::Result<Self> {
        let family = if address.is_ipv4() {
            libc::AF_INET
        } else {
            libc::AF_INET6
        };
        // SAFETY: socket takes scalars and returns a new descriptor or -1.
        let fd = owned(unsafe { libc::socket(family, libc::SOCK_STREAM | libc::SOCK_CLOEXEC, 0) })?;
        let stream = Self::new(fd)?;
        let payload = Payload::Address(Box::new(raw_address(address)));
        operation(&stream.socket, &Kind::Connect, payload)?
            .await
            .0?;
        Ok(stream)
    }

    pub async fn connect_unix(path: &Path) -> io::Result<Self> {
        // SAFETY: socket takes scalars and returns a new descriptor or -1.
        let fd = owned(unsafe { libc::socket(libc::AF_UNIX, libc::SOCK_STREAM | libc::SOCK_CLOEXEC, 0) })?;
        let stream = Self { socket: Rc::new(fd) };
        let payload = Payload::Address(Box::new(unix_address(path)?));
        operation(&stream.socket, &Kind::Connect, payload)?.await.0?;
        Ok(stream)
    }

    /// Append what arrives to `buffer`, at most its spare room, and give it back. Zero bytes mean the other side closed.
    /// The buffer is lost when the future is dropped; its bytes may already have been received.
    pub async fn read(&self, mut buffer: Vec<u8>) -> (io::Result<usize>, Vec<u8>) {
        if buffer.capacity() == buffer.len() {
            buffer.reserve(4096);
        }
        let started = operation(&self.socket, &Kind::Receive, Payload::Bytes(buffer));
        let (result, payload) = match started {
            Ok(running) => running.await,
            Err(error) => return (Err(error), Vec::new()),
        };
        let mut buffer = bytes_of(payload);
        let count = result.map(|n| n as usize);
        if let Ok(count) = count {
            let filled = buffer.len() + count;
            // SAFETY: the kernel wrote `count` bytes right after the ones that were there, within the capacity.
            unsafe { buffer.set_len(filled) };
        }
        (count, buffer)
    }

    /// Send all of `buffer` and give it back.
    pub async fn write_all(&self, buffer: Vec<u8>) -> (io::Result<()>, Vec<u8>) {
        let mut buffer = buffer;
        let mut sent = 0;
        while sent < buffer.len() {
            let started = operation(&self.socket, &Kind::Send(sent), Payload::Bytes(buffer));
            let (result, payload) = match started {
                Ok(running) => running.await,
                Err(error) => return (Err(error), Vec::new()),
            };
            buffer = bytes_of(payload);
            match result {
                Ok(0) => return (Err(io::ErrorKind::WriteZero.into()), buffer),
                Ok(n) => sent += n as usize,
                Err(error) => return (Err(error), buffer),
            }
        }
        (Ok(()), buffer)
    }

    /// Say that nothing more will be sent, or with `both` also end every read that waits.
    pub fn shutdown(&self, both: bool) {
        let how = if both { libc::SHUT_RDWR } else { libc::SHUT_WR };
        // SAFETY: the descriptor is live. Failing means the connection is gone already.
        unsafe { libc::shutdown(self.socket.as_raw_fd(), how) };
    }
}

fn bytes_of(payload: Payload) -> Vec<u8> {
    match payload {
        Payload::Bytes(buffer) => buffer,
        Payload::Nothing | Payload::Address(_) => Vec::new(),
    }
}

fn family(number: libc::c_int) -> libc::sa_family_t {
    libc::sa_family_t::try_from(number).unwrap_or_default()
}

fn unix_address(path: &Path) -> io::Result<(libc::sockaddr_storage, libc::socklen_t)> {
    let bytes = path.as_os_str().as_bytes();
    // SAFETY: all zeros is a valid sockaddr_un, and a valid sockaddr_storage.
    let (mut raw, mut storage): (libc::sockaddr_un, libc::sockaddr_storage) = unsafe { std::mem::zeroed() };
    raw.sun_family = family(libc::AF_UNIX);
    // The path must leave room for the zero that ends it.
    if bytes.is_empty() || bytes.contains(&0) || bytes.len() >= raw.sun_path.len() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "not a usable socket path"));
    }
    for (to, from) in raw.sun_path.iter_mut().zip(bytes) {
        *to = from.cast_signed() as libc::c_char;
    }
    // SAFETY: the storage is large enough and aligned for every address family.
    unsafe { (&raw mut storage).cast::<libc::sockaddr_un>().write(raw) };
    let size = libc::socklen_t::try_from(size_of::<libc::sockaddr_un>()).map_err(io::Error::other)?;
    Ok((storage, size))
}

fn raw_address(address: SocketAddr) -> (libc::sockaddr_storage, libc::socklen_t) {
    // SAFETY: all zeros is a valid sockaddr_storage.
    let mut storage: libc::sockaddr_storage = unsafe { std::mem::zeroed() };
    let size = match address {
        SocketAddr::V4(v4) => {
            let raw = libc::sockaddr_in {
                sin_family: family(libc::AF_INET),
                sin_port: v4.port().to_be(),
                sin_addr: libc::in_addr {
                    s_addr: u32::from_ne_bytes(v4.ip().octets()),
                },
                sin_zero: [0; 8],
            };
            // SAFETY: the storage is large enough and aligned for every address family.
            unsafe { (&raw mut storage).cast::<libc::sockaddr_in>().write(raw) };
            size_of::<libc::sockaddr_in>()
        }
        SocketAddr::V6(v6) => {
            let raw = libc::sockaddr_in6 {
                sin6_family: family(libc::AF_INET6),
                sin6_port: v6.port().to_be(),
                sin6_flowinfo: v6.flowinfo(),
                sin6_addr: libc::in6_addr {
                    s6_addr: v6.ip().octets(),
                },
                sin6_scope_id: v6.scope_id(),
            };
            // SAFETY: as above.
            unsafe { (&raw mut storage).cast::<libc::sockaddr_in6>().write(raw) };
            size_of::<libc::sockaddr_in6>()
        }
    };
    (storage, libc::socklen_t::try_from(size).unwrap_or(0))
}

/// The addresses of a host, families alternating so that a broken one costs a single attempt.
pub async fn resolve(host: &str, port: u16) -> io::Result<Vec<SocketAddr>> {
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare.parse() {
        return Ok(vec![SocketAddr::new(ip, port)]);
    }
    let name = bare.to_owned();
    let found = spawn_blocking(move || (name.as_str(), port).to_socket_addrs().map(Vec::from_iter))
        .await
        .map_err(io::Error::other)??;
    let (v6, v4): (Vec<_>, Vec<_>) = found.into_iter().partition(SocketAddr::is_ipv6);
    let mut mixed = Vec::with_capacity(v6.len() + v4.len());
    let (mut v6, mut v4) = (v6.into_iter(), v4.into_iter());
    loop {
        let pair = (v6.next(), v4.next());
        if pair == (None, None) {
            return Ok(mixed);
        }
        mixed.extend(pair.0);
        mixed.extend(pair.1);
    }
}

/// Connect to a host: its next address is tried when one fails, or beside it when one is slow.
pub async fn connect(host: &str, port: u16) -> io::Result<TcpStream> {
    let mut addresses = resolve(host, port).await?.into_iter();
    let mut attempts: Vec<std::pin::Pin<Box<dyn Future<Output = io::Result<TcpStream>>>>> =
        Vec::new();
    let mut last = io::Error::new(io::ErrorKind::NotFound, format!("{host} has no address"));
    loop {
        let more = addresses.next();
        if let Some(address) = more {
            attempts.push(Box::pin(TcpStream::connect(address)));
        } else if attempts.is_empty() {
            return Err(last);
        }
        let first = std::future::poll_fn(|cx| {
            for i in 0..attempts.len() {
                if let std::task::Poll::Ready(result) = attempts[i].as_mut().poll(cx) {
                    drop(attempts.swap_remove(i));
                    return std::task::Poll::Ready(result);
                }
            }
            std::task::Poll::Pending
        });
        let outcome = if addresses.len() > 0 {
            match race(first, sleep(NEXT_ADDRESS)).await {
                Either::Left(result) => result,
                Either::Right(()) => continue,
            }
        } else {
            first.await
        };
        match outcome {
            Ok(stream) => return Ok(stream),
            Err(error) => last = error,
        }
    }
}

/// Listen on every address, IPv4 and IPv6, when `host` is `0.0.0.0` or `::`; on that one otherwise.
pub fn listen_address(host: &str, port: u16) -> io::Result<SocketAddr> {
    if host == "::" {
        return Ok(SocketAddrV6::new(Ipv6Addr::UNSPECIFIED, port, 0, 0).into());
    }
    (host, port)
        .to_socket_addrs()?
        .next()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, format!("{host} has no address")))
}
