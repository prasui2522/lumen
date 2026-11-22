// PHASE-11 S6 in a REAL Chromium (Designer real-app pass): (a) รันด้วย Vite on an unsaved / dirty project shows
// ต้องบันทึกโปรเจกต์ก่อนรัน at once with บันทึกแล้วรัน (no silent auto-save); a saved project starts as before;
// (b) once the sidecar exits or frees its port, Stop goes away and the state reads หยุดแล้ว / Stopped (not "Stop").
// The Tauri backend is a fake `__TAURI_INTERNALS__` that records every invoke.
// Skipped, and reported as skipped, ONLY when no headless Chromium is installed.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { PageDocument } from "@/schema";
import { createNode, insertNode } from "@/lib/document-ops";
import { EMPTY } from "@/lib/a25-kinds.test";
import { CHROME, bootBrowser, click, closeBrowser, openPage, rectOf, sleep, type Browser } from "@/lib/cdp-kit.test";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s6-vite-browser-entry.tsx");
const BODY = `<div id="root" style="width:900px"></div>`;

let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, BODY);
  if (b.bundleError) throw new Error(b.bundleError);
}, 60000);
afterAll(() => closeBrowser(b));

test("reports which browser the S6 tests used", () => {
  console.log(CHROME ? `s6: ${CHROME}` : "s6: NO headless Chromium, the behavioural tests are SKIPPED");
});

function withText(content: string): PageDocument {
  const n = createNode("text");
  const next = insertNode(EMPTY as PageDocument, { ...n, id: "t1", props: { ...n.props, content } as typeof n.props }, "root", 0);
  if (!next) throw new Error("insert");
  return next;
}
const SAVED = withText("บันทึกแล้ว A");
const EDITED = withText("แก้ไข B");

type Fake = { status: Record<string, unknown>; saveFail?: boolean; saveDelay?: number; stopFail?: boolean };
const fakeTauri = (f: Fake) => `
window.__calls = [];
window.__fake = Object.assign({ saveFail: false, saveDelay: 0, stopFail: false }, ${JSON.stringify(f)});
window.__TAURI_INTERNALS__ = {
  transformCallback: () => 0,
  unregisterCallback: () => {},
  invoke: async (cmd, args) => {
    const f = window.__fake;
    window.__calls.push(cmd);
    if (cmd === "save_project") {
      await new Promise((r) => setTimeout(r, f.saveDelay));
      if (f.saveFail) throw "SAVE_FAILED";
      return null;
    }
    if (cmd === "list_projects") return [];
    if (cmd === "preview_sidecar_start") { f.status = { state: "running", port: 47301, pssMb: 12 }; return f.status; }
    if (cmd === "preview_sidecar_status") return f.status;
    if (cmd === "preview_sidecar_stop") { if (f.stopFail) throw "STOP_FAILED"; f.status = { state: "stopped", port: null }; return null; }
    return null;
  },
};
window.addEventListener("click", () => { window.__clickAt = performance.now(); }, true);
new MutationObserver(() => {
  if (window.__noticeAt === undefined && document.querySelector('[data-testid="vite-run-save-notice"]')) window.__noticeAt = performance.now();
}).observe(document, { childList: true, subtree: true });
`;

