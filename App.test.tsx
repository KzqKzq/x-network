import { expect, open, test } from "nsh/test";

test("renders dual-NIC HUD and toggles settings, mock modes, and pill collapse", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("NetSplit");

  // Open settings panel and switch to mock normal mode
  await app.press("btn-settings");
  await app.press("仿真·正常");
  expect(app.texts()).toContain("baidu.com");
  expect(app.texts()).toContain("google.com");

  // Switch to mock leak alert mode and verify warning banner
  await app.press("仿真·串网");
  expect(
    app.texts().some((t) => t.includes("越界告警") && t.includes("codex.exe")),
  ).toBe(true);

  // Switch to mock offline mode and verify hotspot reminder
  await app.press("仿真·断线");
  expect(
    app.texts().some((t) => t.includes("热点已断开") && t.includes("系统代理")),
  ).toBe(true);

  // Collapse into compact pill mode and expand back
  await app.press("btn-collapse");
  expect(app.texts()).toContain("提醒");
  await app.press("hud-pill");
  expect(app.texts()).toContain("NetSplit");
});
