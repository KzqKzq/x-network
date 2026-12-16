use serde::Deserialize;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct ClashConnection {
    pub id: String,
    pub process: String,
    pub process_path: String,
    pub host: String,
    pub destination_ip: String,
    pub chains: Vec<String>,
    pub upload: u64,
    pub download: u64,
    pub rule: String,
}

#[derive(Debug, Clone)]
pub struct ClashSnapshot {
    pub connected: bool,
    pub controller: String,
    pub connections: Vec<ClashConnection>,
}

#[derive(Debug, Deserialize)]
struct RawConnectionsResp {
    #[serde(default)]
    connections: Option<Vec<RawConn>>,
}

#[derive(Debug, Deserialize)]
struct RawConn {
    #[serde(default)]
    id: String,
    #[serde(default)]
    upload: u64,
    #[serde(default)]
    download: u64,
    #[serde(default)]
    chains: Vec<String>,
    #[serde(default)]
    rule: String,
    #[serde(default)]
    metadata: RawMeta,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMeta {
    #[serde(default)]
    host: String,
    #[serde(default, rename = "destinationIP")]
    destination_ip: String,
    #[serde(default)]
    process: String,
    #[serde(default)]
    process_path: String,
}

/// Attempts to locate Clash Verge / Mihomo `external-controller`, `external-controller-pipe`, and `secret` from known config paths.
pub fn discover_clash_controller() -> (String, String, String) {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        let base = PathBuf::from(&appdata);
        candidates.push(base.join("io.github.clash-verge-rev.clash-verge-rev").join("clash-verge.yaml"));
        candidates.push(base.join("io.github.clash-verge-rev.clash-verge-rev").join("config.yaml"));
        candidates.push(base.join("clash-verge").join("clash-verge.yaml"));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let base = PathBuf::from(&profile);
        candidates.push(base.join(".config").join("clash-verge").join("clash-verge.yaml"));
        candidates.push(base.join(".config").join("mihomo").join("config.yaml"));
    }

    for path in candidates {
        if let Ok(text) = std::fs::read_to_string(&path) {
            let mut controller = String::new();
            let mut pipe = String::new();
            let mut secret = String::new();
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("external-controller:") {
                    controller = rest.trim().trim_matches(|c| c == '\'' || c == '"').to_string();
                } else if let Some(rest) = trimmed.strip_prefix("external-controller-pipe:") {
                    pipe = rest.trim().trim_matches(|c| c == '\'' || c == '"').to_string();
                } else if let Some(rest) = trimmed.strip_prefix("secret:") {
                    secret = rest.trim().trim_matches(|c| c == '\'' || c == '"').to_string();
                }
            }
            if !controller.is_empty() || !pipe.is_empty() {
                if controller.starts_with(':') {
                    controller = format!("127.0.0.1{controller}");
                }
                return (controller, pipe, secret);
            }
        }
    }

    (
        "127.0.0.1:9097".to_string(),
        r"\\.\pipe\verge-mihomo".to_string(),
        String::new(),
    )
}

/// Fetches current Mihomo `/connections` over localhost HTTP/1.1 or Windows Named Pipe.
pub fn fetch_clash_connections(configured_controller: &str, configured_secret: &str) -> ClashSnapshot {
    let (auto_ctrl, auto_pipe, auto_secret) = discover_clash_controller();
    let controller = if configured_controller.trim().is_empty() {
        auto_ctrl
    } else {
        configured_controller.trim().to_string()
    };
    let secret = if configured_secret.trim().is_empty() {
        auto_secret
    } else {
        configured_secret.trim().to_string()
    };

    // 1. Try TCP HTTP controllers if configured/present
    let mut to_try: Vec<String> = Vec::new();
    if !controller.is_empty() {
        to_try.push(controller.clone());
    }
    if configured_controller.trim().is_empty() {
        for fallback in ["127.0.0.1:9097", "127.0.0.1:9090"] {
            if !to_try.iter().any(|x| x == fallback) {
                to_try.push(fallback.to_string());
            }
        }
    }

    for target in to_try {
        if let Some(conns) = http_get_connections(&target, &secret) {
            return ClashSnapshot {
                connected: true,
                controller: target,
                connections: conns,
            };
        }
    }

    // 2. Fallback to Clash Verge Windows Named Pipe (e.g. \\.\pipe\verge-mihomo)
    #[cfg(windows)]
    {
        let pipe_path = if !auto_pipe.is_empty() {
            auto_pipe
        } else {
            r"\\.\pipe\verge-mihomo".to_string()
        };
        if let Some(conns) = pipe_get_connections(&pipe_path, &secret) {
            return ClashSnapshot {
                connected: true,
                controller: pipe_path,
                connections: conns,
            };
        }
    }

    ClashSnapshot {
        connected: false,
        controller,
        connections: Vec::new(),
    }
}