type Setup = { state: { openDocument: PageDocument; savedDocument: PageDocument | null; dirty: boolean }; locale?: "th" | "en"; fake?: Fake };
async function open(s: Setup) {
  await openPage(b!, null, `window.__STATE=${JSON.stringify(s.state)};window.__LOCALE=${JSON.stringify(s.locale ?? "th")};${fakeTauri(s.fake ?? { status: { state: "stopped", port: null } })}`);
}
const calls = () => b!.cdp.eval<string[]>(`window.__calls.filter((c) => c !== "preview_sidecar_status")`);
const has = (testid: string) => b!.cdp.eval<boolean>(`!!document.querySelector('[data-testid="${testid}"]')`);
const text = (sel: string) => b!.cdp.eval<string>(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ""`);
async function clickId(testid: string) {
  const r = await rectOf(b!.cdp, `[data-testid="${testid}"]`);
  await click(b!.cdp, r.x + r.w / 2, r.y + r.h / 2);
}
async function waitFor(fn: () => Promise<boolean>, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(50);
  }
  return fn();
}

const DIRTY = { openDocument: EDITED, savedDocument: SAVED, dirty: true };
const UNSAVED = { openDocument: EDITED, savedDocument: null, dirty: false };
const CLEAN = { openDocument: SAVED, savedDocument: SAVED, dirty: false };

describe.skipIf(!CHROME)("S6 (a) save before run", () => {
  test("dirty project: the notice shows within 300 ms; nothing is saved or started by the click", async () => {
    await open({ state: DIRTY });
    expect(await has("vite-run-save-notice")).toBe(false);
    await clickId("vite-run");
    await sleep(400);
    expect(await has("vite-run-save-notice")).toBe(true);
    const ms = await b!.cdp.eval<number>(`window.__noticeAt - window.__clickAt`);
    expect(ms).toBeGreaterThanOrEqual(0);
    expect(ms).toBeLessThan(300);
    expect(await text('[data-testid="vite-run-save-notice"] [role="alert"]')).toBe("ต้องบันทึกโปรเจกต์ก่อนรัน");
    expect(await text('[data-testid="vite-save-and-run"]')).toBe("บันทึกแล้วรัน");
    expect(await calls()).toEqual([]);
    expect(await b!.cdp.eval<boolean>(`window.__stores.projects.getState().dirty`)).toBe(true);
  });

  test("never-saved project with content: same notice, in English too", async () => {
    await open({ state: UNSAVED, locale: "en" });
    await clickId("vite-run");
    await sleep(300);
    expect(await text('[data-testid="vite-run-save-notice"] [role="alert"]')).toBe("Save the project before running");
    expect(await text('[data-testid="vite-save-and-run"]')).toBe("Save and run");
    expect(await calls()).toEqual([]);
  });

  test("บันทึกแล้วรัน saves, then starts Vite; the notice goes away", async () => {
    await open({ state: DIRTY });
    await clickId("vite-run");
    await sleep(200);
    await clickId("vite-save-and-run");
    expect(await waitFor(async () => (await calls()).includes("preview_sidecar_start"), 3000)).toBe(true);
    const c = await calls();
    expect(c.indexOf("save_project")).toBeGreaterThanOrEqual(0);
    expect(c.indexOf("save_project")).toBeLessThan(c.indexOf("preview_sidecar_start"));
    expect(c.filter((x) => x === "preview_sidecar_start").length).toBe(1);
    expect(await has("vite-run-save-notice")).toBe(false);
    expect(await b!.cdp.eval<boolean>(`window.__stores.projects.getState().dirty`)).toBe(false);
    expect(await has("vite-stop")).toBe(true);
  });

  test("a failed save shows the error and does not start", async () => {
    await open({ state: DIRTY, locale: "en", fake: { status: { state: "stopped", port: null }, saveFail: true } });
    await clickId("vite-run");
    await sleep(200);
    await clickId("vite-save-and-run");
    await sleep(600);
    const c = await calls();
    expect(c).toContain("save_project");
    expect(c).not.toContain("preview_sidecar_start");
    expect(await text('[data-testid="vite-run-save-notice"] [role="alert"]')).toBe("Save failed");
    expect(await b!.cdp.eval<boolean>(`window.__stores.projects.getState().dirty`)).toBe(true);
  });

  test("saved project: a plain click starts at once, with no notice and no save", async () => {
    await open({ state: CLEAN });
    await clickId("vite-run");
    expect(await waitFor(async () => (await calls()).includes("preview_sidecar_start"), 2000)).toBe(true);
    expect(await calls()).toEqual(["preview_sidecar_start"]);
    expect(await has("vite-run-save-notice")).toBe(false);
  });

  test("no auto-start: mounting (saved or dirty) and saving another way start nothing", async () => {
    for (const state of [CLEAN, DIRTY]) {
      await open({ state });
      await sleep(400);
      expect(await calls()).toEqual([]);
    }
    // Dirty, notice shown, then saved via the store (Ctrl+S path): the notice closes and nothing starts.
    await clickId("vite-run");
    await sleep(200);
    await b!.cdp.eval(`window.__stores.projects.getState().saveOpenProject({ name: "s6" })`);
    await sleep(400);
    expect(await has("vite-run-save-notice")).toBe(false);
    expect(await calls()).toEqual(["save_project", "list_projects"]);
    // A later edit does not bring the notice back by itself.
    await b!.cdp.eval(`window.__stores.projects.setState({ dirty: true })`);
    await sleep(300);
    expect(await has("vite-run-save-notice")).toBe(false);
  });
});

describe.skipIf(!CHROME)("S6 (b) Stop resets once the sidecar exits or frees its port", () => {
  test("EN: sidecar exits on its own → Stop goes away, state reads Stopped, button reads Run with Vite", async () => {
    await open({ state: CLEAN, locale: "en", fake: { status: { state: "running", port: 47301, pssMb: 12 } } });
    expect(await has("vite-stop")).toBe(true);
    expect(await has("vite-bar-stop")).toBe(true);
    expect(await text('[data-testid="vite-run"]')).toBe("Running with Vite");
    await b!.cdp.eval(`window.__fake.status = { state: "stopped", port: null }`);
    expect(await waitFor(async () => !(await has("vite-stop")), 3500)).toBe(true);
    expect(await has("vite-bar-stop")).toBe(false);
    expect(await text('[data-testid="vite-run"]')).toBe("Run with Vite");
    expect((await text("[data-vite-status-bar]")).trim()).toBe("Stopped");
  });

  test("TH: running but the port was freed → no หยุด button; state resets", async () => {
    await open({ state: CLEAN, fake: { status: { state: "running", port: 47301 } } });
    expect(await has("vite-stop")).toBe(true);
    await b!.cdp.eval(`window.__fake.status = { state: "running", port: null }`);
    expect(await waitFor(async () => !(await has("vite-stop")), 3500)).toBe(true);
    expect(await has("vite-bar-stop")).toBe(false);
    expect(await text('[data-testid="vite-run"]')).toBe("รันด้วย Vite");
    await b!.cdp.eval(`window.__fake.status = { state: "stopped", port: null }`);
    await open({ state: CLEAN, fake: { status: { state: "stopped", port: null } } });
    expect((await text("[data-vite-status-bar]")).trim()).toBe("หยุดแล้ว");
  });

  test("Stop click: label resets even when the stop call itself fails", async () => {
    await open({ state: CLEAN, locale: "en", fake: { status: { state: "running", port: 47301 }, stopFail: true } });
    await b!.cdp.eval(`window.__fake.stopFail = true; window.__fake.status = { state: "stopped", port: null }`);
    // Status poll is 2 s; click right away so the reset comes from the stop path, not the poll.
    await clickId("vite-stop");
    expect(await waitFor(async () => !(await has("vite-stop")), 600)).toBe(true);
    expect(await text('[data-testid="vite-run"]')).toBe("Run with Vite");
    expect(await calls()).toContain("preview_sidecar_stop");
  });
});
