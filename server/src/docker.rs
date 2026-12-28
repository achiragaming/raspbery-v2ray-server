//! Talks to Docker's socket. Only the containers below can ever be touched, plus one short-lived helper.
use crate::{engine::CLASH_IMAGE, http, newline};
use gateway_http::{
    client::{Client, Server},
    url::encode,
};
use gateway_runtime::{join_all, sync::Mutex};
use serde_json::{Value, json};
use std::time::Duration;

const LIMIT: Duration = Duration::from_secs(60);
/// Docker answers only once the registry did.
const PULL_LIMIT: Duration = Duration::from_secs(40);
const HELPER_PATH: &str = "/containers/gateway-helper";
/// Together with the unnamed volume that Clash's image asks for.
const HELPER: &str = "/containers/gateway-helper?force=1&v=1";
pub const CONTAINERS: [&str; 2] = ["clash", "pihole"];
pub const TUNNEL: &str = "gateway-tunnel";

pub struct Docker {
    http: Client,
    helper: Mutex<()>,
}

fn allowed(name: &str) -> Result<(), String> {
    if name == TUNNEL || CONTAINERS.contains(&name) { Ok(()) } else { Err("That container isn't managed here".into()) }
}

/// Docker prefixes each log chunk with an 8-byte header unless the container has a TTY.
fn strip_frames(raw: &[u8]) -> String {
    let mut out = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i + 8 <= raw.len() && raw[i] <= 2 && raw[i + 1..i + 4] == [0, 0, 0] {
        let n = u32::from_be_bytes([raw[i + 4], raw[i + 5], raw[i + 6], raw[i + 7]]) as usize;
        let end = (i + 8 + n).min(raw.len());
        out.extend_from_slice(&raw[i + 8..end]);
        i = end;
    }
    if i == 0 {
        out = raw.to_vec();
    }
    String::from_utf8_lossy(&out).into_owned()
}

impl Docker {
    pub fn new(socket: &str) -> Self {
        Docker { http: Client::new(Server::Unix(socket.into())), helper: Mutex::default() }
    }

    async fn raw(&self, method: &'static str, target: &str, body: Option<Value>, limit: Duration) -> Result<Vec<u8>, String> {
        let request = http::request(method, target.into(), &[], body.as_ref());
        let response = self.http.send(&request, limit).await.map_err(|e| match e.kind() {
            std::io::ErrorKind::TimedOut => "Docker took too long",
            _ => "Can't reach Docker",
        })?;
        if response.is_ok() || response.status == 304 {
            return Ok(response.body);
        }
        let v: Value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
        Err(v["message"].as_str().unwrap_or("Docker refused the request").to_string())
    }

    pub async fn status(&self) -> Value {
        let inspect = CONTAINERS.map(|c| async move {
            match self.raw("GET", &format!("/containers/{c}/json"), None, LIMIT).await {
                Ok(b) => {
                    let v: Value = serde_json::from_slice(&b).unwrap_or(Value::Null);
                    json!({
                        "name": c, "state": v["State"]["Status"], "health": v["State"]["Health"]["Status"],
                        "started": v["State"]["StartedAt"], "restarts": v["RestartCount"], "version": v["Config"]["Labels"]["org.opencontainers.image.version"]
                    })
                }
                Err(e) if e.to_lowercase().starts_with("no such") => json!({"name": c, "state": "missing"}),
                Err(e) => json!({"name": c, "state": "unknown", "error": e}),
            }
        });
        json!(join_all(inspect).await)
    }

    pub async fn action(&self, name: &str, action: &str) -> Result<(), String> {
        allowed(name)?;
        if !["start", "stop", "restart"].contains(&action) {
            return Err("Unknown action".into());
        }
        self.raw("POST", &format!("/containers/{name}/{action}"), None, LIMIT).await.map(|_| ())
    }

    pub async fn logs(&self, name: &str) -> Result<String, String> {
        allowed(name)?;
        let b = self.raw("GET", &format!("/containers/{name}/logs?stdout=1&stderr=1&timestamps=1&tail=1000"), None, LIMIT).await?;
        Ok(strip_frames(&b))
    }

