# NetSplit HUD (`x-network`)

基于 [Native Shell (`nsh`)](https://nsh.dev/zh-CN/)（Rust + TSX 原生 Win32/Direct2D 渲染）开发的 **Windows 双网卡实时流量与分流监控透明浮窗工具**，采用 Zinc 深色极简风格。

专为多网卡办公与开发场景（如主网卡 + USB 共享网卡 / 第二物理网卡）设计，实时展示每张网卡的上下行速率、活跃进程与浏览器域名分布，让多网卡连接状态一目了然。

## 核心功能

- **双网卡实时分区浮窗**：支持左右分栏 / 上下分栏切换，支持拖拽窗口四边与四角自由调节宽高，统一 `10px` 干净圆角。
- **桌面级无干扰体验**：
  - 默认置于 **桌面最底层（`desktopIcon`）**，不遮挡日常办公窗口，支持在设置或托盘中切换 `置底 / 普通 / 置顶`；
  - 鼠标未移入浮窗时自动隐藏顶栏功能按钮，保持界面纯粹；
  - 支持 `10% ~ 96%` 滑动条实时调节窗口透明度，高透明状态下仍保持清晰白色实时速率显示；
  - 支持一键鼠标穿透（全局快捷键 `Ctrl+Alt+P` 随时恢复）与极简胶囊折叠态。
- **应用原生图标 + 浏览器主域名聚合**：
  - 自动从 `.exe` 提取高清原生图标（后台子进程自动回溯宿主程序图标），支持 **`Mini / 小 / 中 / 大`** 四档图标尺寸；
  - 鼠标悬停图标即刻弹出应用名与连接详情；
  - 浏览器（Chrome / Edge / Firefox 等）自动提取主域名（eTLD+1）并聚合连接数。
- **零内核驱动采集引擎**：
  - 基于纯用户态 Win32 IP Helper API（`GetAdaptersAddresses` + `GetIfEntry2` + `GetExtendedTcpTable`）实时采集各网卡字节速率与活跃连接，不安装任何虚拟网卡驱动；
  - 自动探测本机路由控制接口（含 HTTP 与 Windows Named Pipe）与系统网络配置状态，辅助还原完整进程与域名归属。
- **独立设置弹窗 & 系统托盘菜单**：
  - 点击齿轮打开独立居中设置窗口，可拖动调节透明度、切换图标尺寸 / 窗口层级 / 显示选项，并通过下拉框手动绑定目标网卡；
  - 右键 Windows 系统托盘图标即可快速切换所有常用设置。
- **异常路由提醒**：
  - 敏感进程出现在非预期网卡时红框高亮告警；
  - 副网卡断开但本地转发开关仍开启时温和提醒。

## 快速运行与打包

环境要求：
- Rust `1.97+`
- [Native Shell (`nsh`)](https://nsh.dev/zh-CN/) CLI：`irm https://nsh.dev/install.ps1 | iex`

```powershell
# 类型检查与 Rust 校验
nsh check

# 本地开发运行
nsh run

# 打包为独立 Windows 可执行程序
nsh package --target windows -o dist
```

> 仓库已内置 GitHub Actions 自动打包流水线（`.github/workflows/package-windows.yml`），推送到 `main` 分支或手动触发即可自动构建 Windows 产物并在 Actions 页面下载。

## 项目结构

```text
├── App.tsx                       # 主浮窗、胶囊态、独立设置弹窗与系统托盘
├── App.test.tsx                  # nsh 无头 UI 自动化测试
├── nsh.json                      # Native Shell 应用与权限配置
├── assets/
│   └── icon.png                  # 1024×1024 透明背景应用图标
├── src/
│   ├── types.ts                  # 前后端共享类型定义
│   ├── icons.ts                  # SVG 图标与回退图标
│   └── format.ts                 # 速率格式化工具
└── ext/netsplit-hud-native/      # Rust 原生采集与融合模块 (nshm)
    └── src/
        ├── lib.rs                # NetMonitor 主引擎、防闪烁状态机、配置持久化
        ├── win_net.rs            # Win32 网卡/TCP表/进程图标提取
        ├── clash.rs              # 本地路由控制接口连接与解析
        ├── domain.rs             # 主域名提取 (eTLD+1) 与浏览器/系统进程识别
        ├── mock.rs               # 本地仿真数据生成器
        └── model.rs              # 序列化数据结构
```
