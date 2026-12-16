//! Native Windows telemetry + Clash Mihomo fusion engine for NetSplit HUD.

mod clash;
mod domain;
mod mock;
mod model;
mod win_net;

use model::{AdapterInfo, AppEntry, DomainEntry, HudAlert, HudConfig, NicSummary, TelemetrySnapshot};
use nsh_core::prelude::*;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

/// What the native module exports to `App.tsx`.
#[native_module("netsplit-hud-native")]
fn native(registry: &mut Registry) {
    registry.class::<NetMonitor>();
}

struct CachedApp {
    entry: AppEntry,
    last_seen_ms: u64,
}

struct CachedDomain {
    entry: DomainEntry,
    last_seen_ms: u64,
}

/// Real-time dual-NIC + Clash Mihomo telemetry monitor with cooldown state & icon cache.
#[class]
pub struct NetMonitor {
    tick: u64,
    last_poll_ms: u64,
    /// interface index -> (in_octets, out_octets)
    prev_nic_octets: HashMap<u32, (u64, u64)>,
    /// lowercase exe path -> Option<data:image/png;base64,...>
    icon_cache: HashMap<String, Option<String>>,
    /// Cooldown maps so short connections don't flicker
    company_apps_state: HashMap<String, CachedApp>,
    hotspot_apps_state: HashMap<String, CachedApp>,
    company_domains_state: HashMap<String, CachedDomain>,
    hotspot_domains_state: HashMap<String, CachedDomain>,
}

const BRIGHT_HOLD_MS: u64 = 3_000;
const FADE_EXPIRE_MS: u64 = 11_000;

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn config_file_path() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("NetSplitHUD").join("config.json");
    }
    PathBuf::from("netsplit-hud-config.json")
}

fn is_hotspot_candidate(a: &AdapterInfo) -> bool {
    let desc = a.description.to_ascii_lowercase();
    let name = a.name.to_ascii_lowercase();
    desc.contains("apple")
        || desc.contains("iphone")
        || desc.contains("usb")
        || desc.contains("rndis")
        || desc.contains("mobile")
        || a.ipv4.starts_with("172.20.10.")
        || name.contains("热点")
        || name.contains("iphone")
}

/// Virtual / tunnel / VPN adapters that must never be mistaken for the "company" NIC
/// (WSL, Hyper-V, VMware, VirtualBox, TUN devices, SSL VPN clients, Bluetooth PAN ...).
fn is_virtual_adapter(a: &AdapterInfo) -> bool {
    let desc = a.description.to_ascii_lowercase();
    let name = a.name.to_ascii_lowercase();
    const MARKERS: [&str; 14] = [
        "vethernet",
        "hyper-v",
        "wsl",
        "vmware",
        "virtualbox",
        "vmnet",
        "loopback",
        "bluetooth",
        "sangfor",
        "ssl vpn",
        "sv-connection",
        "tap-windows",
        "wintun",
        "meta tunnel",
    ];
    MARKERS
        .iter()
        .any(|m| desc.contains(m) || name.contains(m))
}

fn pick_nics(
    adapters: &[AdapterInfo],
    cfg: &HudConfig,
) -> (Option<AdapterInfo>, Option<AdapterInfo>) {
    // 1. Hotspot NIC
    let hotspot = if !cfg.hotspot_nic_name.is_empty() {
        adapters
            .iter()
            .find(|a| a.name == cfg.hotspot_nic_name)
            .cloned()
    } else {
        adapters
            .iter()
            .find(|a| a.up && is_hotspot_candidate(a))
            .or_else(|| adapters.iter().find(|a| is_hotspot_candidate(a)))
            .cloned()
    };

    // 2. Company NIC (virtual adapters such as WSL / Hyper-V / VPN clients are never auto-picked)
    let hotspot_name = hotspot.as_ref().map(|h| h.name.as_str()).unwrap_or("");
    let company = if !cfg.company_nic_name.is_empty() {
        adapters
            .iter()
            .find(|a| a.name == cfg.company_nic_name)
            .cloned()
    } else {
        adapters
            .iter()
            .find(|a| a.up && a.name != hotspot_name && a.if_type == "wifi" && !is_virtual_adapter(a))
            .or_else(|| {
                adapters.iter().find(|a| {
                    a.up && a.name != hotspot_name && !a.ipv4.is_empty() && !is_virtual_adapter(a)
                })
            })
            .or_else(|| {
                adapters
                    .iter()
                    .find(|a| a.name != hotspot_name && !is_virtual_adapter(a))
            })
            .cloned()
    };

    (company, hotspot)
}

