use std::net::IpAddr;

/// Known multi-part public suffixes so we extract eTLD+1 cleanly without heavy external tables.
const MULTI_PART_SUFFIXES: &[&str] = &[
    "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
    "co.uk", "org.uk", "ac.uk", "gov.uk",
    "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
    "com.hk", "org.hk", "edu.hk", "gov.hk",
    "com.tw", "org.tw", "edu.tw", "gov.tw",
    "com.sg", "com.au", "co.kr", "co.nz", "com.br",
];

/// Extracts the main registrable domain (eTLD+1) from a host string.
/// IPv4 / IPv6 addresses are returned as-is (without brackets or ports).
pub fn extract_main_domain(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        return String::new();
    }

    // Strip optional [ipv6]:port or host:port
    let host = if trimmed.starts_with('[') {
        trimmed
            .trim_start_matches('[')
            .split(']')
            .next()
            .unwrap_or(trimmed)
    } else if trimmed.matches(':').count() == 1 {
        trimmed.split(':').next().unwrap_or(trimmed)
    } else {
        trimmed
    };

    // If it's an IP address, return directly
    if host.parse::<IpAddr>().is_ok() {
        return host.to_string();
    }

    let lower = host.to_ascii_lowercase();
    let parts: Vec<&str> = lower.split('.').filter(|p| !p.is_empty()).collect();
    if parts.len() <= 2 {
        return lower;
    }

    let last_two = format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1]);
    if MULTI_PART_SUFFIXES.contains(&last_two.as_str()) && parts.len() >= 3 {
        return format!(
            "{}.{}.{}",
            parts[parts.len() - 3],
            parts[parts.len() - 2],
            parts[parts.len() - 1]
        );
    }

    last_two
}

/// Identifies if a process executable name belongs to a known desktop browser.
pub fn identify_browser(exe_name: &str) -> Option<(&'static str, &'static str)> {
    let lower = exe_name.to_ascii_lowercase();
    match lower.as_str() {
        "chrome.exe" => Some(("chrome", "Chrome")),
        "msedge.exe" => Some(("edge", "Edge")),
        "firefox.exe" => Some(("firefox", "Firefox")),
        "brave.exe" => Some(("brave", "Brave")),
        "arc.exe" => Some(("arc", "Arc")),
        "opera.exe" | "vivaldi.exe" | "360chrome.exe" | "360se.exe" | "qqbrowser.exe" => {
            Some(("browser", "Browser"))
        }
        _ => None,
    }
}

/// Returns true for noisy Windows background/system processes hidden by default.
pub fn is_system_process(exe_name: &str) -> bool {
    let lower = exe_name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "" | "system"
            | "idle"
            | "svchost.exe"
            | "lsass.exe"
            | "services.exe"
            | "wininit.exe"
            | "searchhost.exe"
            | "searchapp.exe"
            | "backgroundtaskhost.exe"
            | "runtimebroker.exe"
            | "msmpeng.exe"
            | "nissrv.exe"
            | "smartscreen.exe"
            | "wuauclt.exe"
            | "usocoreworker.exe"
            | "tiworker.exe"
            | "mousocoreworker.exe"
            | "widgets.exe"
            | "widgetservice.exe"
            | "msedgewebview2.exe"
            | "phoneexperiencehost.exe"
            | "compattelrunner.exe"
            | "netsplit-hud.exe"
            | "nsh-windows-host.exe"
            | "nsh-windows-app.exe"
    )
}

/// Pretty short display name for common executables.
pub fn friendly_app_name(exe_name: &str) -> String {
    let lower = exe_name.to_ascii_lowercase();
    match lower.as_str() {
        "dingtalk.exe" => "钉钉".to_string(),
        "wechat.exe" | "weixin.exe" => "微信".to_string(),
        "feishu.exe" | "lark.exe" => "飞书".to_string(),
        "codex.exe" => "Codex".to_string(),
        "antigravity.exe" | "language_server.exe" | "language_server_windows_x64.exe" => {
            "Antigravity".to_string()
        }
        "verge-mihomo.exe" | "mihomo.exe" | "clash-verge.exe" => "Clash".to_string(),
        "ssh.exe" => "SSH".to_string(),
        "code.exe" => "VS Code".to_string(),
        "cursor.exe" => "Cursor".to_string(),
        "spoolsv.exe" => "打印".to_string(),
        _ => exe_name
            .strip_suffix(".exe")
            .or_else(|| exe_name.strip_suffix(".EXE"))
            .unwrap_or(exe_name)
            .to_string(),
    }
}

/// Groups helper child processes (e.g. language_server) under their logical app key when appropriate.
pub fn normalize_app_group_key(exe_name: &str) -> String {
    let lower = exe_name.to_ascii_lowercase();
    match lower.as_str() {
        "language_server.exe" | "language_server_windows_x64.exe" => "antigravity.exe".to_string(),
        _ => lower,
    }
}
