//! Reading bodies, whichever way their end is marked.

use std::io;
use std::pin::Pin;

use gateway_runtime::net::TcpStream;

use crate::head::Length;

/// Bytes asked for at a time.
const READ: usize = 16 << 10;

/// A connection with the bytes that arrived but were not used yet.
pub(crate) struct Connection {
    pub stream: TcpStream,
    pub ahead: Vec<u8>,
    /// The read in progress. It lives here and not in the future of [`fill`](Self::fill), so that dropping that future,
    /// after a timeout for example, loses no bytes.
    reading: Option<Reading>,
}

type Reading = Pin<Box<dyn Future<Output = io::Result<(usize, Vec<u8>)>>>>;

fn cut_short() -> io::Error {
    io::Error::new(
        io::ErrorKind::UnexpectedEof,
        "the connection closed before the end of the body",
    )
}

fn invalid(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, what)
}

/// The body is larger than the caller takes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TooLarge;

impl std::fmt::Display for TooLarge {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the body is too large")
    }
}

impl std::error::Error for TooLarge {}

fn too_large() -> io::Error {
    io::Error::other(TooLarge)
}

/// Whether an error says that the body was over the limit.
#[must_use]
pub fn is_too_large(error: &io::Error) -> bool {
    error.get_ref().is_some_and(|inner| inner.is::<TooLarge>())
}

impl Connection {
    pub fn new(stream: TcpStream) -> Self {
        Self {
            stream,
            ahead: Vec::new(),
            reading: None,
        }
    }

    /// Wait for more bytes. Returns how many came; none mean the other side closed. May be dropped and called again.
    pub async fn fill(&mut self) -> io::Result<usize> {
        let stream = &self.stream;
        let reading = self.reading.get_or_insert_with(|| {
            let stream = stream.clone();
            Box::pin(async move {
                let (count, bytes) = stream.read(Vec::with_capacity(READ)).await;
                Ok((count?, bytes))
            })
        });
        let read = reading.as_mut().await;
        self.reading = None;
        let (count, mut bytes) = read?;
        if self.ahead.is_empty() {
            self.ahead = bytes;
        } else {
            self.ahead.append(&mut bytes);
        }
        Ok(count)
    }

    async fn fill_or_fail(&mut self) -> io::Result<()> {
        if self.fill().await? == 0 {
            Err(cut_short())
        } else {
            Ok(())
        }
    }

    pub async fn body(&mut self, length: Length, limit: usize) -> io::Result<Vec<u8>> {
        match length {
            Length::Known(length) => {
                let length = usize::try_from(length).unwrap_or(usize::MAX);
                if length > limit {
                    return Err(too_large());
                }
                while self.ahead.len() < length {
                    self.fill_or_fail().await?;
                }
                Ok(self.take(length))
            }
            Length::Chunked => self.chunks(limit).await,
            Length::UntilClose => {
                while self.fill().await? > 0 {
                    if self.ahead.len() > limit {
                        return Err(too_large());
                    }
                }
                Ok(std::mem::take(&mut self.ahead))
            }
        }
    }

    pub fn take(&mut self, count: usize) -> Vec<u8> {
        let rest = self.ahead.split_off(count.min(self.ahead.len()));
        std::mem::replace(&mut self.ahead, rest)
    }

    async fn chunks(&mut self, limit: usize) -> io::Result<Vec<u8>> {
        let mut body = Vec::new();
        while let Some(data) = self.chunk(limit.saturating_sub(body.len())).await? {
            body.extend_from_slice(&data);
        }
        Ok(body)
    }

    /// The next chunk of a chunked body, or `None` after the last.
    pub async fn chunk(&mut self, limit: usize) -> io::Result<Option<Vec<u8>>> {
        let line = self.line().await?;
        let digits = line.split(';').next().unwrap_or_default().trim();
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(invalid("bad chunk size"));
        }
        let size = usize::from_str_radix(digits, 16).map_err(|_| too_large())?;
        if size == 0 {
            // Trailing headers, which nobody here needs, end with an empty line.
            while !self.line().await?.is_empty() {}
            return Ok(None);
        }
        if size > limit {
            return Err(too_large());
        }
        while self.ahead.len() < size + 2 {
            self.fill_or_fail().await?;
        }
        let mut chunk = self.take(size + 2);
        if !chunk.ends_with(b"\r\n") {
            return Err(invalid("a chunk has the wrong length"));
        }
        chunk.truncate(size);
        Ok(Some(chunk))
    }

    /// The next line without its end, which must come within 4 KiB.
    async fn line(&mut self) -> io::Result<String> {
        loop {
            if let Some(end) = self.ahead.iter().position(|&b| b == b'\n') {
                let line = self.take(end + 1);
                return Ok(String::from_utf8_lossy(&line)
                    .trim_end_matches(['\r', '\n'])
                    .to_owned());
            }
            if self.ahead.len() > 4096 {
                return Err(invalid("a line is too long"));
            }
            self.fill_or_fail().await?;
        }
    }
}
