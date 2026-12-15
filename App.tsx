import {
  cleanup,
  effect,
  Image,
  mount,
  Scroll,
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
import { Select, Slider } from "nsh/base";
import { NetMonitor } from "netsplit-hud-native";
import { formatSpeedPair } from "./src/format";
import { browserIcon, fallbackAppIcon, ICONS } from "./src/icons";
import appIcon from "./assets/icon.png";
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
const hudHoveredSig = signal<boolean>(false);
const hoverDetailSig = signal<string>("");
const snapshotSig = signal<TelemetrySnapshot | null>(null);
const winRefSig = signal<WindowRef | null>(null);
const settingsWinRefSig = signal<WindowRef | null>(null);

function closeSettings() {
  const sw = settingsWinRefSig() ?? Window.get("settings");
  settingsOpenSig.set(false);
  settingsWinRefSig.set(null);
  if (sw) {
    sw.hide();
    sw.close();
  }
}

function openSettings() {
  const existing = settingsWinRefSig() ?? Window.get("settings");
  if (existing) {
    settingsOpenSig.set(true);
    existing.show();
    existing.focus();
    return;
  }
  settingsOpenSig.set(true);
  try {
    const ref = Window.open(SettingsDialogContent, {
      id: "settings",
      title: "NetSplit 设置",
      parent: "main",
      kind: "dialog",
      frame: "none",
      level: "floating",
      movable: true,
      closable: true,
      focusable: true,
      activate: true,
      transparent: true,
      backdrop: "none",
      shadow: false,
      taskbar: false,
      resizable: false,
      closeOnPress: true,
      closeOnEscape: true,
      defaultSize: { width: 320, height: 390 },
      defaultPosition: "parentCenter",
    });
    settingsWinRefSig.set(ref);
    ref.on("close", () => {
      settingsOpenSig.set(false);
      settingsWinRefSig.set(null);
    });
  } catch {
    // Headless test environment has no OS secondary windows; handled by inline modal fallback
  }
}

function toggleSettings() {
  if (settingsOpenSig() || settingsWinRefSig() || Window.get("settings")) {
    closeSettings();
  } else {
    openSettings();
  }
}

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

let prevCollapsed = initialCollapsed;
let prevLayout = initialConfig.layout;

function rgbaZinc(alpha: number): string {
  const a = Math.max(0.1, Math.min(0.96, alpha));
  return `rgba(9, 9, 11, ${a.toFixed(2)})`;
}

function renderTooltip(title: string, subtitle?: string) {
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.16)",
        backgroundColor: "rgba(24, 24, 27, 0.96)",
        gap: 2,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: "600", color: "#fafafa" }}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={{ fontSize: 10, color: "#a1a1aa" }}>{subtitle}</Text>
      ) : null}
    </View>
  );
}

function ResizeHandles() {
  return (
    <>
      <View
        desktop={{ windowResize: "top" }}
        style={{ position: "absolute", top: 0, left: 8, right: 8, height: 4 }}
      />
      <View
        desktop={{ windowResize: "bottom" }}
        style={{ position: "absolute", bottom: 0, left: 8, right: 8, height: 5 }}
      />
      <View
        desktop={{ windowResize: "left" }}
        style={{ position: "absolute", top: 8, bottom: 8, left: 0, width: 4 }}
      />
      <View
        desktop={{ windowResize: "right" }}
        style={{ position: "absolute", top: 8, bottom: 8, right: 0, width: 4 }}
      />
      <View
        desktop={{ windowResize: "topLeft" }}
        style={{ position: "absolute", top: 0, left: 0, width: 6, height: 6 }}
      />
      <View
        desktop={{ windowResize: "topRight" }}
        style={{ position: "absolute", top: 0, right: 0, width: 6, height: 6 }}
      />
      <View
        desktop={{ windowResize: "bottomLeft" }}
        style={{ position: "absolute", bottom: 0, left: 0, width: 8, height: 8 }}
      />
      <View
        desktop={{ windowResize: "bottomRight" }}
        style={{ position: "absolute", bottom: 0, right: 0, width: 10, height: 10 }}
      />
    </>
  );
}

