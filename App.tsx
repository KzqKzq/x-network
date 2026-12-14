import {
  cleanup,
  effect,
  Image,
  mount,
  signal,
  Text,
  View,
} from "nsh";
import {
  Application,
  GlobalShortcut,
  Tray,
  Window,
  type WindowRef,
} from "nsh/desktop";
import { NetMonitor } from "netsplit-hud-native";
import { formatSpeedPair } from "./src/format";
import { browserIcon, fallbackAppIcon, ICONS } from "./src/icons";
import {
  DEFAULT_CONFIG,
  type AppEntry,
  type DomainEntry,
  type HudConfig,
  type TelemetrySnapshot,
} from "./src/types";

const monitor = new NetMonitor();

function loadInitialConfig(): HudConfig {
  try {
    const raw = monitor.loadConfigJson();
    const parsed = JSON.parse(raw) as Partial<HudConfig>;
    const merged: HudConfig = { ...DEFAULT_CONFIG, ...parsed };
    // Optional env overrides for automated preview/testing
    const envMock =
      typeof process !== "undefined" ? process.env?.NETSPLIT_MOCK : undefined;
    if (
      envMock === "off" ||
      envMock === "normal" ||
      envMock === "leak" ||
      envMock === "offline"
    ) {
      merged.mockScenario = envMock;
    }
    const envLayout =
      typeof process !== "undefined" ? process.env?.NETSPLIT_LAYOUT : undefined;
    if (envLayout === "horizontal" || envLayout === "vertical") {
      merged.layout = envLayout;
    }
    return merged;
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

const initialConfig = loadInitialConfig();
const initialCollapsed =
  typeof process !== "undefined" && process.env?.NETSPLIT_PILL === "1";

const configSig = signal<HudConfig>(initialConfig);
const collapsedSig = signal<boolean>(initialCollapsed);
const clickThroughSig = signal<boolean>(false);
const settingsOpenSig = signal<boolean>(false);
const hoverDetailSig = signal<string>("");
const snapshotSig = signal<TelemetrySnapshot | null>(null);
const winRefSig = signal<WindowRef | null>(null);

function updateConfig(patch: Partial<HudConfig>) {
  const next: HudConfig = { ...configSig(), ...patch };
  configSig.set(next);
  monitor.saveConfigJson(JSON.stringify(next));
  pollNow(next);
}

function pollNow(cfg: HudConfig = configSig()) {
  try {
    const raw = monitor.pollSnapshotJson(JSON.stringify(cfg));
    const parsed = JSON.parse(raw) as TelemetrySnapshot;
    snapshotSig.set(parsed);
  } catch {
    // Keep previous snapshot on transient parse error
  }
}

// Initial synchronous poll so first frame is populated immediately
pollNow(initialConfig);

function rgbaZinc(alpha: number): string {
  const a = Math.max(0.4, Math.min(0.96, alpha));
  return `rgba(9, 9, 11, ${a.toFixed(2)})`;
}

function AppTile(props: { app: AppEntry; showName: boolean }) {
  const a = props.app;
  const iconSrc = a.iconDataUri || fallbackAppIcon(a.key);
  const tip = `${a.name}${a.pid ? ` (PID ${a.pid})` : ""} · ${a.connections}条连接 · ${a.route}`;
  return (
    <View
      testID={`app-${a.key}`}
      tooltip={tip}
      onMouseEnter={() => hoverDetailSig.set(tip)}
      onMouseLeave={() => hoverDetailSig.set("")}
      hoverStyle={{
        backgroundColor: a.alert
          ? "rgba(153, 27, 27, 0.58)"
          : "rgba(39, 39, 42, 0.92)",
        borderColor: a.alert
          ? "rgba(248, 113, 113, 0.95)"
          : "rgba(255, 255, 255, 0.22)",
      }}
      style={{
        width: props.showName ? 54 : 36,
        minHeight: 36,
        paddingVertical: props.showName ? 4 : 0,
        paddingHorizontal: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: a.alert
          ? "rgba(239, 68, 68, 0.78)"
          : "rgba(255, 255, 255, 0.10)",
        backgroundColor: a.alert
          ? "rgba(127, 29, 29, 0.45)"
          : "rgba(24, 24, 27, 0.78)",
        opacity: a.fading ? 0.45 : 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 2,
        position: "relative",
      }}
    >
      <Image src={iconSrc} style={{ width: 18, height: 18, borderRadius: 3 }} />
      {props.showName ? (
        <Text
          style={{
            numberOfLines: 1,
            fontSize: 10,
            color: a.alert ? "#fecaca" : "#d4d4d8",
          }}
        >
          {a.displayName}
        </Text>
      ) : null}
      <View
        style={{
          position: "absolute",
          top: 3,
          right: 3,
          width: 5,
          height: 5,
          borderRadius: 99,
          backgroundColor: a.alert
            ? "#ef4444"
            : a.fading
              ? "#71717a"
              : "#22c55e",
        }}
      />
    </View>
  );
}

function DomainRow(props: { item: DomainEntry }) {
  const d = props.item;
  const iconSrc = d.browserIconDataUri || browserIcon(d.browser);
  const tip = `${d.browserName} · ${d.domain} (${d.connections}条) · ${d.route}`;
  return (
    <View
      testID={`domain-${d.key}`}
      tooltip={tip}
      onMouseEnter={() => hoverDetailSig.set(tip)}
      onMouseLeave={() => hoverDetailSig.set("")}
      hoverStyle={{ backgroundColor: "rgba(255, 255, 255, 0.06)" }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: 5,
        opacity: d.fading ? 0.48 : 1,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
        <Image src={iconSrc} style={{ width: 13, height: 13, borderRadius: 2 }} />
        <Text
          style={{
            numberOfLines: 1,
            fontSize: 12,
            color: "#e4e4e7",
            flex: 1,
          }}
        >
          {d.domain}
        </Text>
      </View>
      <Text
        style={{
          fontSize: 11,
          color: "#71717a",
        }}
      >
        {String(d.connections)}
      </Text>
    </View>
  );
}

function NicPanel(props: {
  kind: "company" | "hotspot";
  title: string;
  online: boolean;
  speedText: string;
  apps: AppEntry[];
  domains: DomainEntry[];
  showNames: boolean;
  offlineHint: string;
}) {
  const isCompany = props.kind === "company";
  const headerIcon = isCompany
    ? ICONS.wifi
    : props.online
      ? ICONS.smartphone
      : ICONS.smartphoneMuted;

  return (
    <View
      style={{
        flex: 1,
        padding: 10,
        gap: 8,
        opacity: props.online || isCompany ? 1 : 0.58,
      }}
    >
      {/* 区域标题 + 实时网速 */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1 }}>
          <Image src={headerIcon} style={{ width: 13, height: 13 }} />
          <Text
            style={{
              numberOfLines: 1,
              fontSize: 12,
              fontWeight: "600",
              color: "#e4e4e7",
              flex: 1,
            }}
          >
            {props.title}
          </Text>
        </View>
        <Text style={{ fontSize: 11, color: "#71717a" }}>
          {props.online ? props.speedText : "离线"}
        </Text>
      </View>

      {!props.online && !isCompany ? (
        <View
          style={{
            paddingVertical: 18,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 11, color: "#71717a" }}>{props.offlineHint}</Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {/* 普通应用图标网格 */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 6,
              minHeight: 36,
              alignItems: "center",
            }}
          >
            {props.apps.length > 0 ? (
              props.apps.slice(0, 12).map((app) => (
                <AppTile app={app} showName={props.showNames} />
              ))
            ) : (
              <Text style={{ fontSize: 11, color: "#52525b" }}>暂无活跃应用</Text>
            )}
          </View>

          {/* 细分割线 */}
          <View style={{ height: 1, backgroundColor: "rgba(255, 255, 255, 0.07)" }} />

          {/* 浏览器主域名列表 */}
          <View style={{ gap: 2 }}>
            {props.domains.length > 0 ? (
              props.domains.slice(0, 6).map((d) => <DomainRow item={d} />)
            ) : (
              <Text style={{ fontSize: 11, color: "#52525b", paddingHorizontal: 4 }}>
                暂无浏览器流量
              </Text>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

function PillChip(props: {
  label: string;
  active?: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <View
      desktop={{ windowDrag: false }}
      onPress={props.onPress}
      hoverStyle={{ backgroundColor: "rgba(255, 255, 255, 0.12)" }}
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 5,
        borderWidth: 1,
        borderColor: props.danger
          ? "rgba(239, 68, 68, 0.5)"
          : props.active
            ? "rgba(250, 250, 250, 0.35)"
            : "rgba(255, 255, 255, 0.10)",
        backgroundColor: props.danger
          ? "rgba(127, 29, 29, 0.4)"
          : props.active
            ? "#fafafa"
            : "rgba(24, 24, 27, 0.8)",
      }}
    >
      <Text
        style={{
          fontSize: 11,
          fontWeight: "500",
          color: props.danger
            ? "#fecaca"
            : props.active
              ? "#09090b"
              : "#a1a1aa",
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

function HudApp() {
  // Periodic telemetry polling every 1 second
  effect(() => {
    const timer = setInterval(() => {
      pollNow(configSig());
    }, 1000);
    cleanup(() => clearInterval(timer));
  });

  // Global shortcut Ctrl+Alt+P to toggle click-through anytime
  effect(() => {
    void GlobalShortcut.register("ctrl+alt+p", () => {
      clickThroughSig.update((v) => !v);
    });
    cleanup(() => GlobalShortcut.unregister("ctrl+alt+p"));
  });

  // Sync Windows System Tray icon & menu reactively
  effect(() => {
    const cfg = configSig();
    const collapsed = collapsedSig();
    const ct = clickThroughSig();
    const snap = snapshotSig();
    const hasLeak = (snap?.alerts ?? []).some((a) => a.kind === "leak");

    Tray.set({
      icon: ICONS.tray,
      tooltip: hasLeak
        ? "NetSplit HUD — 检测到敏感应用越界告警！"
        : "NetSplit HUD — 双网卡实时分流监控",
      onClick: () => {
        collapsedSig.update((v) => !v);
        winRefSig()?.show();
      },
      menu: [
        {
          label: collapsed ? "展开双网卡浮窗" : "收起为极简胶囊",
          onSelect: () => collapsedSig.update((v) => !v),
        },
        {
          label: ct ? "关闭鼠标穿透 (Ctrl+Alt+P)" : "开启鼠标穿透 (Ctrl+Alt+P)",
          checked: ct,
          onSelect: () => clickThroughSig.update((v) => !v),
        },
        {
          label: cfg.layout === "horizontal" ? "切换为上下分栏" : "切换为左右分栏",
          onSelect: () =>
            updateConfig({
              layout: cfg.layout === "horizontal" ? "vertical" : "horizontal",
            }),
        },
        { type: "separator" },
        {
          label: "数据源：实时监控",
          checked: cfg.mockScenario === "off",
          onSelect: () => updateConfig({ mockScenario: "off" }),
        },
        {
          label: "数据源：仿真 · 正常双网卡",
          checked: cfg.mockScenario === "normal",
          onSelect: () => updateConfig({ mockScenario: "normal" }),
        },
        {
          label: "数据源：仿真 · 串网越界告警",
          checked: cfg.mockScenario === "leak",
          onSelect: () => updateConfig({ mockScenario: "leak" }),
        },
        {
          label: "数据源：仿真 · 热点断开提醒",
          checked: cfg.mockScenario === "offline",
          onSelect: () => updateConfig({ mockScenario: "offline" }),
        },
        { type: "separator" },
        {
          label: settingsOpenSig() ? "关闭设置面板" : "打开设置面板",
          onSelect: () => {
            collapsedSig.set(false);
            settingsOpenSig.update((v) => !v);
          },
        },
        {
          label: "退出 NetSplit HUD",
          onSelect: () => Application.quit(),
        },
      ],
    });
  });

  // Resize window width cleanly when switching between pill / horizontal / vertical
  effect(() => {
    const win = winRefSig();
    if (!win) return;
    const collapsed = collapsedSig();
    const layout = configSig().layout;
    const targetWidth = collapsed ? 276 : layout === "vertical" ? 264 : 444;
    win.setBounds({ size: { width: targetWidth } });
  });

  const cfg = configSig();
  const snap = snapshotSig();
  const collapsed = collapsedSig();
  const ct = clickThroughSig();
  const settingsOpen = settingsOpenSig();
  const hoverDetail = hoverDetailSig();

  const alerts = snap?.alerts ?? [];
  const hasLeak = alerts.some((a) => a.kind === "leak");
  const hasWarn = alerts.some((a) => a.kind === "proxy_left_on");
  const bg = rgbaZinc(cfg.opacity);

  // 1. 极简胶囊态
  if (collapsed) {
    const cApps = snap?.companyApps.length ?? 0;
    const cDoms = snap?.companyDomains.length ?? 0;
    const hApps = snap?.hotspotApps.length ?? 0;
    const hDoms = snap?.hotspotDomains.length ?? 0;
    return (
      <View
        testID="hud-pill"
        desktop={{ windowDrag: true }}
        windows={{ backdrop: { material: "blur" } }}
        onPress={() => collapsedSig.set(false)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: hasLeak
            ? "rgba(239, 68, 68, 0.7)"
            : "rgba(255, 255, 255, 0.13)",
          backgroundColor: bg,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 99,
              backgroundColor: "#a1a1aa",
            }}
          />
          <Text style={{ fontSize: 12, color: "#a1a1aa" }}>
            {snap?.companyNic.name ?? "公司网"}
          </Text>
          <Text style={{ fontSize: 12, color: "#fafafa", fontWeight: "600" }}>
            {`${cApps}·${cDoms}`}
          </Text>
        </View>
        <View style={{ width: 1, height: 12, backgroundColor: "rgba(255,255,255,0.12)" }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 99,
              backgroundColor: snap?.hotspotNic.online ? "#22c55e" : "#71717a",
            }}
          />
          <Text style={{ fontSize: 12, color: "#a1a1aa" }}>
            {snap?.hotspotNic.name ?? "热点"}
          </Text>
          <Text style={{ fontSize: 12, color: "#fafafa", fontWeight: "600" }}>
            {`${hApps}·${hDoms}`}
          </Text>
        </View>
        <View
          style={{
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 4,
            backgroundColor: hasLeak
              ? "rgba(239, 68, 68, 0.25)"
              : hasWarn
                ? "rgba(245, 158, 11, 0.22)"
                : "rgba(34, 197, 94, 0.16)",
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: "600",
              color: hasLeak ? "#fca5a5" : hasWarn ? "#fcd34d" : "#86efac",
            }}
          >
            {hasLeak ? "告警" : hasWarn ? "提醒" : "正常"}
          </Text>
        </View>
      </View>
    );
  }

  // 2. 标准展开态（shadcn/ui Zinc 透明浮窗）
  const isVert = cfg.layout === "vertical";
  const statusDotColor = hasLeak
    ? "#ef4444"
    : hasWarn
      ? "#f59e0b"
      : "#22c55e";
  const proxyBadgeText =
    snap?.mode === "mock"
      ? "MOCK"
      : snap?.clashConnected
        ? "Clash"
        : snap?.systemProxyEnabled
          ? "代理 ON"
          : "直连";

  return (
    <View
      testID="hud-root"
      windows={{ backdrop: { material: "blur" } }}
      style={{
        borderRadius: 10,
        borderWidth: 1,
        borderColor: hasLeak
          ? "rgba(239, 68, 68, 0.65)"
          : "rgba(255, 255, 255, 0.12)",
        backgroundColor: bg,
        overflow: "hidden",
      }}
    >
      {/* 顶部拖拽栏 */}
      <View
        desktop={{ windowDrag: true }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderBottomWidth: 1,
          borderBottomColor: "rgba(255, 255, 255, 0.08)",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 99,
              backgroundColor: statusDotColor,
            }}
          />
          <Text style={{ fontSize: 12, fontWeight: "600", color: "#fafafa" }}>
            NetSplit
          </Text>
          <View
            style={{
              paddingHorizontal: 6,
              paddingVertical: 1,
              borderRadius: 4,
              borderWidth: 1,
              borderColor: "rgba(255, 255, 255, 0.10)",
              backgroundColor: "rgba(24, 24, 27, 0.78)",
            }}
          >
            <Text
              style={{
                fontSize: 10,
                color: hasWarn ? "#fbbf24" : "#a1a1aa",
              }}
            >
              {proxyBadgeText}
            </Text>
          </View>
        </View>

        <View
          desktop={{ windowDrag: false }}
          style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
        >
          {/* 分栏切换 */}
          <View
            testID="btn-layout"
            tooltip={isVert ? "切换为左右分栏" : "切换为上下分栏"}
            onPress={() =>
              updateConfig({ layout: isVert ? "horizontal" : "vertical" })
            }
            hoverStyle={{ backgroundColor: "rgba(255,255,255,0.10)" }}
            style={{
              width: 24,
              height: 22,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.09)",
              backgroundColor: "rgba(24,24,27,0.7)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Image
              src={isVert ? ICONS.columns : ICONS.rows}
              style={{ width: 12, height: 12 }}
            />
          </View>

          {/* 鼠标穿透 */}
          <View
            testID="btn-clickthrough"
            tooltip="开启鼠标穿透 (按 Ctrl+Alt+P 随时恢复)"
            onPress={() => clickThroughSig.update((v) => !v)}
            hoverStyle={{ backgroundColor: "rgba(255,255,255,0.10)" }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 3,
              paddingHorizontal: 6,
              height: 22,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: ct
                ? "rgba(250,250,250,0.4)"
                : "rgba(255,255,255,0.09)",
              backgroundColor: ct
                ? "rgba(250,250,250,0.16)"
                : "rgba(24,24,27,0.7)",
            }}
          >
            <Image src={ICONS.pointer} style={{ width: 11, height: 11 }} />
            <Text style={{ fontSize: 11, color: ct ? "#fafafa" : "#a1a1aa" }}>
              穿透
            </Text>
          </View>

          {/* 收起成胶囊 */}
          <View
            testID="btn-collapse"
            tooltip="收起为极简胶囊"
            onPress={() => collapsedSig.set(true)}
            hoverStyle={{ backgroundColor: "rgba(255,255,255,0.10)" }}
            style={{
              width: 24,
              height: 22,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.09)",
              backgroundColor: "rgba(24,24,27,0.7)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Image src={ICONS.minimize} style={{ width: 12, height: 12 }} />
          </View>

          {/* 设置 */}
          <View
            testID="btn-settings"
            tooltip="设置与仿真模式"
            onPress={() => settingsOpenSig.update((v) => !v)}
            hoverStyle={{ backgroundColor: "rgba(255,255,255,0.10)" }}
            style={{
              width: 24,
              height: 22,
              borderRadius: 5,
              borderWidth: 1,
              borderColor: settingsOpen
                ? "rgba(250,250,250,0.35)"
                : "rgba(255,255,255,0.09)",
              backgroundColor: settingsOpen
                ? "rgba(250,250,250,0.16)"
                : "rgba(24,24,27,0.7)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Image src={ICONS.settings} style={{ width: 12, height: 12 }} />
          </View>
        </View>
      </View>

      {/* 告警 / 提醒条 */}
      {alerts.map((al) => (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderBottomWidth: 1,
            borderBottomColor:
              al.kind === "leak"
                ? "rgba(239, 68, 68, 0.32)"
                : "rgba(255, 255, 255, 0.08)",
            backgroundColor:
              al.kind === "leak"
                ? "rgba(127, 29, 29, 0.42)"
                : "rgba(39, 39, 42, 0.65)",
          }}
        >
          {al.kind === "leak" ? (
            <Image src={ICONS.alert} style={{ width: 13, height: 13 }} />
          ) : (
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 99,
                backgroundColor: "#f59e0b",
              }}
            />
          )}
          <Text
            style={{
              fontSize: 11,
              color: al.kind === "leak" ? "#fecaca" : "#e4e4e7",
              flex: 1,
            }}
          >
            {al.message}
          </Text>
        </View>
      ))}

      {/* 双网卡主体区域 */}
      <View
        style={{
          flexDirection: isVert ? "column" : "row",
        }}
      >
        <NicPanel
          kind="company"
          title={snap?.companyNic.label ?? "公司网"}
          online={snap?.companyNic.online ?? false}
          speedText={formatSpeedPair(
            snap?.companyNic.upBps ?? 0,
            snap?.companyNic.downBps ?? 0,
          )}
          apps={snap?.companyApps ?? []}
          domains={snap?.companyDomains ?? []}
          showNames={cfg.showAppNames}
          offlineHint="未检测到公司网卡"
        />

        {/* 中间 1px 分割线 */}
        <View
          style={
            isVert
              ? { height: 1, backgroundColor: "rgba(255, 255, 255, 0.08)" }
              : { width: 1, backgroundColor: "rgba(255, 255, 255, 0.08)" }
          }
        />

        <NicPanel
          kind="hotspot"
          title={snap?.hotspotNic.label ?? "手机热点"}
          online={snap?.hotspotNic.online ?? false}
          speedText={formatSpeedPair(
            snap?.hotspotNic.upBps ?? 0,
            snap?.hotspotNic.downBps ?? 0,
          )}
          apps={snap?.hotspotApps ?? []}
          domains={snap?.hotspotDomains ?? []}
          showNames={cfg.showAppNames}
          offlineHint="未检测到 iPhone USB 网卡"
        />
      </View>

      {/* 悬停详情状态栏 */}
      {hoverDetail ? (
        <View
          style={{
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderTopWidth: 1,
            borderTopColor: "rgba(255, 255, 255, 0.08)",
            backgroundColor: "rgba(24, 24, 27, 0.85)",
          }}
        >
          <Text style={{ numberOfLines: 1, fontSize: 11, color: "#d4d4d8" }}>
            {hoverDetail}
          </Text>
        </View>
      ) : null}

      {/* 内嵌轻量设置面板 */}
      {settingsOpen ? (
        <View
          testID="settings-panel"
          style={{
            padding: 10,
            gap: 8,
            borderTopWidth: 1,
            borderTopColor: "rgba(255, 255, 255, 0.10)",
            backgroundColor: "rgba(9, 9, 11, 0.92)",
          }}
        >
          {/* 数据源 / 仿真模式 */}
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 11, color: "#71717a" }}>数据源 / 调试仿真</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
              <PillChip
                label="实时"
                active={cfg.mockScenario === "off"}
                onPress={() => updateConfig({ mockScenario: "off" })}
              />
              <PillChip
                label="仿真·正常"
                active={cfg.mockScenario === "normal"}
                onPress={() => updateConfig({ mockScenario: "normal" })}
              />
              <PillChip
                label="仿真·串网"
                active={cfg.mockScenario === "leak"}
                onPress={() => updateConfig({ mockScenario: "leak" })}
              />
              <PillChip
                label="仿真·断线"
                active={cfg.mockScenario === "offline"}
                onPress={() => updateConfig({ mockScenario: "offline" })}
              />
            </View>
          </View>

          {/* 透明度与显示开关 */}
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 11, color: "#71717a" }}>透明度与显示</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
              {[0.55, 0.72, 0.84, 0.94].map((val) => (
                <PillChip
                  label={`${Math.round(val * 100)}%`}
                  active={Math.abs(cfg.opacity - val) < 0.04}
                  onPress={() => updateConfig({ opacity: val })}
                />
              ))}
              <PillChip
                label={cfg.showAppNames ? "图标+名称" : "仅图标"}
                active={cfg.showAppNames}
                onPress={() => updateConfig({ showAppNames: !cfg.showAppNames })}
              />
              <PillChip
                label={cfg.hideSystemProcesses ? "已隐藏系统进程" : "显示全部进程"}
                active={cfg.hideSystemProcesses}
                onPress={() =>
                  updateConfig({
                    hideSystemProcesses: !cfg.hideSystemProcesses,
                  })
                }
              />
            </View>
          </View>

          {/* 物理网卡快速选择（仅实时模式且检测到网卡时） */}
          {cfg.mockScenario === "off" && (snap?.adapters.length ?? 0) > 0 ? (
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 11, color: "#71717a" }}>
                已检测网卡（点选绑定为热点网卡）
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                <PillChip
                  label="自动识别"
                  active={cfg.hotspotNicName === ""}
                  onPress={() => updateConfig({ hotspotNicName: "" })}
                />
                {(snap?.adapters ?? []).slice(0, 6).map((ad) => (
                  <PillChip
                    label={`${ad.name}${ad.up ? "" : " (离线)"}`}
                    active={cfg.hotspotNicName === ad.name}
                    onPress={() => updateConfig({ hotspotNicName: ad.name })}
                  />
                ))}
              </View>
            </View>
          ) : null}

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 4,
              borderTopWidth: 1,
              borderTopColor: "rgba(255,255,255,0.07)",
            }}
          >
            <Text style={{ fontSize: 10, color: "#71717a" }}>
              快捷键 Ctrl+Alt+P 切换鼠标穿透
            </Text>
            <PillChip
              label="退出"
              danger
              onPress={() => Application.quit()}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="NetSplit HUD"
    kind="overlay"
    frame="none"
    level="floating"
    transparent={true}
    backdrop="hud"
    shadow={true}
    taskbar={false}
    resizable={false}
    sizeToContent="height"
    restoreBounds={true}
    defaultSize={{ width: 444, height: 220 }}
    defaultPosition={{ x: 40, y: 40 }}
    pointerEvents={clickThroughSig() ? "none" : "auto"}
    ref={(node) => winRefSig.set(node)}
  >
    {HudApp}
  </Window>
));
