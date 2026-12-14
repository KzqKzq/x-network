# NetSplit HUD (`x-network`)

基于 [Native Shell (`nsh`)](https://nsh.dev/zh-CN/)（Rust + TSX 原生 Win32/Direct2D 渲染）开发的 **Windows 双网卡实时分流透明浮窗工具**，采用 **shadcn/ui** Zinc 极简毛玻璃风格。

专为「公司内网（WLAN） + 手机 USB 热点（iPhone 以太网） + Clash Verge（非 TUN 模式） + ProxyBridge」双网卡环境设计，让你对每个应用和浏览器主域名此刻走哪张网卡做到一目了然、心中有数。

## 核心功能

- **双网卡实时分区浮窗**：支持左右分栏 / 上下分栏切换，透明磨砂背景（Windows 11 Blur）+ 可调透明度。
- **应用原生图标 + 浏览器主域名聚合**：
  - 普通应用直接从 `.exe` 提取高清图标并展示活跃连接数与实时路由；
  - 浏览器（Chrome / Edge / Firefox 等）自动提取主域名（eTLD+1）并聚合子域名连接。
- **三路数据融合引擎（零驱动 / 无需 TUN）**：
  - Win32 IP Helper API（`GetAdaptersAddresses` + `GetIfEntry2` + `GetExtendedTcpTable`）实时采集网卡速率与直连进程；
  - 自动探测 Clash Verge / Mihomo 本地控制接口（`/connections`），还原经过 `127.0.0.1:7897` 代理的真实进程与域名；
  - 读取 Windows 注册表系统代理状态（`ProxyEnable` / `ProxyServer`）。
- **防闪烁余温驻留**：短连接断开后保留 3 秒亮态 + 8 秒半透明淡出，避免图标高频闪烁。
- **安全哨兵告警**：
  - **敏感应用串网越界告警**：当 `codex.exe`、`Antigravity` / `language_server.exe` 等敏感进程意外出现在公司网卡区域时红框高亮提醒；
  - **热点断开忘关系统代理提醒**：拔掉手机热点但系统代理仍开启时温和提示。
- **桌面防干扰交互**：
  - 极简胶囊折叠态 + Windows 系统托盘菜单；
  - 一键鼠标穿透（全局快捷键 `Ctrl+Alt+P` 随时恢复）；
  - 内置 **Mock 仿真模式**（`正常` / `串网告警` / `热点断开`），无双网卡环境也能本地开发调试。

## 快速运行与打包

环境要求：
- Rust `1.97+`
- [Native Shell (`nsh`)](https://nsh.dev/zh-CN/) CLI：`irm https://nsh.dev/install.ps1 | iex`

```powershell
# 类型检查与 Rust 校验
nsh check

# 本地开发运行（热重载）
nsh run

# 打包为独立 Windows 可执行程序（可直接拷贝到目标电脑运行）
nsh package --target windows -o dist
```

> 国内环境如 `crates.io` 下载较慢，可临时设置环境变量：
> ```powershell
> $env:CARGO_SOURCE_CRATES_IO_REPLACE_WITH = 'rsproxy-sparse'
> $env:CARGO_SOURCE_RSPROXY_SPARSE_REGISTRY = 'sparse+https://rsproxy.cn/index/'
> ```

## 项目结构

```text
├── App.tsx                       # shadcn/ui 风格浮窗、胶囊态、设置面板与系统托盘
├── App.test.tsx                  # nsh 无头 UI 自动化测试
├── nsh.json                      # Native Shell 应用配置
├── src/
│   ├── types.ts                  # 前后端共享类型定义
│   ├── icons.ts                  # Lucide 风格 SVG 图标与回退图标
│   └── format.ts                 # 速率格式化工具
└── ext/netsplit-hud-native/      # Rust 原生采集与融合模块 (nshm)
    └── src/
        ├── lib.rs                # NetMonitor 主引擎、防闪烁状态机、配置持久化
        ├── win_net.rs            # Win32 网卡/TCP表/进程图标提取/系统代理读取
        ├── clash.rs              # Clash Verge (Mihomo) /connections 自动探测与拉取
        ├── domain.rs             # 主域名提取 (eTLD+1) 与浏览器/系统进程识别
        ├── mock.rs               # 本地双网卡仿真数据生成器
        └── model.rs              # 序列化数据结构
```
