//! Just enough of URLs: absolute `http`, `https`, `ws` and `wss` ones, joining, and query strings.

use std::fmt::{self, Write};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Url {
    /// `https` or `wss`.
    pub secure: bool,
    scheme: &'static str,
    pub host: String,
    pub port: u16,
    /// The path and the query, never empty.
    pub target: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct InvalidUrl(pub String);

impl fmt::Display for InvalidUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "not a usable URL: {}", self.0)
    }
}

impl std::error::Error for InvalidUrl {}

impl Url {
    pub fn parse(text: &str) -> Result<Self, InvalidUrl> {
        let invalid = || InvalidUrl(text.chars().take(200).collect());
        let (scheme, rest) = text.trim().split_once("://").ok_or_else(invalid)?;
        let (scheme, secure) = match scheme.to_ascii_lowercase().as_str() {
            "http" => ("http", false),
            "https" => ("https", true),
            "ws" => ("ws", false),
            "wss" => ("wss", true),
            _ => return Err(invalid()),
        };
        let rest = rest.split('#').next().unwrap_or_default();
        let end = rest.find(['/', '?']).unwrap_or(rest.len());
        let (authority, target) = rest.split_at(end);
        // A user name in front of the host is never sent, and must not be taken for the host.
        let authority = authority.rsplit('@').next().unwrap_or_default();
        let (host, port) = match authority.rsplit_once(':') {
            Some((host, port)) if !port.contains(']') => {
                (host, port.parse().map_err(|_| invalid())?)
            }
            _ => (authority, if secure { 443 } else { 80 }),
        };
        if host.is_empty()
            || host
                .bytes()
                .any(|b| b <= b' ' || b == 0x7f || b"\"<>\\^`{|}".contains(&b))
        {
            return Err(invalid());
        }
        let mut path = String::with_capacity(target.len() + 1);
        if !target.starts_with('/') {
            path.push('/');
        }
        for byte in target.bytes() {
            // Control characters would end the request line, and the others are not allowed in one.
            if byte <= b' ' || byte >= 0x7f || b"\"<>\\^`{|}".contains(&byte) {
                let _ = write!(path, "%{byte:02X}");
            } else {
                path.push(char::from(byte));
            }
        }
        Ok(Self {
            secure,
            scheme,
            host: host.to_ascii_lowercase(),
            port,
            target: path,
        })
    }

    /// The URL a redirect or a link on this page means.
    pub fn join(&self, link: &str) -> Result<Self, InvalidUrl> {
        let link = link.trim();
        if link
            .split(['/', '?', '#'])
            .next()
            .is_some_and(|start| start.contains(':'))
        {
            return Self::parse(link);
        }
        if let Some(rest) = link.strip_prefix("//") {
            return Self::parse(&format!("{}://{rest}", self.scheme));
        }
        let base = format!("{}://{}", self.scheme, self.authority());
        if link.starts_with('/') {
            return Self::parse(&format!("{base}{link}"));
        }
        let path = self.path();
        if link.is_empty() || link.starts_with(['?', '#']) {
            return Self::parse(&format!("{base}{path}{link}"));
        }
        let mut parts: Vec<&str> = path.split('/').collect();
        parts.pop();
        let (steps, query) = link.split_at(link.find('?').unwrap_or(link.len()));
        for step in steps.split('/') {
            match step {
                "." => {}
                ".." => {
                    if parts.len() > 1 {
                        parts.pop();
                    }
                }
                step => parts.push(step),
            }
        }
        Self::parse(&format!("{base}{}{query}", parts.join("/")))
    }

    /// `host`, with the port when it is not the usual one.
    #[must_use]
    pub fn authority(&self) -> String {
        if self.port == if self.secure { 443 } else { 80 } {
            self.host.clone()
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }

    #[must_use]
    pub fn path(&self) -> &str {
        self.target.split('?').next().unwrap_or("/")
    }

    #[must_use]
    pub fn query(&self) -> &str {
        self.target.split_once('?').map_or("", |(_, query)| query)
    }

    /// The decoded value of a query parameter.
    #[must_use]
    pub fn param(&self, name: &str) -> Option<String> {
        params(self.query())
            .find(|(key, _)| key == name)
            .map(|(_, value)| value)
    }
}

impl fmt::Display for Url {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}://{}{}", self.scheme, self.authority(), self.target)
    }
}

