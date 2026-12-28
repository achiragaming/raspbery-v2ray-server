//! Nodes as text: vless://, trojan://, ss:// and hysteria2:// share links, or a piece of a Clash config.
use crate::state::node_name;
use base64::{
    Engine,
    engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig},
    prelude::BASE64_URL_SAFE_NO_PAD,
};
use serde_json::{Value, json};
use std::collections::HashMap;
use url::Url;

fn decode(s: &str) -> String {
    // form_urlencoded treats + as a space; share links don't.
    url::form_urlencoded::parse(format!("x={}", s.replace('+', "%2B").replace('&', "%26")).as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
}

fn encode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>().replace('+', "%20")
}

/// Links in the wild use both alphabets, with and without the padding.
fn unbase64(s: &str) -> Option<String> {
    let any = GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent).with_decode_allow_trailing_bits(true);
    let bytes = GeneralPurpose::new(&base64::alphabet::URL_SAFE, any).decode(s.replace('+', "-").replace('/', "_")).ok()?;
    String::from_utf8(bytes).ok()
}

/// One or more links, each on its own line, or the nodes of a Clash config.
pub fn read(text: &str) -> Result<Vec<Value>, String> {
    let text = text.trim_start_matches('\u{feff}');
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let is_link =
        |l: &str| l.split_once("://").is_some_and(|(kind, _)| !kind.is_empty() && kind.chars().all(|c| c.is_ascii_alphanumeric()));
    if lines.first().is_some_and(|l| is_link(l)) {
        let several = lines.len() > 1;
        let one = |(i, l): (usize, &&str)| parse(l).map_err(|e| if several { format!("Line {}: {e}", i + 1) } else { e });
        return lines.iter().enumerate().map(one).collect();
    }
    let config: Value = serde_yaml_ng::from_str(text).map_err(|_| "That is neither a link nor a Clash config")?;
    let nodes = match &config {
        Value::Array(list) => list.clone(),
        Value::Object(o) if o.contains_key("proxies") => config["proxies"].as_array().cloned().unwrap_or_default(),
        Value::Object(o) if o.contains_key("server") => vec![config],
        Value::Object(_) => vec![],
        _ => return Err("That is neither a link nor a Clash config".into()),
    };
    if nodes.is_empty() {
        return Err("There are no nodes in that config".into());
    }
    match nodes.iter().all(|n| n["name"].is_string() && n["type"].is_string()) {
        true => Ok(nodes),
        false => Err("Every node in a Clash config needs a name and a type".into()),
    }
}

/// What `read` takes again: links, or a Clash config when a node has something that links can't say.
pub fn write(nodes: &[Value]) -> Result<String, String> {
    match nodes.iter().map(link).collect::<Option<Vec<_>>>() {
        Some(links) => Ok(links.join("\n")),
        None => serde_yaml_ng::to_string(&json!({"proxies": nodes})).map_err(|e| e.to_string()),
    }
}

/// Nothing if the link would lose anything.
fn link(n: &Value) -> Option<String> {
    let text = |v: &Value| v.as_str().filter(|s| !s.is_empty()).map(encode);
    let (kind, server) = (n["type"].as_str()?, n["server"].as_str()?);
    let mut q: Vec<(&str, String)> = vec![];
    let mut add = |key, value: Option<String>| q.extend(value.map(|v| (key, v)));
    let insecure = (n["skip-cert-verify"] == true).then(|| "1".to_string());
    let (scheme, user) = match kind {
        "vless" | "trojan" => {
            let vless = kind == "vless";
            let network = n["network"].as_str().unwrap_or("tcp");
            let security = if n["reality-opts"].is_object() {
                "reality"
            } else if !vless || n["tls"] == true {
                "tls"
            } else {
                "none"
            };
            add("encryption", vless.then(|| "none".into()));
            add("type", Some(network.into()));
            add("security", Some(security.into()));
            add("sni", text(&n[if vless { "servername" } else { "sni" }]));
            add("fp", text(&n["client-fingerprint"]));
            add("allowInsecure", insecure);
            add("alpn", n["alpn"].as_array().map(|a| encode(&a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(","))));
            add("pbk", text(&n["reality-opts"]["public-key"]));
            add("sid", text(&n["reality-opts"]["short-id"]));
            add("flow", text(&n["flow"]));
            add("path", text(&n["ws-opts"]["path"]));
            add("host", text(&n["ws-opts"]["headers"]["Host"]));
            add("serviceName", text(&n["grpc-opts"]["grpc-service-name"]));
            (kind, text(&n[if vless { "uuid" } else { "password" }])?)
        }
        "hysteria2" => {
            add("sni", text(&n["sni"]));
            add("obfs", text(&n["obfs"]));
            add("obfs-password", text(&n["obfs-password"]));
            add("insecure", insecure);
            (kind, text(&n["password"])?)
        }
        "ss" => (kind, BASE64_URL_SAFE_NO_PAD.encode(format!("{}:{}", n["cipher"].as_str()?, n["password"].as_str()?))),
        _ => return None,
    };
    let host = if server.contains(':') { format!("[{server}]") } else { server.into() };
    let query: Vec<String> = q.into_iter().map(|(k, v)| format!("{k}={v}")).collect();
    let query = if query.is_empty() { String::new() } else { format!("?{}", query.join("&")) };
    let link = format!("{scheme}://{user}@{host}:{}{query}#{}", n["port"].as_u64()?, encode(node_name(n)));
    // Links always say these, and Clash fills them in the same way.
    let usual = ["udp", "network", "client-fingerprint", "skip-cert-verify"];
    let back = parse(&link).ok()?;
    let same = n.as_object()?.iter().all(|(k, v)| back[k] == *v)
        && back.as_object()?.keys().all(|k| n.get(k).is_some() || usual.contains(&k.as_str()));
    same.then_some(link)
}

