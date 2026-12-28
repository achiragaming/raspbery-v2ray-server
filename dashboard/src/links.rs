//! Parses vless://, trojan:// and hysteria2:// share links into Clash nodes.
use serde_json::{json, Value};
use std::collections::HashMap;
use url::Url;

fn decode(s: &str) -> String {
    // form_urlencoded treats + as a space; share links don't.
    url::form_urlencoded::parse(format!("x={}", s.replace('+', "%2B").replace('&', "%26")).as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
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
        other => return Err(format!("{other}:// links aren't supported. Use vless, trojan or hysteria2")),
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
    fn trojan_hysteria_and_errors() {
        assert_eq!(parse("trojan://p%40ss+1@ex.com:443?sni=a.com#T").unwrap()["password"], "p@ss+1");
        assert_eq!(parse("hy2://a:b@ex.com:8443?insecure=1").unwrap()["password"], "a:b");
        for bad in ["", "http://x.com", "vless://ex.com:443", "vless://id@ex.com:443?type=quic"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