/// The decoded parameters of a query string or a form body.
pub fn params(query: &str) -> impl Iterator<Item = (String, String)> + '_ {
    query
        .split('&')
        .filter(|part| !part.is_empty())
        .map(|part| {
            let (key, value) = part.split_once('=').unwrap_or((part, ""));
            (
                decode(&key.replace('+', " ")),
                decode(&value.replace('+', " ")),
            )
        })
}

/// Undo percent encoding. What is not valid stays as it is.
#[must_use]
pub fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while let Some(&byte) = bytes.get(at) {
        let hex = (byte == b'%')
            .then(|| text.get(at + 1..at + 3))
            .flatten()
            .filter(|digits| digits.bytes().all(|b| b.is_ascii_hexdigit()))
            .and_then(|digits| u8::from_str_radix(digits, 16).ok());
        if let Some(value) = hex {
            out.push(value);
            at += 3;
        } else {
            out.push(byte);
            at += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Percent-encode a value for a path or a query, as `encodeURIComponent` does.
#[must_use]
pub fn encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}

/// `a=1&b=2` of these pairs.
#[must_use]
pub fn query<K: AsRef<str>, V: AsRef<str>>(pairs: &[(K, V)]) -> String {
    let pairs: Vec<String> = pairs
        .iter()
        .map(|(key, value)| format!("{}={}", encode(key.as_ref()), encode(value.as_ref())))
        .collect();
    pairs.join("&")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls_are_taken_apart_and_put_together() {
        let url = Url::parse("HTTPS://user:pw@Example.com:8443/a b/ü?q=1 2#frag").unwrap();
        assert_eq!(
            (url.secure, url.host.as_str(), url.port),
            (true, "example.com", 8443)
        );
        assert_eq!(url.target, "/a%20b/%C3%BC?q=1%202");
        assert_eq!(
            url.to_string(),
            "https://example.com:8443/a%20b/%C3%BC?q=1%202"
        );
        assert_eq!(url.param("q").as_deref(), Some("1 2"));
        assert_eq!(Url::parse("http://h?x=y").unwrap().target, "/?x=y");
        let v6 = Url::parse("ws://[::1]:90/").unwrap();
        assert_eq!((v6.host.as_str(), v6.port), ("[::1]", 90));
        assert_eq!(Url::parse("wss://[::1]/").unwrap().port, 443);
        for bad in [
            "",
            "example.com",
            "ftp://x/",
            "http:///x",
            "http://h:99999/",
            "http://a b/",
            "http://a\r\nb/",
        ] {
            assert!(Url::parse(bad).is_err(), "{bad:?}");
        }
        // A line break in the path cannot smuggle in a header.
        assert_eq!(
            Url::parse("http://h/a\r\nX: y").unwrap().target,
            "/a%0D%0AX:%20y"
        );
    }

    #[test]
    fn links_are_resolved_like_a_browser_does() {
        let base = Url::parse("https://h.test/a/b/c?x=1").unwrap();
        for (link, wanted) in [
            ("d", "https://h.test/a/b/d"),
            ("../d?y=2", "https://h.test/a/d?y=2"),
            ("../../../../d", "https://h.test/d"),
            ("./d/./e", "https://h.test/a/b/d/e"),
            ("/d:e", "https://h.test/d:e"),
            ("?z=3", "https://h.test/a/b/c?z=3"),
            ("//o.test/p", "https://o.test/p"),
            ("http://o.test:81/p", "http://o.test:81/p"),
        ] {
            assert_eq!(base.join(link).unwrap().to_string(), wanted, "{link}");
        }
        assert!(base.join("javascript:alert(1)").is_err());
    }

    #[test]
    fn encoding_and_decoding_undo_each_other_and_bad_escapes_stay() {
        let text = "a+b &=%/?ü🎵'";
        assert_eq!(decode(&encode(text)), text);
        assert_eq!(
            decode("%zz%4%é%41%+1"),
            "%zz%4%é A".replace(' ', "") + "%+1"
        );
        let pairs: Vec<_> = params("a=1+2&b&c=%26&&d=x=y").collect();
        let wanted = [("a", "1 2"), ("b", ""), ("c", "&"), ("d", "x=y")];
        assert_eq!(pairs, wanted.map(|(k, v)| (k.to_owned(), v.to_owned())));
        assert_eq!(query(&[("q", "a b"), ("é", "&")]), "q=a%20b&%C3%A9=%26");
    }
}