pub fn parse(link: &str) -> Result<Value, String> {
    let u = Url::parse(link.trim()).map_err(|_| "That doesn't look like a share link")?;
    let q: HashMap<String, String> = u.query_pairs().into_owned().collect();
    let get = |k: &str| q.get(k).filter(|v| !v.is_empty()).cloned();
    let host = u.host_str().ok_or("The link has no server")?.trim_matches(['[', ']']).to_string();
    let port = u.port().unwrap_or(443);
    let user = decode(u.username());
    if user.is_empty() {
        return Err("The link has no ID or password".into());
    }
    let name = u.fragment().map(decode).filter(|n| !n.is_empty()).unwrap_or_else(|| host.clone());
    let insecure = ["allowInsecure", "insecure"].iter().any(|k| matches!(get(k).as_deref(), Some("1" | "true")));
    let mut n = json!({"name": name.replace([',', '/'], " "), "server": host, "port": port, "udp": true});
    match u.scheme() {
        "ss" => {
            if get("plugin").is_some() {
                return Err("Shadowsocks links with a plugin aren't supported. Paste a Clash config instead".into());
            }
            let both = match u.password() {
                Some(password) => format!("{user}:{}", decode(password)),
                None => unbase64(&user).ok_or("The link has no password")?,
            };
            let (cipher, password) = both.split_once(':').ok_or("The link has no password")?;
            n["type"] = json!("ss");
            (n["cipher"], n["password"]) = (json!(cipher), json!(password));
            return Ok(n);
        }
        "vless" => {
            n["type"] = json!("vless");
            n["uuid"] = json!(user);
        }
        "trojan" => {
            n["type"] = json!("trojan");
            n["password"] = json!(user);
        }
        "hysteria2" | "hy2" => {
            let pass = match u.password() {
                Some(p) => format!("{user}:{}", decode(p)),
                None => user,
            };
            n["type"] = json!("hysteria2");
            n["password"] = json!(pass);
            if let Some(v) = get("sni") {
                n["sni"] = json!(v);
            }
            if let (Some(o), Some(p)) = (get("obfs"), get("obfs-password")) {
                n["obfs"] = json!(o);
                n["obfs-password"] = json!(p);
            }
            n["skip-cert-verify"] = json!(insecure);
            return Ok(n);
        }
        other => return Err(format!("{other}:// links aren't supported. Use vless, trojan, ss or hysteria2, or paste a Clash config")),
    }
    let security = get("security").unwrap_or_else(|| if u.scheme() == "trojan" { "tls".into() } else { "none".into() });
    if security != "none" {
        if u.scheme() == "vless" {
            n["tls"] = json!(true);
        }
        if let Some(v) = get("sni") {
            n[if u.scheme() == "trojan" { "sni" } else { "servername" }] = json!(v);
        }
        n["client-fingerprint"] = json!(get("fp").unwrap_or_else(|| "chrome".into()));
        n["skip-cert-verify"] = json!(insecure);
        if let Some(a) = get("alpn") {
            n["alpn"] = json!(a.split(',').collect::<Vec<_>>());
        }
    }
    if security == "reality" {
        n["reality-opts"] = json!({
            "public-key": get("pbk").ok_or("The Reality link has no public key")?,
            "short-id": get("sid").unwrap_or_default()
        });
    }
    if let Some(f) = get("flow") {
        n["flow"] = json!(f);
    }
    let net = get("type").unwrap_or_else(|| "tcp".into());
    match net.as_str() {
        "tcp" | "raw" => n["network"] = json!("tcp"),
        "ws" => {
            n["network"] = json!("ws");
            n["ws-opts"] = json!({"path": get("path").unwrap_or_else(|| "/".into())});
            if let Some(h) = get("host") {
                n["ws-opts"]["headers"] = json!({"Host": h});
            }
        }
        "grpc" => {
            n["network"] = json!("grpc");
            n["grpc-opts"] = json!({"grpc-service-name": get("serviceName").unwrap_or_default()});
        }
        other => return Err(format!("The \"{other}\" transport isn't supported yet")),
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vless_tls_and_reality() {
        let n = parse(
            "vless://11111111-2222-3333-4444-555555555555@ex.com:8443?security=tls&sni=ex.com&type=ws&path=%2Fa&host=h.com#My%20Node",
        )
        .unwrap();
        assert_eq!((n["name"].as_str(), n["port"].as_u64(), n["tls"].as_bool()), (Some("My Node"), Some(8443), Some(true)));
        assert_eq!(n["ws-opts"], json!({"path": "/a", "headers": {"Host": "h.com"}}));
        assert_eq!(n["skip-cert-verify"], false);
        let r = parse("vless://id@1.2.3.4:443?security=reality&pbk=KEY&sid=0123&flow=xtls-rprx-vision&sni=a.com").unwrap();
        assert_eq!(r["reality-opts"], json!({"public-key": "KEY", "short-id": "0123"}));
    }

    #[test]
    fn copied_nodes_can_be_pasted_again() {
        let links = [
            "vless://11111111-2222-3333-4444-555555555555@ex.com:443?type=tcp&security=tls&sni=a.com&fp=chrome&allowInsecure=1#My%20Node",
            "vless://id@[2001:db8::1]:8443?type=ws&security=tls&sni=a.com&alpn=h2,http%2F1.1&path=%2Fa%3Fed%3D1&host=h.com#W",
            "vless://id@1.2.3.4:443?type=tcp&security=reality&pbk=KEY&sid=0123&flow=xtls-rprx-vision&sni=a.com#R",
            "vless://id@1.2.3.4:80?type=grpc&security=none&serviceName=x%20y#G",
            "trojan://p%40ss+1%25@ex.com:443?sni=a.com#T%20%F0%9F%87%B8",
            "hysteria2://a:b%2Fc@ex.com:8443?insecure=1&obfs=salamander&obfs-password=o%26o#H",
            "ss://YWVzLTI1Ni1nY206cEBzczp3b3Jk@ex.com:8388#S",
        ];
        let nodes = read(&links.join("\r\n\n")).unwrap();
        assert_eq!((&nodes[6]["cipher"], &nodes[6]["password"]), (&json!("aes-256-gcm"), &json!("p@ss:word")));
        let text = write(&nodes).unwrap();
        assert_eq!(text.lines().count(), links.len());
        assert_eq!(read(&text).unwrap(), nodes);

        // One that no link can describe turns all of them into a config.
        let config = "proxies:\n  - {name: A, type: vmess, server: a.com, port: 443, uuid: id, alterId: 0, cipher: auto}\n  - {name: B, type: trojan, server: b.com, port: 443, password: p, dialer-proxy: A}\n";
        let nodes = read(config).unwrap();
        let text = write(&nodes).unwrap();
        assert!(text.starts_with("proxies:"));
        assert_eq!(read(&text).unwrap(), nodes);
        assert_eq!(read(text.trim_start_matches("proxies:\n")).unwrap(), nodes);
        assert!(write(&nodes[1..]).unwrap().starts_with("proxies:"));

        assert_eq!(read("vless://id@a.com:443\nvmess://x").unwrap_err().split(':').next(), Some("Line 2"));
        for bad in ["", "hello", "proxies: []", "rules: [a]", "- a", "- {server: a.com}", "a: [", "ss://zzz@a.com:1"] {
            assert!(read(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn trojan_hysteria_and_errors() {
        assert_eq!(parse("trojan://p%40ss+1@ex.com:443?sni=a.com#T").unwrap()["password"], "p@ss+1");
        assert_eq!(parse("hy2://a:b@ex.com:8443?insecure=1").unwrap()["password"], "a:b");
        for bad in ["", "http://x.com", "vless://ex.com:443", "vless://id@ex.com:443?type=quic"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
