use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HudConfig {
    /// Selected company/intranet NIC friendly name (empty = auto-detect)
    #[serde(default)]
    pub company_nic_name: String,
    /// Selected mobile hotspot NIC friendly name (empty = auto-detect)
    #[serde(default)]
    pub hotspot_nic_name: String,
    /// Clash Mihomo external controller host:port (empty = auto-detect)
    #[serde(default)]
    pub clash_controller: String,
    /// Clash Mihomo secret (empty = auto-detect)
    #[serde(default)]
    pub clash_secret: String,
    /// Sensitive process names that MUST NOT appear on company NIC
    #[serde(default = "default_sensitive_apps")]
    pub sensitive_apps: Vec<String>,
    /// Hide noisy Windows system processes (svchost, System, etc.)
    #[serde(default = "default_true")]
    pub hide_system_processes: bool,
    /// Layout mode: "horizontal" | "vertical"
    #[serde(default = "default_layout")]
    pub layout: String,
    /// Background opacity 0.45..0.95
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    /// Show short app labels under icons
    #[serde(default)]
    pub show_app_names: bool,
    /// Icon tile size: "mini" | "sm" | "md" | "lg"
    #[serde(default = "default_icon_size")]
    pub icon_size: String,
    /// Window z-order level: "desktopIcon" (bottom) | "normal" | "floating"
    #[serde(default = "default_window_level")]
    pub window_level: String,
    /// Mock mode: "off" | "normal" | "leak" | "offline"
    #[serde(default = "default_mock")]
    pub mock_scenario: String,
    /// Optional friendly aliases for intranet IPs (e.g. "172.19.16.3": "公司Git")
    #[serde(default)]
    pub ip_aliases: std::collections::HashMap<String, String>,
}

fn default_sensitive_apps() -> Vec<String> {
    vec![
        "codex.exe".to_string(),
        "antigravity.exe".to_string(),
        "language_server.exe".to_string(),
        "language_server_windows_x64.exe".to_string(),
    ]
}

fn default_true() -> bool {
    true
}

fn default_layout() -> String {
    "horizontal".to_string()
}

fn default_opacity() -> f64 {
    0.78
}

fn default_mock() -> String {
    "off".to_string()
}

fn default_icon_size() -> String {
    "lg".to_string()
}

fn default_window_level() -> String {
    "desktopIcon".to_string()
}

impl Default for HudConfig {
    fn default() -> Self {
        Self {
            company_nic_name: String::new(),
            hotspot_nic_name: String::new(),
            clash_controller: String::new(),
            clash_secret: String::new(),
            sensitive_apps: default_sensitive_apps(),
            hide_system_processes: true,
            layout: default_layout(),
            opacity: default_opacity(),
            show_app_names: false,
            icon_size: default_icon_size(),
            window_level: default_window_level(),
            mock_scenario: default_mock(),
            ip_aliases: std::collections::HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdapterInfo {
    pub name: String,
    pub description: String,
    pub ipv4: String,
    pub all_ipv4: Vec<String>,
    pub up: bool,
    pub if_type: String, // "wifi" | "ethernet" | "other"
    pub if_index: u32,
    pub in_octets: u64,
    pub out_octets: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NicSummary {
    pub name: String,
    pub label: String,
    pub ipv4: String,
    pub online: bool,
    pub up_bps: u64,
    pub down_bps: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub key: String,
    pub name: String,
    pub display_name: String,
    pub pid: u32,
    pub icon_data_uri: Option<String>,
    pub connections: u32,
    pub route: String,
    pub up_bps: u64,
    pub down_bps: u64,
    pub fading: bool,
    pub alert: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainEntry {
    pub key: String,
    pub browser: String, // "chrome" | "edge" | "firefox" | "brave" | "arc" | "browser"
    pub browser_name: String,
    pub browser_icon_data_uri: Option<String>,
    pub domain: String,
    pub connections: u32,
    pub route: String,
    pub fading: bool,
    pub alert: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HudAlert {
    pub kind: String, // "leak" | "proxy_left_on"
    pub message: String,
    pub app_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySnapshot {
    pub mode: String, // "real" | "mock"
    pub mock_scenario: String,
    pub timestamp_ms: u64,
    pub system_proxy_enabled: bool,
    pub system_proxy_server: String,
    pub clash_connected: bool,
    pub clash_controller: String,
    pub adapters: Vec<AdapterInfo>,
    pub company_nic: NicSummary,
    pub hotspot_nic: NicSummary,
    pub company_apps: Vec<AppEntry>,
    pub hotspot_apps: Vec<AppEntry>,
    pub company_domains: Vec<DomainEntry>,
    pub hotspot_domains: Vec<DomainEntry>,
    pub alerts: Vec<HudAlert>,
}
