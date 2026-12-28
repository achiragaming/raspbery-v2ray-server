//! Request and response heads, and what they say about the body.

use std::io;

const MAX_HEADERS: usize = 100;

/// Header fields in the order they came. Names are looked up without regard to case.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Headers(Vec<(String, String)>);

impl Headers {
    #[must_use]
    pub fn get(&self, name: &str) -> Option<&str> {
        self.0
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a str> {
        self.0
            .iter()
            .filter(move |(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    /// Set a field, replacing one of the same name. Characters that would end the line are left out.
    pub fn set(&mut self, name: &str, value: &str) {
        self.0.retain(|(key, _)| !key.eq_ignore_ascii_case(name));
        self.add(name, value);
    }

    pub fn add(&mut self, name: &str, value: &str) {
        let clean = |text: &str| {
            text.chars()
                .filter(|c| !matches!(c, '\r' | '\n' | '\0'))
                .collect::<String>()
        };
        self.0.push((clean(name), clean(value)));
    }

    pub fn iter(&self) -> impl Iterator<Item = (&str, &str)> {
        self.0
            .iter()
            .map(|(key, value)| (key.as_str(), value.as_str()))
    }

    /// Whether a list such as `Connection: keep-alive, Upgrade` names `token`.
    pub(crate) fn lists(&self, name: &str, token: &str) -> bool {
        self.all(name).any(|value| {
            value
                .split(',')
                .any(|item| item.trim().eq_ignore_ascii_case(token))
        })
    }

    pub(crate) fn write(&self, out: &mut Vec<u8>) {
        for (key, value) in &self.0 {
            out.extend_from_slice(key.as_bytes());
            out.extend_from_slice(b": ");
            out.extend_from_slice(value.as_bytes());
            out.extend_from_slice(b"\r\n");
        }
    }
}

impl<K: AsRef<str>, V: AsRef<str>> FromIterator<(K, V)> for Headers {
    fn from_iter<I: IntoIterator<Item = (K, V)>>(pairs: I) -> Self {
        let mut headers = Self::default();
        for (key, value) in pairs {
            headers.add(key.as_ref(), value.as_ref());
        }
        headers
    }
}

pub(crate) struct RequestHead {
    pub method: String,
    pub target: String,
    pub headers: Headers,
    pub keep_alive: bool,
}

pub(crate) struct ResponseHead {
    pub status: u16,
    pub headers: Headers,
    pub keep_alive: bool,
}

fn invalid(what: impl std::fmt::Display) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, what.to_string())
}

fn collect(fields: &[httparse::Header<'_>]) -> Headers {
    Headers(
        fields
            .iter()
            .map(|f| {
                (
                    f.name.to_owned(),
                    String::from_utf8_lossy(f.value).into_owned(),
                )
            })
            .collect(),
    )
}

fn keeps_alive(headers: &Headers, version: Option<u8>) -> bool {
    if version == Some(1) {
        !headers.lists("connection", "close")
    } else {
        headers.lists("connection", "keep-alive")
    }
}

/// The request at the start of `bytes` and the length of its head, or `None` when more is needed.
pub(crate) fn request(bytes: &[u8]) -> io::Result<Option<(RequestHead, usize)>> {
    let mut fields = [httparse::EMPTY_HEADER; MAX_HEADERS];
    let mut parsed = httparse::Request::new(&mut fields);
    let httparse::Status::Complete(length) = parsed.parse(bytes).map_err(invalid)? else {
        return Ok(None);
    };
    let headers = collect(parsed.headers);
    Ok(Some((
        RequestHead {
            method: parsed.method.unwrap_or_default().to_owned(),
            target: parsed.path.unwrap_or_default().to_owned(),
            keep_alive: keeps_alive(&headers, parsed.version),
            headers,
        },
        length,
    )))
}

pub(crate) fn response(bytes: &[u8]) -> io::Result<Option<(ResponseHead, usize)>> {
    let mut fields = [httparse::EMPTY_HEADER; MAX_HEADERS];
    let mut parsed = httparse::Response::new(&mut fields);
    let httparse::Status::Complete(length) = parsed.parse(bytes).map_err(invalid)? else {
        return Ok(None);
    };
    let headers = collect(parsed.headers);
    Ok(Some((
        ResponseHead {
            status: parsed.code.unwrap_or_default(),
            keep_alive: keeps_alive(&headers, parsed.version),
            headers,
        },
        length,
    )))
}

/// How the end of a body is found.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Length {
    Known(u64),
    Chunked,
    UntilClose,
}

/// Two different answers to where a body ends let an attacker hide a second request in the first, so a head that
/// gives them is refused.
pub(crate) fn body_length(headers: &Headers) -> io::Result<Option<Length>> {
    let mut known = None;
    for value in headers.all("content-length") {
        let digits = value.trim();
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return Err(invalid("content-length is not a number"));
        }
        let length: u64 = digits.parse().map_err(invalid)?;
        if known.is_some_and(|before| before != length) {
            return Err(invalid("two different content-lengths"));
        }
        known = Some(length);
    }
    let mut encodings = headers.all("transfer-encoding");
    let Some(encoding) = encodings.next() else {
        return Ok(known.map(Length::Known));
    };
    if known.is_some()
        || encodings.next().is_some()
        || !encoding.trim().eq_ignore_ascii_case("chunked")
    {
        return Err(invalid("unusable transfer-encoding"));
    }
    Ok(Some(Length::Chunked))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_head_is_read_once_it_is_whole() {
        let text = b"POST /a?b HTTP/1.1\r\nHost: x\r\nConnection: Upgrade, close\r\n\r\nrest";
        for cut in 0..text.len() - 4 {
            assert!(request(&text[..cut]).unwrap().is_none(), "{cut}");
        }
        let (head, length) = request(text).unwrap().unwrap();
        assert_eq!(
            (head.method.as_str(), head.target.as_str(), head.keep_alive),
            ("POST", "/a?b", false)
        );
        assert_eq!(
            (head.headers.get("HOST"), &text[length..]),
            (Some("x"), b"rest".as_slice())
        );
        assert!(head.headers.lists("connection", "upgrade"));
        let (head, _) = response(b"HTTP/1.0 200 OK\r\n\r\n").unwrap().unwrap();
        assert!(!head.keep_alive && head.status == 200);
        assert!(request(b"\x16\x03\x01garbage\r\n\r\n").is_err());
    }

    #[test]
    fn a_head_with_two_ideas_of_its_length_is_refused() {
        let length = |fields: &[(&str, &str)]| body_length(&fields.iter().copied().collect());
        assert_eq!(length(&[]).unwrap(), None);
        assert_eq!(
            length(&[("Content-Length", "12"), ("content-length", "12")]).unwrap(),
            Some(Length::Known(12))
        );
        assert_eq!(
            length(&[("Transfer-Encoding", "Chunked")]).unwrap(),
            Some(Length::Chunked)
        );
        for bad in [
            &[("content-length", "1"), ("content-length", "2")][..],
            &[("content-length", "1"), ("transfer-encoding", "chunked")],
            &[("content-length", "+1")],
            &[("content-length", "")],
            &[("content-length", "99999999999999999999")],
            &[("transfer-encoding", "gzip, chunked")],
            &[
                ("transfer-encoding", "chunked"),
                ("transfer-encoding", "chunked"),
            ],
        ] {
            assert!(length(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_header_value_cannot_add_a_line() {
        let mut headers = Headers::default();
        headers.set("x", "a\r\nevil: 1");
        let mut out = Vec::new();
        headers.write(&mut out);
        assert_eq!(out, b"x: aevil: 1\r\n");
    }
}