#[class]
impl NetMonitor {
    /// Creates a new telemetry monitor instance.
    pub fn new() -> Self {
        Self {
            tick: 0,
            last_poll_ms: 0,
            prev_nic_octets: HashMap::new(),
            icon_cache: HashMap::new(),
            company_apps_state: HashMap::new(),
            hotspot_apps_state: HashMap::new(),
            company_domains_state: HashMap::new(),
            hotspot_domains_state: HashMap::new(),
        }
    }

    /// Loads saved JSON config from `%APPDATA%\NetSplitHUD\config.json` (or returns defaults).
    pub fn load_config_json(&self) -> String {
        let path = config_file_path();
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(cfg) = serde_json::from_str::<HudConfig>(&raw) {
                return serde_json::to_string(&cfg).unwrap_or_else(|_| "{}".to_string());
            }
        }
        serde_json::to_string(&HudConfig::default()).unwrap_or_else(|_| "{}".to_string())
    }

    /// Persists JSON config to `%APPDATA%\NetSplitHUD\config.json`.
    pub fn save_config_json(&mut self, config_json: String) -> bool {
        let Ok(cfg) = serde_json::from_str::<HudConfig>(&config_json) else {
            return false;
        };
        let path = config_file_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(pretty) = serde_json::to_string_pretty(&cfg) {
            return std::fs::write(path, pretty).is_ok();
        }
        false
    }

    /// Polls a full real-time (or mock) dual-NIC telemetry snapshot as JSON.
    pub fn poll_snapshot_json(&mut self, config_json: String) -> String {
        let cfg: HudConfig = serde_json::from_str(&config_json).unwrap_or_default();
        self.tick = self.tick.wrapping_add(1);
        let now = now_ms();

        if cfg.mock_scenario != "off" && !cfg.mock_scenario.is_empty() {
            let snap = mock::build_mock_snapshot(&cfg.mock_scenario, self.tick, now);
            return serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string());
        }

        let snap = self.poll_real(&cfg, now);
        serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string())
    }
}

impl NetMonitor {
    fn get_cached_icon(&mut self, exe_path: &str) -> Option<String> {
        if exe_path.is_empty() {
            return None;
        }
        let key = exe_path.to_ascii_lowercase();
        if let Some(cached) = self.icon_cache.get(&key) {
            return cached.clone();
        }
        let icon = win_net::extract_icon_data_uri(exe_path);
        self.icon_cache.insert(key, icon.clone());
        icon
    }

    fn calc_nic_speed(&mut self, adapter: Option<&AdapterInfo>, dt_ms: u64) -> (u64, u64) {
        let Some(a) = adapter else {
            return (0, 0);
        };
        let prev = self.prev_nic_octets.insert(a.if_index, (a.in_octets, a.out_octets));
        if let Some((prev_in, prev_out)) = prev {
            if dt_ms >= 200 {
                let down = a.in_octets.saturating_sub(prev_in) * 1000 / dt_ms;
                let up = a.out_octets.saturating_sub(prev_out) * 1000 / dt_ms;
                return (up, down);
            }
        }
        (0, 0)
    }