function AppTile(props: {
  app: AppEntry;
  showName: boolean;
  iconSize: "mini" | "sm" | "md" | "lg";
}) {
  const a = props.app;
  const iconSrc = a.iconDataUri || fallbackAppIcon(a.key);
  const label = a.displayName || a.name;
  const sub = `${a.name}${a.pid ? ` (PID ${a.pid})` : ""} · ${a.connections}条连接 · ${a.route}`;
  const tip = `${label} · ${sub}`;
  const dims =
    props.iconSize === "mini"
      ? { box: 20, namedW: 38, img: 11, dot: 3, dotOff: 2, radius: 4 }
      : props.iconSize === "sm"
        ? { box: 26, namedW: 44, img: 13, dot: 4, dotOff: 2, radius: 5 }
        : props.iconSize === "md"
          ? { box: 31, namedW: 48, img: 15, dot: 4, dotOff: 3, radius: 6 }
          : { box: 36, namedW: 54, img: 18, dot: 5, dotOff: 3, radius: 6 };
  return (
    <View
      testID={`app-${a.key}`}
      tooltip={renderTooltip(label, sub)}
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
        width: props.showName ? dims.namedW : dims.box,
        minHeight: dims.box,
        paddingVertical: props.showName ? 4 : 0,
        paddingHorizontal: 3,
        borderRadius: dims.radius,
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
      <Image
        src={iconSrc}
        style={{ width: dims.img, height: dims.img, borderRadius: 3 }}
      />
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
          top: dims.dotOff,
          right: dims.dotOff,
          width: dims.dot,
          height: dims.dot,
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
  const sub = `${d.browserName} · ${d.connections}条连接 · ${d.route}`;
  const tip = `${d.browserName} · ${d.domain} (${d.connections}条) · ${d.route}`;
  return (
    <View
      testID={`domain-${d.key}`}
      tooltip={renderTooltip(d.domain, sub)}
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
  iconSize: "mini" | "sm" | "md" | "lg";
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
        <Text
          style={{
            fontSize: 11,
            fontWeight: "500",
            color: props.online ? "#fafafa" : "#a1a1aa",
          }}
        >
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
              gap: props.iconSize === "mini" ? 4 : 6,
              minHeight: props.iconSize === "mini" ? 22 : 36,
              alignItems: "center",
            }}
          >
            {props.apps.length > 0 ? (
              props.apps.slice(0, 12).map((app) => (
                <AppTile
                  app={app}
                  showName={props.showNames}
                  iconSize={props.iconSize}
                />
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

function SettingsDialogContent() {
  // Capture initial values once on dialog mount so Slider & Select are NEVER unmounted by 1s ticks or drag events
  const initialOpacityPct = Math.round(configSig().opacity * 100);
  const initialHotspot = configSig().hotspotNicName || "__auto__";
  const initialAdapters = snapshotSig()?.adapters ?? [];
  const selectItems = [
    { value: "__auto__", title: "自动识别（推荐）" },
    ...initialAdapters.map((ad) => ({
      value: ad.name,
      title: `${ad.name}${ad.up ? "" : " (离线)"}`,
    })),
  ];

  return (
    <View
      testID="settings-panel"
      style={{
        flex: 1,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.14)",
        backgroundColor: "rgba(9, 9, 11, 0.94)",
        overflow: "hidden",
      }}
    >
      {/* 独立设置弹窗顶部栏 */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: "rgba(255, 255, 255, 0.08)",
          gap: 8,
        }}
      >
        <View desktop={{ windowDrag: true }} style={{ flex: 1, minHeight: 22, justifyContent: "center" }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: "#fafafa" }}>
            NetSplit 设置
          </Text>
        </View>
        <View
          testID="btn-settings-close"
          desktop={{ windowDrag: false }}
          onPress={closeSettings}
          hoverStyle={{ backgroundColor: "rgba(255,255,255,0.16)" }}
          style={{
            width: 26,
            height: 24,
            borderRadius: 5,
            borderWidth: 1,
            borderColor: "rgba(255,255,255,0.12)",
            backgroundColor: "rgba(39,39,42,0.85)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 14, color: "#fafafa" }}>×</Text>
        </View>
      </View>

      <Scroll style={{ flex: 1 }}>
        <View style={{ padding: 12, gap: 12 }}>
          {/* 透明度进度条（常驻挂载，拖动过程中绝不重建） */}
          <View style={{ gap: 4 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text style={{ fontSize: 11, color: "#a1a1aa" }}>窗口透明度</Text>
              {() => (
                <Text style={{ fontSize: 11, fontWeight: "600", color: "#fafafa" }}>
                  {`${Math.round(configSig().opacity * 100)}%`}
                </Text>
              )}
            </View>
            <Slider
              defaultValue={initialOpacityPct}
              min={10}
              max={96}
              step={1}
              trackStyle={{ height: 24, justifyContent: "center" }}
              indicatorStyle={{
                height: 5,
                borderRadius: 99,
                backgroundColor: "rgba(255, 255, 255, 0.16)",
              }}
              rangeStyle={{
                borderRadius: 99,
                backgroundColor: "#fafafa",
              }}
              thumbStyle={{
                width: 14,
                height: 14,
                borderRadius: 99,
                backgroundColor: "#fafafa",
                borderWidth: 2,
                borderColor: "#18181b",
              }}
              onChange={(e) => {
                if (typeof e.value === "number") {
                  const next: HudConfig = {
                    ...configSig(),
                    opacity: Math.round(e.value) / 100,
                  };
                  configSig.set(next);
                }
              }}
              onChangeEnd={(e) => {
                if (typeof e.value === "number") {
                  updateConfig({ opacity: Math.round(e.value) / 100 });
                }
              }}
            />
          </View>

          {/* 图标尺寸与显示选项（仅订阅 configSig，不受 1 秒网速刷新影响） */}
          {() => {
            const cfg = configSig();
            return (
              <View style={{ gap: 10 }}>
                <View style={{ gap: 5 }}>
                  <Text style={{ fontSize: 11, color: "#a1a1aa" }}>图标尺寸</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                    <PillChip
                      label="Mini"
                      active={cfg.iconSize === "mini"}
                      onPress={() => updateConfig({ iconSize: "mini" })}
                    />
                    <PillChip
                      label="小"
                      active={cfg.iconSize === "sm"}
                      onPress={() => updateConfig({ iconSize: "sm" })}
                    />
                    <PillChip
                      label="中"
                      active={cfg.iconSize === "md"}
                      onPress={() => updateConfig({ iconSize: "md" })}
                    />
                    <PillChip
                      label="大"
                      active={cfg.iconSize === "lg"}
                      onPress={() => updateConfig({ iconSize: "lg" })}
                    />
                  </View>
                </View>

                <View style={{ gap: 5 }}>
                  <Text style={{ fontSize: 11, color: "#a1a1aa" }}>窗口层级</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                    <PillChip
                      label="置底（桌面层）"
                      active={cfg.windowLevel === "desktopIcon"}
                      onPress={() => updateConfig({ windowLevel: "desktopIcon" })}
                    />
                    <PillChip
                      label="普通"
                      active={cfg.windowLevel === "normal"}
                      onPress={() => updateConfig({ windowLevel: "normal" })}
                    />
                    <PillChip
                      label="置顶"
                      active={cfg.windowLevel === "floating"}
                      onPress={() => updateConfig({ windowLevel: "floating" })}
                    />
                  </View>
                </View>

                <View style={{ gap: 5 }}>
                  <Text style={{ fontSize: 11, color: "#a1a1aa" }}>显示选项</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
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
              </View>
            );
          }}

          {/* 热点网卡下拉选择（常驻 Select 组件，不受 1 秒刷新打断） */}
          <View style={{ gap: 5 }}>
            <Text style={{ fontSize: 11, color: "#a1a1aa" }}>绑定热点网卡</Text>
            <Select
              items={selectItems}
              defaultValue={initialHotspot}
              onChange={(e) => {
                const v = !e.value || e.value === "__auto__" ? "" : e.value;
                updateConfig({ hotspotNicName: v });
              }}
              trigger={
                <View
                  hoverStyle={{ backgroundColor: "rgba(39, 39, 42, 0.95)" }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: "rgba(255, 255, 255, 0.14)",
                    backgroundColor: "rgba(24, 24, 27, 0.9)",
                  }}
                >
                  {() => {
                    const cur = configSig().hotspotNicName;
                    return (
                      <Text style={{ fontSize: 12, color: "#fafafa", numberOfLines: 1, flex: 1 }}>
                        {cur ? cur : "自动识别（推荐）"}
                      </Text>
                    );
                  }}
                  <Text style={{ fontSize: 11, color: "#a1a1aa" }}>▾</Text>
                </View>
              }
              popupStyle={{
                borderRadius: 8,
                borderWidth: 1,
                borderColor: "rgba(255, 255, 255, 0.16)",
                backgroundColor: "rgba(24, 24, 27, 0.98)",
                padding: 4,
              }}
              itemStyle={{
                paddingHorizontal: 8,
                paddingVertical: 6,
                borderRadius: 5,
                fontSize: 12,
                color: "#e4e4e7",
              }}
            />
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: "rgba(255,255,255,0.07)",
            }}
          >
            <Text style={{ fontSize: 10, color: "#71717a" }}>
              Ctrl+Alt+P 切换穿透
            </Text>
            <View style={{ flexDirection: "row", gap: 6 }}>
              <PillChip
                label="关闭"
                onPress={closeSettings}
              />
              <PillChip
                label="退出程序"
                danger
                onPress={() => Application.quit()}
              />
            </View>
          </View>
        </View>
      </Scroll>
    </View>
  );
}

function HudApp() {
  // Global shortcut Ctrl+Alt+P to toggle click-through anytime
  effect(() => {
    void GlobalShortcut.register("ctrl+alt+p", () => {
      clickThroughSig.update((v) => !v);
    });
    cleanup(() => GlobalShortcut.unregister("ctrl+alt+p"));
  });

  // Sync Windows System Tray icon & menu reactively (decoupled from 1s snapshotSig ticks
  // so right-click tray menus are never dismissed while browsing)
  effect(() => {
    const cfg = configSig();
    const collapsed = collapsedSig();
    const ct = clickThroughSig();
    const settingsOpen = settingsOpenSig();

    Tray.set({
      icon: appIcon,
      tooltip: "NetSplit HUD — 双网卡实时分流监控",
      onClick: () => {
        collapsedSig.update((v) => !v);
        winRefSig()?.show();
      },
      menu: [
        {
          label: settingsOpen ? "关闭设置窗口" : "打开设置窗口",
          onSelect: () => {
            collapsedSig.set(false);
            toggleSettings();
          },
        },
        {
          label: collapsed ? "展开双网卡浮窗" : "收起为极简胶囊",
          onSelect: () => {
            collapsedSig.update((v) => !v);
            winRefSig()?.show();
          },
        },
        {
          label: "鼠标穿透 (Ctrl+Alt+P)",
          checked: ct,
          onSelect: () => clickThroughSig.update((v) => !v),
        },
        { type: "separator" },
        {
          label: "窗口层级",
          submenu: [
            {
              label: "置底（桌面层）",
              checked: cfg.windowLevel === "desktopIcon",
              onSelect: () => updateConfig({ windowLevel: "desktopIcon" }),
            },
            {
              label: "普通",
              checked: cfg.windowLevel === "normal",
              onSelect: () => updateConfig({ windowLevel: "normal" }),
            },
            {
              label: "置顶",
              checked: cfg.windowLevel === "floating",
              onSelect: () => updateConfig({ windowLevel: "floating" }),
            },
          ],
        },
        {
          label: "分栏布局",
          submenu: [
            {
              label: "左右分栏",
              checked: cfg.layout === "horizontal",
              onSelect: () => updateConfig({ layout: "horizontal" }),
            },
            {
              label: "上下分栏",
              checked: cfg.layout === "vertical",
              onSelect: () => updateConfig({ layout: "vertical" }),
            },
          ],
        },
        {
          label: "图标尺寸",
          submenu: [
            {
              label: "Mini",
              checked: cfg.iconSize === "mini",
              onSelect: () => updateConfig({ iconSize: "mini" }),
            },
            {
              label: "小",
              checked: cfg.iconSize === "sm",
              onSelect: () => updateConfig({ iconSize: "sm" }),
            },
            {
              label: "中",
              checked: cfg.iconSize === "md",
              onSelect: () => updateConfig({ iconSize: "md" }),
            },
            {
              label: "大",
              checked: cfg.iconSize === "lg",
              onSelect: () => updateConfig({ iconSize: "lg" }),
            },
          ],
        },
        {
          label: "显示选项",
          submenu: [
            {
              label: "显示应用名称",
              checked: cfg.showAppNames,
              onSelect: () => updateConfig({ showAppNames: !cfg.showAppNames }),
            },
            {
              label: "隐藏系统进程",
              checked: cfg.hideSystemProcesses,
              onSelect: () =>
                updateConfig({ hideSystemProcesses: !cfg.hideSystemProcesses }),
            },
          ],
        },
        { type: "separator" },
        {
          label: "退出 NetSplit HUD",
          onSelect: () => Application.quit(),
        },
      ],
    });
  });

  // Sync window z-order level reactively (desktopIcon / normal / floating)
  effect(() => {
    const win = winRefSig();
    const level = configSig().windowLevel;
    if (!win) return;
    win.set({ level });
  });

  // Adjust window width only when collapsed state or layout mode actually changes
  effect(() => {
    const win = winRefSig();
    const collapsed = collapsedSig();
    const layout = configSig().layout;
    if (!win) return;
    if (collapsed !== prevCollapsed) {
      prevCollapsed = collapsed;
      if (collapsed) {
        win.setBounds({ size: { width: 290, height: 42 } });
      } else {
        win.setBounds({ size: { width: layout === "vertical" ? 300 : 460, height: 320 } });
      }
      return;
    }
    if (layout !== prevLayout) {
      prevLayout = layout;
      if (!collapsed) {
        win.setBounds({ size: { width: layout === "vertical" ? 300 : 460 } });
      }
    }
  });

  // Outer slot ONLY switches on collapsedSig() / opacity so <Scroll> and toolbar buttons stay
  // permanently mounted across 1-second telemetry ticks (zero scroll reset, zero dropped clicks).
  return () => {
    const collapsed = collapsedSig();
    const bg = rgbaZinc(configSig().opacity);

    // 1. 极简胶囊态
    if (collapsed) {
      return () => {
        const snap = snapshotSig();
        const alerts = snap?.alerts ?? [];
        const hasLeak = alerts.some((a) => a.kind === "leak");
        const hasWarn = alerts.some((a) => a.kind === "proxy_left_on");
        const cApps = snap?.companyApps.length ?? 0;
        const cDoms = snap?.companyDomains.length ?? 0;
        const hApps = snap?.hotspotApps.length ?? 0;
        const hDoms = snap?.hotspotDomains.length ?? 0;
        return (
          <View
            testID="hud-pill"
            desktop={{ windowDrag: true }}
            onPress={() => collapsedSig.set(false)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 10,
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
      };
    }

    // 2. 标准展开态（外框、顶栏按钮、Scroll 容器保持稳定不重建；仅内部数据块细粒度响应）
    return (
      <View
        testID="hud-root"
        onMouseEnter={() => hudHoveredSig.set(true)}
        onMouseLeave={() => hudHoveredSig.set(false)}
        style={{
          flex: 1,
          position: "relative",
          borderRadius: 10,
          borderWidth: 1,
          borderColor: "rgba(255, 255, 255, 0.12)",
          backgroundColor: bg,
          overflow: "hidden",
        }}
      >
        {/* 顶部栏：仅左侧标题空白区触发拖拽，右侧按钮固定挂载 */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderBottomWidth: 1,
            borderBottomColor: "rgba(255, 255, 255, 0.08)",
            gap: 6,
          }}
        >
          <View
            desktop={{ windowDrag: true }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 7,
              flex: 1,
              minHeight: 22,
            }}
          >
            {() => {
              const snap = snapshotSig();
              const alerts = snap?.alerts ?? [];
              const hasLeak = alerts.some((a) => a.kind === "leak");
              const hasWarn = alerts.some((a) => a.kind === "proxy_left_on");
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
                <>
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
                </>
              );
            }}
          </View>

          {() => {
            const visible = hudHoveredSig() || settingsOpenSig();
            return (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  opacity: visible ? 1 : 0,
                }}
              >
                {/* 分栏切换 */}
                <View
                  testID="btn-layout"
                  tooltip={renderTooltip("切换左右 / 上下分栏")}
                  onPress={() => {
                    const cur = configSig().layout;
                    updateConfig({ layout: cur === "vertical" ? "horizontal" : "vertical" });
                  }}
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
                  {() => (
                    <Image
                      src={configSig().layout === "vertical" ? ICONS.columns : ICONS.rows}
                      style={{ width: 12, height: 12 }}
                    />
                  )}
                </View>

                {/* 鼠标穿透 */}
                <View
                  testID="btn-clickthrough"
                  tooltip={renderTooltip("开启鼠标穿透", "按 Ctrl+Alt+P 随时恢复")}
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
                    borderColor: "rgba(255,255,255,0.09)",
                    backgroundColor: "rgba(24,24,27,0.7)",
                  }}
                >
                  <Image src={ICONS.pointer} style={{ width: 11, height: 11 }} />
                  {() => (
                    <Text style={{ fontSize: 11, color: clickThroughSig() ? "#fafafa" : "#a1a1aa" }}>
                      穿透
                    </Text>
                  )}
                </View>

                {/* 收起成胶囊 */}
                <View
                  testID="btn-collapse"
                  tooltip={renderTooltip("收起为极简胶囊")}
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

                {/* 独立设置弹窗按钮 */}
                <View
                  testID="btn-settings"
                  tooltip={renderTooltip("打开设置弹窗")}
                  onPress={toggleSettings}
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
                  <Image src={ICONS.settings} style={{ width: 12, height: 12 }} />
                </View>
              </View>
            );
          }}
        </View>

        {/* 告警 / 提醒条（细粒度响应） */}
        {() => {
          const alerts = snapshotSig()?.alerts ?? [];
          if (alerts.length === 0) return null;
          return (
            <View>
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
            </View>
          );
        }}

        {/* 稳定的可滚动容器：1秒刷新不会重建 Scroll，彻底消除滚动被重置 */}
        <Scroll style={{ flex: 1 }}>
          {() => {
            const cfg = configSig();
            const snap = snapshotSig();
            const isVert = cfg.layout === "vertical";
            return (
              <View style={{ flexDirection: isVert ? "column" : "row" }}>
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
                  iconSize={cfg.iconSize}
                  offlineHint="未检测到公司网卡"
                />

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
                  iconSize={cfg.iconSize}
                  offlineHint="未检测到 iPhone USB 网卡"
                />
              </View>
            );
          }}
        </Scroll>

        {/* 固定在底部的悬停详情栏（细粒度响应 hoverDetailSig） */}
        {() => {
          const hoverDetail = hoverDetailSig();
          if (!hoverDetail) return null;
          return (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderTopWidth: 1,
                borderTopColor: "rgba(255, 255, 255, 0.08)",
                backgroundColor: "rgba(24, 24, 27, 0.92)",
              }}
            >
              <Text style={{ numberOfLines: 1, fontSize: 11, color: "#fafafa" }}>
                {hoverDetail}
              </Text>
            </View>
          );
        }}

        {/* 仅在无头测试环境（无法创建二级 OS 窗口时）作为内嵌浮层回退 */}
        {() =>
          settingsOpenSig() && !settingsWinRefSig() ? (
            <View
              style={{
                position: "absolute",
                top: 24,
                left: 16,
                right: 16,
                bottom: 16,
              }}
            >
              <SettingsDialogContent />
            </View>
          ) : null
        }

        <ResizeHandles />
      </View>
    );
  };
}

mount(() => {
  effect(() => {
    const timer = setInterval(() => {
      pollNow(configSig());
    }, 1000);
    cleanup(() => clearInterval(timer));
  });

  return (
    <Window
      id="main"
      title="NetSplit HUD"
      kind="overlay"
      frame="none"
      level={initialConfig.windowLevel}
      movable={true}
      transparent={true}
      backdrop="none"
      shadow={false}
      taskbar={false}
      resizable={true}
      minSize={{ width: 280, height: 150 }}
      restoreBounds={true}
      defaultSize={{ width: 460, height: 320 }}
      defaultPosition={{ x: 40, y: 40 }}
      pointerEvents={clickThroughSig() ? "none" : "auto"}
      ref={(node) => winRefSig.set(node)}
    >
      {HudApp}
    </Window>
  );
});
