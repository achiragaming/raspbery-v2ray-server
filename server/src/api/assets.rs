use gateway_http::server::Response;

#[derive(rust_embed::Embed)]
#[folder = "../ui/dist"]
struct Ui;

/// Files are gzipped at build time. Unknown paths get the app, which does its own routing.
pub fn file(path: &str) -> Response {
    let wanted = path.trim_start_matches('/');
    let is_asset = wanted.starts_with("assets/");
    let (name, file) = match Ui::get(wanted) {
        Some(file) => (wanted, Some(file)),
        None if is_asset => (wanted, None),
        // Each page has its layout ready in the file, so it shows before any script or data has arrived.
        None => (
            "index.html",
            Ui::get(&format!("pages/{}.html", if wanted.is_empty() { "index" } else { wanted })).or_else(|| Ui::get("index.html")),
        ),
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
    let mut response = Response::new(200, kind, file.data);
    // Asset names contain a hash of their content, so they never go stale.
    let cache = if is_asset { "public, max-age=31536000, immutable" } else { "no-cache" };
    response.headers.set("cache-control", cache);
    if Ui::get("gzipped").is_some() {
        response.headers.set("content-encoding", "gzip");
    }
    response
}
