import { expect, open, test } from "nsh/test";

test("renders dual-NIC HUD, toggles settings dialog, and pill collapse", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("NetSplit");

  // Open settings popup and toggle app names display
  await app.press("btn-settings");
  expect(app.texts()).toContain("NetSplit 设置");
  expect(app.texts()).toContain("窗口透明度");
  await app.press("btn-settings-close");
  expect(app.texts()).not.toContain("NetSplit 设置");

  // Collapse into compact pill mode and expand back
  await app.press("btn-collapse");
  await app.press("hud-pill");
  expect(app.texts()).toContain("NetSplit");
});
