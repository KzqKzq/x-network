function svgUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function lucide(inner: string, color = "#e4e4e7", size = 16, strokeWidth = 1.7): string {
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`,
  );
}

export const ICONS = {
  wifi: lucide(
    `<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>`,
    "#a1a1aa",
    14,
  ),
  smartphone: lucide(
    `<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>`,
    "#22c55e",
    14,
  ),
  smartphoneMuted: lucide(
    `<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>`,
    "#71717a",
    14,
  ),
  alert: lucide(
    `<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>`,
    "#fca5a5",
    14,
  ),
  pointer: lucide(
    `<path d="m4 4 7.07 17 2.51-7.39L21 11.07z"/>`,
    "#a1a1aa",
    12,
  ),
  settings: lucide(
    `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>`,
    "#a1a1aa",
    12,
  ),
  minimize: lucide(`<path d="M5 12h14"/>`, "#a1a1aa", 12),
  columns: lucide(
    `<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>`,
    "#a1a1aa",
    12,
  ),
  rows: lucide(
    `<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 12h18"/>`,
    "#a1a1aa",
    12,
  ),
  // Browser icons
  chrome: lucide(
    `<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><line x1="21.17" x2="12" y1="8" y2="8"/><line x1="3.95" x2="8.54" y1="6.06" y2="14"/><line x1="10.88" x2="15.46" y1="21.94" y2="14"/>`,
    "#a1a1aa",
    13,
  ),
  edge: lucide(
    `<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>`,
    "#a1a1aa",
    13,
  ),
  firefox: lucide(
    `<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/>`,
    "#a1a1aa",
    13,
  ),
  browser: lucide(
    `<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/>`,
    "#a1a1aa",
    13,
  ),
  // Fallback app icons (used in Mock mode or when exe has no icon)
  dingtalk: lucide(`<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>`, "#e4e4e7", 16),
  ssh: lucide(
    `<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>`,
    "#e4e4e7",
    16,
  ),
  printer: lucide(
    `<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>`,
    "#e4e4e7",
    16,
  ),
  antigravity: lucide(
    `<path d="m12 3-8 18h4l1.8-4h4.4L16 21h4Z"/><path d="M10.8 13 12 10l1.2 3"/>`,
    "#fafafa",
    16,
  ),
  codex: lucide(
    `<path d="m18 16 4-4-4-4"/><path d="m6 8-4 4 4 4"/><path d="m14.5 4-5 16"/>`,
    "#fafafa",
    16,
  ),
  clash: lucide(
    `<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>`,
    "#e4e4e7",
    16,
  ),
  appDefault: lucide(
    `<rect width="16" height="16" x="4" y="4" rx="3"/><path d="M9 9h6v6H9z"/>`,
    "#d4d4d8",
    16,
  ),
  tray: svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="#18181b" stroke="#52525b" stroke-width="1.5"/><circle cx="8.5" cy="12" r="2.8" fill="#a1a1aa"/><circle cx="15.5" cy="12" r="2.8" fill="#22c55e"/></svg>`,
  ),
};

export function fallbackAppIcon(appKey: string): string {
  const k = appKey.toLowerCase();
  if (k.includes("dingtalk") || k.includes("wechat") || k.includes("feishu")) return ICONS.dingtalk;
  if (k.includes("ssh") || k.includes("cmd") || k.includes("powershell") || k.includes("wt"))
    return ICONS.ssh;
  if (k.includes("spool") || k.includes("print")) return ICONS.printer;
  if (k.includes("antigravity") || k.includes("language_server")) return ICONS.antigravity;
  if (k.includes("codex") || k.includes("code")) return ICONS.codex;
  if (k.includes("mihomo") || k.includes("clash")) return ICONS.clash;
  return ICONS.appDefault;
}

export function browserIcon(browser: string): string {
  switch (browser) {
    case "chrome":
      return ICONS.chrome;
    case "edge":
      return ICONS.edge;
    case "firefox":
      return ICONS.firefox;
    default:
      return ICONS.browser;
  }
}