    fn poll_real(&mut self, cfg: &HudConfig, now: u64) -> TelemetrySnapshot {
        let dt_ms = if self.last_poll_ms == 0 {
            1000
        } else {
            now.saturating_sub(self.last_poll_ms).max(200)
        };
        self.last_poll_ms = now;

        let adapters = win_net::list_adapters();
        let (company_opt, hotspot_opt) = pick_nics(&adapters, cfg);
        let (company_up, company_down) = self.calc_nic_speed(company_opt.as_ref(), dt_ms);
        let (hotspot_up, hotspot_down) = self.calc_nic_speed(hotspot_opt.as_ref(), dt_ms);

        let sys_proxy = win_net::read_system_proxy();
        let clash_snap = clash::fetch_clash_connections(&cfg.clash_controller, &cfg.clash_secret);

        let company_ips: HashSet<String> = company_opt
            .as_ref()
            .map(|a| a.all_ipv4.iter().cloned().collect())
            .unwrap_or_default();
        let hotspot_ips: HashSet<String> = hotspot_opt
            .as_ref()
            .map(|a| a.all_ipv4.iter().cloned().collect())
            .unwrap_or_default();

        let company_name = company_opt
            .as_ref()
            .map(|a| a.name.clone())
            .unwrap_or_else(|| "未检测到".to_string());
        let hotspot_name = hotspot_opt
            .as_ref()
            .map(|a| a.name.clone())
            .unwrap_or_else(|| "未连接".to_string());

        let sensitive_set: HashSet<String> = cfg
            .sensitive_apps
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();

        // Active items for THIS poll tick
        let mut cur_company_apps: HashMap<String, AppEntry> = HashMap::new();
        let mut cur_hotspot_apps: HashMap<String, AppEntry> = HashMap::new();
        let mut cur_company_domains: HashMap<String, DomainEntry> = HashMap::new();
        let mut cur_hotspot_domains: HashMap<String, DomainEntry> = HashMap::new();

        // 1. Ingest Clash Mihomo `/connections` (highest fidelity: exact process + domain + chain)
        // ProxyBridge (WinDivert) re-routes selected apps into the local proxy *before* packets leave the NIC,
        // yet Windows' TCP table still shows them bound to the default (company) NIC. When ProxyBridge is
        // actively relaying proxied traffic, those sensitive-app sockets are treated as diverted, not leaked.
        let proxybridge_active = clash_snap.connections.iter().any(|c| {
            c.process.to_ascii_lowercase().contains("proxybridge")
                && !clash::is_direct_chain(&c.chains)
        });
        for conn in &clash_snap.connections {
            let exe_name = if !conn.process.is_empty() {
                conn.process.clone()
            } else {
                std::path::Path::new(&conn.process_path)
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default()
            };
            if exe_name.is_empty() {
                continue;
            }
            if cfg.hide_system_processes && domain::is_system_process(&exe_name) {
                continue;
            }

            let is_direct = clash::is_direct_chain(&conn.chains);
            let icon = self.get_cached_icon(&conn.process_path);
            let raw_host = if !conn.host.is_empty() {
                conn.host.as_str()
            } else {
                conn.destination_ip.as_str()
            };

            if let Some((browser_id, browser_name)) = domain::identify_browser(&exe_name) {
                let mut main_domain = domain::extract_main_domain(raw_host);
                if main_domain.is_empty() {
                    continue;
                }
                if let Some(alias) = cfg.ip_aliases.get(&main_domain) {
                    main_domain = alias.clone();
                }
                let dkey = format!("{browser_id}::{main_domain}");
                let route = if is_direct {
                    format!("Clash DIRECT → {company_name}")
                } else {
                    let node = conn.chains.first().map(|s| s.as_str()).unwrap_or("Proxy");
                    format!("Clash ({node}) → {hotspot_name}")
                };
                let target_map = if is_direct {
                    &mut cur_company_domains
                } else {
                    &mut cur_hotspot_domains
                };
                target_map
                    .entry(dkey.clone())
                    .and_modify(|e| {
                        e.connections += 1;
                    })
                    .or_insert_with(|| DomainEntry {
                        key: dkey,
                        browser: browser_id.to_string(),
                        browser_name: browser_name.to_string(),
                        browser_icon_data_uri: icon,
                        domain: main_domain,
                        connections: 1,
                        route,
                        fading: false,
                        alert: false,
                    });
            } else {
                let app_key = domain::normalize_app_group_key(&exe_name);
                let is_sensitive = sensitive_set.contains(&exe_name.to_ascii_lowercase())
                    || sensitive_set.contains(&app_key);
                let route = if is_direct {
                    format!("Clash DIRECT → {company_name}")
                } else {
                    let node = conn.chains.first().map(|s| s.as_str()).unwrap_or("Proxy");
                    format!("Clash ({node}) → {hotspot_name}")
                };
                let target_map = if is_direct {
                    &mut cur_company_apps
                } else {
                    &mut cur_hotspot_apps
                };
                target_map
                    .entry(app_key.clone())
                    .and_modify(|e| {
                        e.connections += 1;
                    })
                    .or_insert_with(|| AppEntry {
                        key: app_key,
                        name: exe_name.clone(),
                        display_name: domain::friendly_app_name(&exe_name),
                        pid: 0,
                        icon_data_uri: icon,
                        connections: 1,
                        route,
                        up_bps: 0,
                        down_bps: 0,
                        fading: false,
                        alert: is_direct && is_sensitive,
                    });
            }
        }

        // 2. Ingest Windows native active TCP connections (for direct NIC traffic)
        let tcp_conns = win_net::list_active_tcp_connections();
        let mut pid_cache: HashMap<u32, (String, String)> = HashMap::new();
        for conn in tcp_conns {
            if conn.local_ip.is_loopback() || conn.remote_ip.is_loopback() {
                continue;
            }
            let local_str = conn.local_ip.to_string();
            let on_company = company_ips.contains(&local_str);
            let on_hotspot = hotspot_ips.contains(&local_str);
            if !on_company && !on_hotspot {
                continue;
            }

            let Some((exe_name, exe_path)) = win_net::resolve_pid_cached(conn.pid, &mut pid_cache)
            else {
                continue;
            };
            if cfg.hide_system_processes && domain::is_system_process(&exe_name) {
                continue;
            }

            // Sensitive app on the company NIC while ProxyBridge is relaying => diverted to hotspot path
            let pre_key = domain::normalize_app_group_key(&exe_name);
            let pre_sensitive = sensitive_set.contains(&exe_name.to_ascii_lowercase())
                || sensitive_set.contains(&pre_key);
            let diverted = on_company && proxybridge_active && pre_sensitive;
            let on_company = on_company && !diverted;

            let icon = self.get_cached_icon(&exe_path);

            if let Some((browser_id, browser_name)) = domain::identify_browser(&exe_name) {
                let remote_str = conn.remote_ip.to_string();
                let label = cfg
                    .ip_aliases
                    .get(&remote_str)
                    .cloned()
                    .unwrap_or(remote_str);
                let dkey = format!("{browser_id}::{label}");
                let route = if on_company {
                    format!("直连 → {company_name}")
                } else {
                    format!("直连 → {hotspot_name}")
                };
                let target_map = if on_company {
                    &mut cur_company_domains
                } else {
                    &mut cur_hotspot_domains
                };
                target_map
                    .entry(dkey.clone())
                    .and_modify(|e| {
                        e.connections += 1;
                    })
                    .or_insert_with(|| DomainEntry {
                        key: dkey,
                        browser: browser_id.to_string(),
                        browser_name: browser_name.to_string(),
                        browser_icon_data_uri: icon,
                        domain: label,
                        connections: 1,
                        route,
                        fading: false,
                        alert: false,
                    });
            } else {
                let app_key = domain::normalize_app_group_key(&exe_name);
                let is_sensitive = sensitive_set.contains(&exe_name.to_ascii_lowercase())
                    || sensitive_set.contains(&app_key);
                let route = if diverted {
                    format!(
                        "ProxyBridge 接管 → Clash → {hotspot_name} ({}:{})",
                        conn.remote_ip, conn.remote_port
                    )
                } else if on_company {
                    format!("直连 {company_name} ({}:{})", conn.remote_ip, conn.remote_port)
                } else {
                    format!("直连 {hotspot_name} ({}:{})", conn.remote_ip, conn.remote_port)
                };
                let target_map = if on_company {
                    &mut cur_company_apps
                } else {
                    &mut cur_hotspot_apps
                };
                target_map
                    .entry(app_key.clone())
                    .and_modify(|e| {
                        e.connections += 1;
                        if e.pid == 0 {
                            e.pid = conn.pid;
                        }
                    })
                    .or_insert_with(|| AppEntry {
                        key: app_key,
                        name: exe_name.clone(),
                        display_name: domain::friendly_app_name(&exe_name),
                        pid: conn.pid,
                        icon_data_uri: icon,
                        connections: 1,
                        route,
                        up_bps: 0,
                        down_bps: 0,
                        fading: false,
                        alert: on_company && is_sensitive,
                    });
            }
        }

        // 3. Merge into cooldown state maps (anti-flicker)
        let company_apps = merge_app_state(&mut self.company_apps_state, cur_company_apps, now);
        let hotspot_apps = merge_app_state(&mut self.hotspot_apps_state, cur_hotspot_apps, now);
        let company_domains =
            merge_domain_state(&mut self.company_domains_state, cur_company_domains, now);
        let hotspot_domains =
            merge_domain_state(&mut self.hotspot_domains_state, cur_hotspot_domains, now);

        // 4. Build alerts
        let mut alerts = Vec::new();
        for app in &company_apps {
            if app.alert && !app.fading {
                alerts.push(HudAlert {
                    kind: "leak".to_string(),
                    message: format!("越界告警：{} 正在尝试走公司网 {}", app.name, company_name),
                    app_key: Some(app.key.clone()),
                });
            }
        }

        let hotspot_online = hotspot_opt.as_ref().map(|a| a.up && !a.ipv4.is_empty()).unwrap_or(false);
        if !hotspot_online && sys_proxy.enabled && !clash_snap.connected {
            alerts.push(HudAlert {
                kind: "proxy_left_on".to_string(),
                message: "手机热点未连接，但系统代理仍开启，建议在 Clash 中关闭".to_string(),
                app_key: None,
            });
        }

        TelemetrySnapshot {
            mode: "real".to_string(),
            mock_scenario: "off".to_string(),
            timestamp_ms: now,
            system_proxy_enabled: sys_proxy.enabled,
            system_proxy_server: sys_proxy.server,
            clash_connected: clash_snap.connected,
            clash_controller: clash_snap.controller,
            adapters,
            company_nic: NicSummary {
                name: company_name.clone(),
                label: format!("公司网 · {company_name}"),
                ipv4: company_opt.as_ref().map(|a| a.ipv4.clone()).unwrap_or_default(),
                online: company_opt.as_ref().map(|a| a.up).unwrap_or(false),
                up_bps: company_up,
                down_bps: company_down,
            },
            hotspot_nic: NicSummary {
                name: hotspot_name.clone(),
                label: format!("手机热点 · {hotspot_name}"),
                ipv4: hotspot_opt.as_ref().map(|a| a.ipv4.clone()).unwrap_or_default(),
                online: hotspot_online,
                up_bps: hotspot_up,
                down_bps: hotspot_down,
            },
            company_apps,
            hotspot_apps,
            company_domains,
            hotspot_domains,
            alerts,
        }
    }
}

