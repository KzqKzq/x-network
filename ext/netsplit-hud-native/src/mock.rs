use crate::model::{AdapterInfo, AppEntry, DomainEntry, HudAlert, NicSummary, TelemetrySnapshot};

/// Builds a realistic simulated dual-NIC telemetry snapshot for local development & demos.
pub fn build_mock_snapshot(scenario: &str, tick: u64, now_ms: u64) -> TelemetrySnapshot {
    let wave_a = ((tick % 7) * 2100) + 10_400;
    let wave_b = ((tick % 5) * 14_200) + 74_000;
    let wave_c = ((tick % 9) * 8_900) + 38_000;
    let wave_d = ((tick % 6) * 195_000) + 920_000;

    let is_leak = scenario == "leak";
    let is_offline = scenario == "offline";

    let adapters = vec![
        AdapterInfo {
            name: "WLAN 2".to_string(),
            description: "Intel(R) Wi-Fi 6E AX211 160MHz".to_string(),
            ipv4: "172.19.24.108".to_string(),
            all_ipv4: vec!["172.19.24.108".to_string()],
            up: true,
            if_type: "wifi".to_string(),
            if_index: 12,
            in_octets: 0,
            out_octets: 0,
        },
        AdapterInfo {
            name: "以太网 2".to_string(),
            description: "Apple Mobile Device Ethernet".to_string(),
            ipv4: if is_offline {
                String::new()
            } else {
                "172.20.10.2".to_string()
            },
            all_ipv4: if is_offline {
                vec![]
            } else {
                vec!["172.20.10.2".to_string()]
            },
            up: !is_offline,
            if_type: "ethernet".to_string(),
            if_index: 27,
            in_octets: 0,
            out_octets: 0,
        },
    ];

    let mut company_apps = vec![
        AppEntry {
            key: "dingtalk.exe".to_string(),
            name: "DingTalk.exe".to_string(),
            display_name: "钉钉".to_string(),
            pid: 11420,
            icon_data_uri: None,
            connections: 3,
            route: "直连 WLAN 2".to_string(),
            up_bps: 4_200,
            down_bps: 22_800,
            fading: false,
            alert: false,
        },
        AppEntry {
            key: "ssh.exe".to_string(),
            name: "ssh.exe".to_string(),
            display_name: "SSH".to_string(),
            pid: 8920,
            icon_data_uri: None,
            connections: 1,
            route: "直连 172.19.16.3:22".to_string(),
            up_bps: 1_200,
            down_bps: 3_600,
            fading: false,
            alert: false,
        },
        AppEntry {
            key: "spoolsv.exe".to_string(),
            name: "spoolsv.exe".to_string(),
            display_name: "打印".to_string(),
            pid: 3212,
            icon_data_uri: None,
            connections: 1,
            route: "直连 172.19.15.3".to_string(),
            up_bps: 0,
            down_bps: 0,
            fading: true,
            alert: false,
        },
    ];

    let mut hotspot_apps = if is_offline {
        Vec::new()
    } else {
        vec![
            AppEntry {
                key: "antigravity.exe".to_string(),
                name: "language_server.exe".to_string(),
                display_name: "Antigravity".to_string(),
                pid: 27536,
                icon_data_uri: None,
                connections: 4,
                route: "ProxyBridge → 127.0.0.1:7897 → 以太网 2".to_string(),
                up_bps: 18_400,
                down_bps: 420_000,
                fading: false,
                alert: false,
            },
            AppEntry {
                key: "codex.exe".to_string(),
                name: "codex.exe".to_string(),
                display_name: "Codex".to_string(),
                pid: 33568,
                icon_data_uri: None,
                connections: 2,
                route: "ProxyBridge → 127.0.0.1:7897 → 以太网 2".to_string(),
                up_bps: 9_600,
                down_bps: 185_000,
                fading: false,
                alert: false,
            },
            AppEntry {
                key: "verge-mihomo.exe".to_string(),
                name: "verge-mihomo.exe".to_string(),
                display_name: "Clash".to_string(),
                pid: 16480,
                icon_data_uri: None,
                connections: 6,
                route: "绑定出口 172.20.10.2 (非 TUN)".to_string(),
                up_bps: wave_c,
                down_bps: wave_d,
                fading: false,
                alert: false,
            },
        ]
    };

    let mut alerts = Vec::new();
    if is_leak {
        hotspot_apps.retain(|a| a.key != "codex.exe");
        company_apps.push(AppEntry {
            key: "codex.exe".to_string(),
            name: "codex.exe".to_string(),
            display_name: "Codex".to_string(),
            pid: 33568,
            icon_data_uri: None,
            connections: 1,
            route: "越界直连 WLAN 2".to_string(),
            up_bps: 3_100,
            down_bps: 9_400,
            fading: false,
            alert: true,
        });
        alerts.push(HudAlert {
            kind: "leak".to_string(),
            message: "越界告警：codex.exe 正在尝试走公司网 WLAN 2".to_string(),
            app_key: Some("codex.exe".to_string()),
        });
    }

    if is_offline {
        alerts.push(HudAlert {
            kind: "proxy_left_on".to_string(),
            message: "手机热点已断开，系统代理仍开启，建议在 Clash 中关闭".to_string(),
            app_key: None,
        });
    }

    let company_domains = vec![
        DomainEntry {
            key: "chrome::baidu.com".to_string(),
            browser: "chrome".to_string(),
            browser_name: "Chrome".to_string(),
            browser_icon_data_uri: None,
            domain: "baidu.com".to_string(),
            connections: 2,
            route: "Clash DIRECT → WLAN 2".to_string(),
            fading: false,
            alert: false,
        },
        DomainEntry {
            key: "chrome::oa.corp.cn".to_string(),
            browser: "chrome".to_string(),
            browser_name: "Chrome".to_string(),
            browser_icon_data_uri: None,
            domain: "oa.corp.cn".to_string(),
            connections: 1,
            route: "绕过系统代理直连 → WLAN 2".to_string(),
            fading: false,
            alert: false,
        },
        DomainEntry {
            key: "edge::172.19.16.3".to_string(),
            browser: "edge".to_string(),
            browser_name: "Edge".to_string(),
            browser_icon_data_uri: None,
            domain: "172.19.16.3".to_string(),
            connections: 1,
            route: "公司内网直连 → WLAN 2".to_string(),
            fading: false,
            alert: false,
        },
    ];

    let hotspot_domains = if is_offline {
        Vec::new()
    } else {
        vec![
            DomainEntry {
                key: "chrome::google.com".to_string(),
                browser: "chrome".to_string(),
                browser_name: "Chrome".to_string(),
                browser_icon_data_uri: None,
                domain: "google.com".to_string(),
                connections: 5,
                route: "Clash 代理节点 → 以太网 2".to_string(),
                fading: false,
                alert: false,
            },
            DomainEntry {
                key: "chrome::chatgpt.com".to_string(),
                browser: "chrome".to_string(),
                browser_name: "Chrome".to_string(),
                browser_icon_data_uri: None,
                domain: "chatgpt.com".to_string(),
                connections: 3,
                route: "Clash 代理节点 → 以太网 2".to_string(),
                fading: false,
                alert: false,
            },
            DomainEntry {
                key: "chrome::github.com".to_string(),
                browser: "chrome".to_string(),
                browser_name: "Chrome".to_string(),
                browser_icon_data_uri: None,
                domain: "github.com".to_string(),
                connections: 4,
                route: "Clash 代理节点 → 以太网 2".to_string(),
                fading: false,
                alert: false,
            },
        ]
    };

    TelemetrySnapshot {
        mode: "mock".to_string(),
        mock_scenario: scenario.to_string(),
        timestamp_ms: now_ms,
        system_proxy_enabled: true,
        system_proxy_server: "127.0.0.1:7897".to_string(),
        clash_connected: !is_offline,
        clash_controller: "127.0.0.1:9097".to_string(),
        adapters,
        company_nic: NicSummary {
            name: "WLAN 2".to_string(),
            label: "公司网 · WLAN 2".to_string(),
            ipv4: "172.19.24.108".to_string(),
            online: true,
            up_bps: wave_a,
            down_bps: wave_b,
        },
        hotspot_nic: NicSummary {
            name: "以太网 2".to_string(),
            label: "手机热点 · 以太网 2".to_string(),
            ipv4: if is_offline {
                String::new()
            } else {
                "172.20.10.2".to_string()
            },
            online: !is_offline,
            up_bps: if is_offline { 0 } else { wave_c },
            down_bps: if is_offline { 0 } else { wave_d },
        },
        company_apps,
        hotspot_apps,
        company_domains,
        hotspot_domains,
        alerts,
    }
}
