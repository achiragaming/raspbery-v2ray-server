use base64::{Engine, prelude::BASE64_STANDARD};
use gateway_http::server::Response;
use sha2::{Digest, Sha256};

#[derive(rust_embed::Embed)]
#[folder = "../ui/dist/client"]
struct Ui;

/// Everything but the pages is gzipped at build time.
pub fn file(path: &str) -> Response {
    let wanted = path.trim_matches('/');
    let is_asset = wanted.starts_with("assets/");
    let (name, file) = match Ui::get(wanted) {
        Some(file) => (wanted, Some(file)),
        None if is_asset => (wanted, None),
        // Each page has its layout ready in the file, so it shows before any script or data has arrived.
        None => {
            let page = format!("{}.html", if wanted.is_empty() { "index" } else { wanted });
            ("page.html", Ui::get(&page).or_else(|| Ui::get("_shell.html")))
        }
    };
    let Some(file) = file else {
        return Response::new(404, "text/plain", "Not found");
    };
    let kind = match name.rsplit('.').next() {
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("woff2") => "font/woff2",
        _ => "text/html; charset=utf-8",
    };
    let policy = name.ends_with(".html").then(|| super::policy(&inline_scripts(&String::from_utf8_lossy(&file.data))));
    let mut response = Response::new(200, kind, file.data);
    // Asset names contain a hash of their content, so they never go stale.
    let cache = if is_asset { "public, max-age=31536000, immutable" } else { "no-cache" };
    response.headers.set("cache-control", cache);
    if let Some(policy) = policy {
        response.headers.set("content-security-policy", &policy);
    } else if Ui::get("gzipped").is_some() {
        response.headers.set("content-encoding", "gzip");
    }
    response
}

/// The scripts that are written into a page, by their hash. The browser runs no others.
fn inline_scripts(page: &str) -> String {
    let scripts = page.split("<script").skip(1).filter_map(|rest| {
        let (tag, rest) = rest.split_once('>')?;
        let (code, _) = rest.split_once("</script>")?;
        (!tag.contains(" src=")).then(|| format!(" 'sha256-{}'", BASE64_STANDARD.encode(Sha256::digest(code))))
    });
    scripts.collect()
}

#[cfg(test)]
mod tests {
    use super::inline_scripts;

    #[test]
    fn only_inline_scripts_are_allowed_by_hash() {
        let page = r#"<script src="/theme.js"></script><script class="x">alert(1)</script>"#;
        assert_eq!(inline_scripts(page), " 'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='");
    }
}
