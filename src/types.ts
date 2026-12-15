export interface HudConfig {
  companyNicName: string;
  hotspotNicName: string;
  clashController: string;
  clashSecret: string;
  sensitiveApps: string[];
  hideSystemProcesses: boolean;
  layout: "horizontal" | "vertical";
  opacity: number;
  showAppNames: boolean;
  iconSize: "mini" | "sm" | "md" | "lg";
  windowLevel: "desktopIcon" | "normal" | "floating";
  mockScenario: "off" | "normal" | "leak" | "offline";
  ipAliases: Record<string, string>;
}

export interface AdapterInfo {
  name: string;
  description: string;
  ipv4: string;
  allIpv4: string[];
  up: boolean;
  ifType: "wifi" | "ethernet" | "other";
  ifIndex: number;
  inOctets: number;
  outOctets: number;
}

export interface NicSummary {
  name: string;
  label: string;
  ipv4: string;
  online: boolean;
  upBps: number;
  downBps: number;
}

export interface AppEntry {
  key: string;
  name: string;
  displayName: string;
  pid: number;
  iconDataUri: string | null;
  connections: number;
  route: string;
  upBps: number;
  downBps: number;
  fading: boolean;
  alert: boolean;
}

export interface DomainEntry {
  key: string;
  browser: string;
  browserName: string;
  browserIconDataUri: string | null;
  domain: string;
  connections: number;
  route: string;
  fading: boolean;
  alert: boolean;
}

export interface HudAlert {
  kind: "leak" | "proxy_left_on";
  message: string;
  appKey: string | null;
}

export interface TelemetrySnapshot {
  mode: "real" | "mock";
  mockScenario: string;
  timestampMs: number;
  systemProxyEnabled: boolean;
  systemProxyServer: string;
  clashConnected: boolean;
  clashController: string;
  adapters: AdapterInfo[];
  companyNic: NicSummary;
  hotspotNic: NicSummary;
  companyApps: AppEntry[];
  hotspotApps: AppEntry[];
  companyDomains: DomainEntry[];
  hotspotDomains: DomainEntry[];
  alerts: HudAlert[];
}

export const DEFAULT_CONFIG: HudConfig = {
  companyNicName: "",
  hotspotNicName: "",
  clashController: "",
  clashSecret: "",
  sensitiveApps: [
    "codex.exe",
    "antigravity.exe",
    "language_server.exe",
    "language_server_windows_x64.exe",
  ],
  hideSystemProcesses: true,
  layout: "horizontal",
  opacity: 0.78,
  showAppNames: false,
  iconSize: "lg",
  windowLevel: "desktopIcon",
  mockScenario: "off",
  ipAliases: {},
};
