use gateway_http::{
    client::{Client, Request, Response},
    url::{encode, query},
    Headers,
};
use serde_json::Value;
use std::{io, time::Duration};

/// A path made of these segments, each encoded, with a query string.
pub fn target(path: &[&str], pairs: &[(&str, &str)]) -> String {
    let mut out: String = path.iter().flat_map(|part| ["/".to_string(), encode(part)]).collect();
    if !pairs.is_empty() {
        out.push('?');
        out.push_str(&query(pairs));
    }
    out
}

pub fn request(method: &'static str, target: String, headers: &[(&str, &str)], body: Option<&Value>) -> Request {
    let mut headers: Headers = headers.iter().copied().collect();
    if body.is_some() {
        headers.set("content-type", "application/json");
    }
    Request { method, target, headers, body: body.map(|b| b.to_string().into_bytes()).unwrap_or_default() }
}

/// The answer and its body as JSON, which is null when it isn't JSON.
pub async fn json(client: &Client, request: &Request, limit: Duration) -> io::Result<(Response, Value)> {
    let response = client.send(request, limit).await?;
    let value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
    Ok((response, value))
}