#[cfg(windows)]
fn pipe_get_connections(pipe_path: &str, secret: &str) -> Option<Vec<ClashConnection>> {
    use std::fs::OpenOptions;
    let mut pipe = OpenOptions::new().read(true).write(true).open(pipe_path).ok()?;
    let auth_header = if secret.is_empty() {
        String::new()
    } else {
        format!("Authorization: Bearer {secret}\r\n")
    };
    let req = format!(
        "GET /connections HTTP/1.1\r\nHost: localhost\r\n{auth_header}Connection: close\r\n\r\n"
    );
    pipe.write_all(req.as_bytes()).ok()?;
    let _ = pipe.flush();

    let mut raw = Vec::with_capacity(16 * 1024);
    let _ = pipe.read_to_end(&mut raw);
    parse_http_connections_response(&raw)
}

fn http_get_connections(host_port: &str, secret: &str) -> Option<Vec<ClashConnection>> {
    let addr: SocketAddr = host_port.parse().ok()?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(180)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(150)));

    let auth_header = if secret.is_empty() {
        String::new()
    } else {
        format!("Authorization: Bearer {secret}\r\n")
    };
    let req = format!(
        "GET /connections HTTP/1.1\r\nHost: {host_port}\r\n{auth_header}Connection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).ok()?;

    let mut raw = Vec::with_capacity(16 * 1024);
    let _ = stream.read_to_end(&mut raw);
    parse_http_connections_response(&raw)
}

fn parse_http_connections_response(raw: &[u8]) -> Option<Vec<ClashConnection>> {
    let resp_str = String::from_utf8_lossy(raw);
    let (headers, body) = resp_str.split_once("\r\n\r\n")?;
    if !headers.contains(" 200 ") {
        return None;
    }

    // Handle chunked transfer encoding if Mihomo sends it
    let json_body = if headers.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        decode_chunked(body)
    } else {
        body.to_string()
    };

    let parsed: RawConnectionsResp = serde_json::from_str(&json_body).ok()?;
    let list = parsed.connections.unwrap_or_default();
    Some(
        list.into_iter()
            .map(|c| ClashConnection {
                id: c.id,
                process: c.metadata.process,
                process_path: c.metadata.process_path,
                host: c.metadata.host,
                destination_ip: c.metadata.destination_ip,
                chains: c.chains,
                upload: c.upload,
                download: c.download,
                rule: c.rule,
            })
            .collect(),
    )
}

fn decode_chunked(input: &str) -> String {
    let mut out = String::new();
    let mut rest = input;
    while let Some((len_hex, after_len)) = rest.split_once("\r\n") {
        let len_clean = len_hex.split(';').next().unwrap_or("").trim();
        let Ok(len) = usize::from_str_radix(len_clean, 16) else {
            break;
        };
        if len == 0 || after_len.len() < len {
            break;
        }
        out.push_str(&after_len[..len]);
        rest = after_len[len..].strip_prefix("\r\n").unwrap_or(&after_len[len..]);
    }
    out
}

/// Returns true if a Clash connection's final outbound is DIRECT (non-proxy).
/// Mihomo lists `chains` leaf-first (e.g. `["DIRECT", "🇨🇳 国内网站"]`), so only the leaf decides:
/// policy-group names after it must not turn a DIRECT connection into a "proxied" one.
pub fn is_direct_chain(chains: &[String]) -> bool {
    match chains.first() {
        None => true,
        Some(leaf) => leaf.eq_ignore_ascii_case("DIRECT") || leaf.eq_ignore_ascii_case("REJECT"),
    }
}