    /// The last lines and then every new one, until the container stops.
    pub async fn follow(&self, name: &str, mut text: impl FnMut(&[u8])) {
        if allowed(name).is_err() {
            return std::future::pending().await;
        }
        let target = format!("/containers/{name}/logs?stdout=1&stderr=1&timestamps=1&tail=1000&follow=1");
        let mut buf: Vec<u8> = Vec::new();
        let read = |piece: &[u8]| {
            buf.extend_from_slice(piece);
            while buf.len() >= 8 {
                let end = 8 + u32::from_be_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
                if buf.len() < end {
                    break;
                }
                text(&buf[8..end]);
                buf.drain(..end);
            }
        };
        let _ = self.http.follow(&http::request("GET", target, &[], None), LIMIT, read).await;
    }

    /// A container by name, if there is one.
    pub async fn find(&self, name: &str) -> Result<Option<Value>, String> {
        self.get_if_there(&format!("/containers/{name}/json")).await
    }

    async fn get_if_there(&self, target: &str) -> Result<Option<Value>, String> {
        match self.json(target).await {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.to_lowercase().starts_with("no such") => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub async fn image_id(&self, image: &str) -> Result<Option<String>, String> {
        Ok(self.get_if_there(&format!("/images/{image}/json")).await?.and_then(|v| v["Id"].as_str().map(String::from)))
    }

    /// Stays when something else still uses it.
    pub async fn drop_image(&self, id: &str) {
        let _ = self.raw("DELETE", &format!("/images/{id}"), None, LIMIT).await;
    }

    pub async fn create(&self, name: &str, spec: &Value) -> Result<(), String> {
        allowed(name)?;
        self.raw("POST", &format!("/containers/create?name={name}"), Some(spec.clone()), LIMIT).await.map(|_| ())
    }

    pub async fn rename(&self, name: &str, new: &str) -> Result<(), String> {
        self.raw("POST", &format!("/containers/{name}/rename?name={new}"), None, LIMIT).await.map(|_| ())
    }

    pub async fn stop(&self, name: &str) -> Result<(), String> {
        self.raw("POST", &format!("/containers/{name}/stop"), None, LIMIT).await.map(|_| ())
    }

    pub async fn remove(&self, name: &str) -> Result<(), String> {
        self.raw("DELETE", &format!("/containers/{name}?force=1&v=1"), None, LIMIT).await.map(|_| ())
    }

    /// Download an image over the machine's connection, with every step Docker reports.
    pub async fn pull(&self, image: &str, step: impl Fn(&Value)) -> Result<(), String> {
        let (name, tag) = image.split_once(':').unwrap_or((image, "latest"));
        let request = http::request("POST", format!("/images/create?fromImage={}&tag={tag}", encode(name)), &[], None);
        let (mut buf, mut failed) = (Vec::new(), None);
        let read = |piece: &[u8]| {
            buf.extend_from_slice(piece);
            while let Some(end) = newline::find(&buf) {
                let line: Value = serde_json::from_slice(&buf[..end]).unwrap_or(Value::Null);
                if let Some(e) = line["error"].as_str() {
                    failed = Some(e.to_string());
                }
                step(&line);
                buf.drain(..=end);
            }
        };
        self.http.follow(&request, PULL_LIMIT, read).await.map_err(|e| {
            let e = e.to_string();
            let body: Option<Value> = e.find('{').and_then(|at| serde_json::from_str(&e[at..]).ok());
            body.and_then(|b| b["message"].as_str().map(String::from)).unwrap_or(e)
        })?;
        failed.map_or(Ok(()), Err)
    }

    async fn exec(&self, container: &str, cmd: &[&str], env: &[String], secs: u64) -> Result<String, String> {
        allowed(container)?;
        let command = json!({"AttachStdout": true, "AttachStderr": true, "Cmd": cmd, "Env": env});
        let b = self.raw("POST", &format!("/containers/{container}/exec"), Some(command), LIMIT).await?;
        let v: Value = serde_json::from_slice(&b).map_err(|e| e.to_string())?;
        let id = v["Id"].as_str().filter(|i| i.chars().all(|c| c.is_ascii_hexdigit())).ok_or("Docker sent no exec id")?;
        let run = json!({"Detach": false, "Tty": false});
        let output = self.raw("POST", &format!("/exec/{id}/start"), Some(run), Duration::from_secs(secs)).await?;
        let b = self.raw("GET", &format!("/exec/{id}/json"), None, LIMIT).await?;
        let v: Value = serde_json::from_slice(&b).map_err(|e| e.to_string())?;
        if v["ExitCode"] == 0 { Ok(strip_frames(&output)) } else { Err(format!("Exit code {}", v["ExitCode"])) }
    }

    pub async fn set_pihole_password(&self, password: &str) -> Result<(), String> {
        self.exec("pihole", &["pihole", "setpassword", password], &[], 60)
            .await
            .map(|_| ())
            .map_err(|e| format!("Pi-hole wouldn't take the password: {e}"))
    }

    /// For the few settings that Pi-hole's API can't change.
    pub async fn set_pihole_option(&self, key: &str, value: &str) -> Result<(), String> {
        self.exec("pihole", &["pihole-FTL", "--config", key, value], &[], 30)
            .await
            .map(|_| ())
            .map_err(|e| format!("Pi-hole wouldn't take {key}: {e}"))
    }

    pub async fn update_lists(&self) -> Result<(), String> {
        self.exec("pihole", &["pihole", "-g"], &[], 900).await.map(|_| ())
    }

    pub async fn in_clash(&self, script: &str, env: &[String]) -> Result<String, String> {
        self.exec("clash", &["sh", "-c", script], env, 30).await
    }

    async fn json(&self, target: &str) -> Result<Value, String> {
        serde_json::from_slice(&self.raw("GET", target, None, LIMIT).await?).map_err(|e| e.to_string())
    }

    pub async fn inspect(&self, name: &str) -> Result<Value, String> {
        allowed(name)?;
        self.json(&format!("/containers/{name}/json")).await
    }

    /// Run a script in the host's network, in a container of Clash's image that is gone afterwards.
    pub async fn on_host(&self, script: &str, env: &[String]) -> Result<String, String> {
        let _g = self.helper.lock().await;
        self.help(script, env, json!({"NetworkMode": "host", "CapDrop": ["ALL"], "CapAdd": ["NET_ADMIN", "NET_RAW"]}), LIMIT).await
    }

    /// The same with the machine's own tools, which know more kinds of network cards than the small ones in Clash's image.
    pub async fn with_host_tools(&self, script: &str, env: &[String]) -> Result<String, String> {
        let _g = self.helper.lock().await;
        let env: Vec<String> = env.iter().cloned().chain([format!("SCRIPT={script}")]).collect();
        self.help("nsenter -t 1 -m -n -- sh -c \"$SCRIPT\"", &env, json!({"Privileged": true, "PidMode": "host"}), LIMIT).await
    }

    /// Download a file into a folder of the machine, over the machine's own connection. Says what went wrong, if anything.
    pub async fn fetch(&self, url: &str, folder: &str, file: &str, limit: Duration) -> Result<String, String> {
        let _g = self.helper.lock().await;
        let env = [format!("URL={url}"), format!("FILE=/out/{file}")];
        let host = json!({"NetworkMode": "host", "CapDrop": ["ALL"], "Binds": [format!("{folder}:/out")]});
        self.help("wget -q -T 30 -O \"$FILE\" \"$URL\" 2>&1", &env, host, limit).await
    }

    /// Run the installer on the machine itself. It outlives this container, and leaves its output and how it ended next to it.
    pub async fn run_installer(&self, folder: &str, file: &str) -> Result<(), String> {
        let _g = self.helper.lock().await;
        let script = "nsenter -t 1 -m -u -i -n -p -- systemd-run --collect --unit=gateway-update --setenv=HOME=/root --setenv=DIR=\"$DIR\" --setenv=FILE=\"$FILE\" \\
            bash -c 'cd \"$DIR\"; bash \"$FILE\" -y > log 2>&1; echo $? > result.new; mv result.new result' && echo started";
        let env = [format!("DIR={folder}"), format!("FILE={file}")];
        let output = self.help(script, &env, json!({"Privileged": true, "PidMode": "host"}), LIMIT).await?;
        if output.contains("started") { Ok(()) } else { Err(format!("The machine refused: {}", output.trim())) }
    }

    /// Restart or shut down the machine itself, a moment later so that the answer still gets out.
    pub async fn power(&self, action: &str) -> Result<(), String> {
        let _g = self.helper.lock().await;
        let script = "nsenter -t 1 -m -u -i -n -p -- systemd-run --on-active=2 systemctl $ACTION && echo started";
        let output = self.help(script, &[format!("ACTION={action}")], json!({"Privileged": true, "PidMode": "host"}), LIMIT).await?;
        if output.contains("started") { Ok(()) } else { Err(format!("The machine refused: {}", output.trim())) }
    }

    async fn help(&self, script: &str, env: &[String], host: Value, limit: Duration) -> Result<String, String> {
        let _ = self.raw("DELETE", HELPER, None, LIMIT).await;
        let image = self.find("clash").await?.map_or(json!(CLASH_IMAGE), |c| c["Image"].clone());
        let container = json!({
            "Image": image, "Entrypoint": ["sh", "-c", script], "Cmd": [], "Env": env,
            "HostConfig": host
        });
        self.raw("POST", "/containers/create?name=gateway-helper", Some(container), LIMIT).await?;
        let output = async {
            self.raw("POST", &format!("{HELPER_PATH}/start"), None, LIMIT).await?;
            self.raw("POST", &format!("{HELPER_PATH}/wait"), None, limit).await?;
            self.raw("GET", &format!("{HELPER_PATH}/logs?stdout=1&stderr=1"), None, LIMIT).await
        }
        .await;
        let _ = self.raw("DELETE", HELPER, None, LIMIT).await;
        Ok(strip_frames(&output?))
    }

    pub async fn networks(&self, prefix: &str) -> Result<Vec<String>, String> {
        let all = self.json("/networks").await?;
        let names = all.as_array().into_iter().flatten().filter_map(|n| n["Name"].as_str());
        Ok(names.filter(|n| n.starts_with(prefix)).map(String::from).collect())
    }

    pub async fn network(&self, name: &str) -> Result<Option<Value>, String> {
        if self.networks(name).await?.iter().any(|n| n == name) {
            self.json(&format!("/networks/{name}")).await.map(Some)
        } else {
            Ok(None)
        }
    }

    pub async fn drop_network(&self, name: &str) -> Result<(), String> {
        let _ = self.raw("POST", &format!("/networks/{name}/disconnect"), Some(json!({"Container": "clash", "Force": true})), LIMIT).await;
        self.raw("DELETE", &format!("/networks/{name}"), None, LIMIT).await.map(|_| ())
    }

    pub async fn create_line(&self, name: &str, card: &str, subnet: &str, router: &str) -> Result<(), String> {
        let network = json!({
            "Name": name, "Driver": "macvlan", "Options": {"parent": card},
            "IPAM": {"Config": [{"Subnet": subnet, "Gateway": router}]}
        });
        self.raw("POST", "/networks/create", Some(network), LIMIT).await.map(|_| ())
    }

    pub async fn join_clash(&self, network: &str, ip: &str) -> Result<(), String> {
        // The low priority keeps the main line's router as the default.
        let join = json!({"Container": "clash", "EndpointConfig": {"IPAMConfig": {"IPv4Address": ip}, "GwPriority": -100}});
        self.raw("POST", &format!("/networks/{network}/connect"), Some(join), LIMIT).await.map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_frames() {
        assert_eq!(strip_frames(b"\x01\0\0\0\0\0\0\x03hi\n\x02\0\0\0\0\0\0\x02e\n"), "hi\ne\n");
        assert_eq!(strip_frames(b"plain"), "plain");
        assert!(allowed("db").is_err());
    }
}