fn merge_app_state(
    state: &mut HashMap<String, CachedApp>,
    current: HashMap<String, AppEntry>,
    now: u64,
) -> Vec<AppEntry> {
    for (k, v) in current {
        state.insert(
            k,
            CachedApp {
                entry: v,
                last_seen_ms: now,
            },
        );
    }
    state.retain(|_, v| now.saturating_sub(v.last_seen_ms) <= FADE_EXPIRE_MS);

    let mut out: Vec<AppEntry> = state
        .values()
        .map(|v| {
            let mut e = v.entry.clone();
            e.fading = now.saturating_sub(v.last_seen_ms) > BRIGHT_HOLD_MS;
            e
        })
        .collect();
    out.sort_by(|a, b| {
        b.alert
            .cmp(&a.alert)
            .then_with(|| a.fading.cmp(&b.fading))
            .then_with(|| b.connections.cmp(&a.connections))
            .then_with(|| a.key.cmp(&b.key))
    });
    out
}

fn merge_domain_state(
    state: &mut HashMap<String, CachedDomain>,
    current: HashMap<String, DomainEntry>,
    now: u64,
) -> Vec<DomainEntry> {
    for (k, v) in current {
        state.insert(
            k,
            CachedDomain {
                entry: v,
                last_seen_ms: now,
            },
        );
    }
    state.retain(|_, v| now.saturating_sub(v.last_seen_ms) <= FADE_EXPIRE_MS);

    let mut out: Vec<DomainEntry> = state
        .values()
        .map(|v| {
            let mut e = v.entry.clone();
            e.fading = now.saturating_sub(v.last_seen_ms) > BRIGHT_HOLD_MS;
            e
        })
        .collect();
    out.sort_by(|a, b| {
        a.fading
            .cmp(&b.fading)
            .then_with(|| b.connections.cmp(&a.connections))
            .then_with(|| a.domain.cmp(&b.domain))
    });
    out
}
