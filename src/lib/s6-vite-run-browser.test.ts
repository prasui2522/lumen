// PHASE-11 S6 in a REAL Chromium (Designer real-app pass): (a) รันด้วย Vite on an unsaved / dirty project shows
// ต้องบันทึกโปรเจกต์ก่อนรัน at once with บันทึกแล้วรัน (no silent auto-save); a saved project starts as before;
// (b) once the sidecar exits or frees its port, Stop goes away and the state reads หยุดแล้ว / Stopped (not "Stop").
// The Tauri backend is a fake `__TAURI_INTERNALS__` that records every invoke.
// Skipped, and reported as skipped, ONLY when no headless Chromium is installed.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PageDocument } from "@/schema";
import { createNode, insertNode } from "@/lib/document-ops";
import { EMPTY } from "@/lib/a25-kinds.test";
import { CHROME, bootBrowser, click, closeBrowser, openPage, press, rectOf, sleep, type Browser } from "@/lib/cdp-kit.test";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s6-vite-browser-entry.tsx");
const BODY = `<div id="root" style="width:900px"></div>`;
// S7: the CTA focus ring is a plain rule in index.css; give the page that rule and the theme colours it uses.
const INDEX_CSS = readFileSync(join(import.meta.dir, "..", "index.css"), "utf8");
const themeVars = (block: string) =>
  ["--popover", "--foreground", "--primary"]
    .map((v) => new RegExp(`${block}\\s*\\{[^}]*?(${v}:\\s*[^;]+;)`).exec(INDEX_CSS)?.[1] ?? "")
    .join("");
const CTA_RULE = /\.wb-cta-focus:focus-visible\s*\{[^}]*\}/.exec(INDEX_CSS)?.[0] ?? "";
const CSS = `:root{${themeVars(":root")}}.dark{${themeVars("\\.dark")}}${CTA_RULE}`;

let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, BODY, CSS);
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

type Fake = { status: Record<string, unknown>; saveFail?: boolean; saveDelay?: number; stopFail?: boolean; hangStart?: boolean };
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
    if (cmd === "preview_sidecar_start") {
      // S7 hangStart: a cold install — the start call blocks (status: starting + installing) until Stop.
      if (f.hangStart) {
        f.status = { state: "starting", port: null, installing: true };
        return new Promise((r) => { f.releaseStart = () => r(f.status); });
      }
      f.status = { state: "running", port: 47301, pssMb: 12 };
      return f.status;
    }
    if (cmd === "preview_sidecar_status") return f.status;
    if (cmd === "preview_sidecar_stop") {
      if (f.stopFail) throw "STOP_FAILED";
      f.status = { state: "stopped", port: null };
      if (f.releaseStart) { f.releaseStart(); f.releaseStart = null; }
      return null;
    }
    return null;
  },
};
window.addEventListener("click", () => { window.__clickAt = performance.now(); }, true);
new MutationObserver(() => {
  if (window.__noticeAt === undefined && document.querySelector('[data-testid="vite-run-save-notice"]')) window.__noticeAt = performance.now();
}).observe(document, { childList: true, subtree: true });
`;

type Setup = { state: { openDocument: PageDocument; savedDocument: PageDocument | null; dirty: boolean }; locale?: "th" | "en"; fake?: Fake; header?: boolean };
async function open(s: Setup) {
  await openPage(b!, null, `window.__STATE=${JSON.stringify(s.state)};window.__LOCALE=${JSON.stringify(s.locale ?? "th")};window.__HEADER=${!!s.header};${fakeTauri(s.fake ?? { status: { state: "stopped", port: null } })}`);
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

  // S7 item 4 (owed): the fake backend's save_project rejects → inline บันทึกไม่สำเร็จ, a real sonner toast, no start.
  test("a failed save shows the error inline and as a toast, and does not start", async () => {
    await open({ state: DIRTY, locale: "en", fake: { status: { state: "stopped", port: null }, saveFail: true } });
    await clickId("vite-run");
    await sleep(200);
    await clickId("vite-save-and-run");
    await sleep(600);
    const c = await calls();
    expect(c).toContain("save_project");
    expect(c).not.toContain("preview_sidecar_start");
    expect(await text('[data-testid="vite-run-save-notice"] [role="alert"]')).toBe("Save failed");
    expect(await waitFor(async () => (await text("[data-sonner-toast]")).includes("Save failed"), 2000)).toBe(true);
    expect(await b!.cdp.eval<string | null>(`document.querySelector("[data-sonner-toast]")?.getAttribute("data-type") ?? null`)).toBe("error");
    expect(await b!.cdp.eval<boolean>(`window.__stores.projects.getState().dirty`)).toBe(true);
    // Thai too.
    await open({ state: DIRTY, fake: { status: { state: "stopped", port: null }, saveFail: true } });
    await clickId("vite-run");
    await sleep(200);
    await clickId("vite-save-and-run");
    expect(await waitFor(async () => (await text("[data-sonner-toast]")).includes("บันทึกไม่สำเร็จ"), 2000)).toBe(true);
    expect(await text('[data-testid="vite-run-save-notice"] [role="alert"]')).toBe("บันทึกไม่สำเร็จ");
    expect(await calls()).not.toContain("preview_sidecar_start");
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

// ---- S7 (Designer pass p11s6) ----

const rect = (sel: string) => rectOf(b!.cdp, sel);
const cls = (testid: string) => b!.cdp.eval<string>(`document.querySelector('[data-testid="${testid}"]')?.className ?? ""`);

describe.skipIf(!CHROME)("S7 (1) install / start phases are visible, Stop cancels", () => {
  test("cold install: spinner + กำลังติดตั้ง… in the button and the status bar, Stop shown, Stop cancels", async () => {
    await open({ state: CLEAN, fake: { status: { state: "stopped", port: null }, hangStart: true } });
    await clickId("vite-run");
    // Immediately: a spinner and Stop (published before the backend answers).
    await sleep(150);
    expect(await has("vite-run-spinner")).toBe(true);
    expect(await has("vite-stop")).toBe(true);
    expect(await has("vite-bar-stop")).toBe(true);
    // The status poll (2 s) then shows the install phase.
    expect(await waitFor(async () => (await text('[data-testid="vite-run-label"]')) === "กำลังติดตั้ง…", 3500)).toBe(true);
    expect(await text('[data-testid="vite-bar-label"]')).toBe("กำลังติดตั้ง…");
    expect(await has("vite-bar-spinner")).toBe(true);
    expect(await b!.cdp.eval<string | null>(`document.querySelector('[data-testid="vite-run"]').getAttribute("aria-busy")`)).toBe("true");
    await clickId("vite-stop");
    expect(await waitFor(async () => !(await has("vite-stop")), 1500)).toBe(true);
    expect(await calls()).toContain("preview_sidecar_stop");
    expect(await has("vite-run-spinner")).toBe(false);
    expect(await has("vite-bar-spinner")).toBe(false);
    expect(await text('[data-testid="vite-run-label"]')).toBe("รันด้วย Vite");
    expect(await text('[data-testid="vite-bar-label"]')).toBe("หยุดแล้ว");
  });

  test("EN: Installing… then Starting…, Stop available in both phases", async () => {
    await open({ state: CLEAN, locale: "en", fake: { status: { state: "starting", port: null, installing: true } } });
    expect(await text('[data-testid="vite-run-label"]')).toBe("Installing…");
    expect(await text('[data-testid="vite-bar-label"]')).toBe("Installing…");
    expect(await has("vite-stop")).toBe(true);
    await b!.cdp.eval(`window.__fake.status = { state: "starting", port: null, installing: false }`);
    expect(await waitFor(async () => (await text('[data-testid="vite-run-label"]')) === "Starting…", 3500)).toBe(true);
    expect(await text('[data-testid="vite-bar-label"]')).toBe("Starting…");
    expect(await has("vite-stop")).toBe(true);
    expect(await has("vite-run-spinner")).toBe(true);
    await b!.cdp.eval(`window.__fake.status = { state: "running", port: 47301 }`);
    expect(await waitFor(async () => (await text('[data-testid="vite-run-label"]')) === "Running with Vite", 3500)).toBe(true);
    expect(await has("vite-run-spinner")).toBe(false);
  });
});

describe.skipIf(!CHROME)("S7 (2) the save notice is a callout under the button", () => {
  test("anchored below the run button, normal text size and colour, Thai line height, Esc hint", async () => {
    await open({ state: DIRTY });
    await clickId("vite-run");
    await sleep(300);
    const btn = await rect('[data-testid="vite-run"]');
    const box = await rect('[data-testid="vite-run-save-notice"]');
    expect(box.y).toBeGreaterThanOrEqual(btn.y + btn.h); // below the button
    expect(box.y - (btn.y + btn.h)).toBeLessThan(24); // anchored, not floating away
    expect(Math.abs(box.x - btn.x)).toBeLessThan(4); // start-aligned with the button
    // Not inline in the toolbar any more: the toolbar row does not contain the notice.
    expect(await b!.cdp.eval<boolean>(`!!document.querySelector('#toolbar [data-testid="vite-run-save-notice"]')`)).toBe(false);
    const msg = await cls("vite-run-save-message");
    expect(msg).toContain("text-sm");
    expect(msg).toContain("leading-relaxed");
    expect(msg).toContain("text-popover-foreground");
    expect(msg).not.toContain("text-[11px]");
    expect(msg).not.toContain("text-muted-foreground");
    expect(await text('[data-testid="vite-run-esc-hint"]')).toBe("Esc เพื่อปิด");
    // Focused CTA, Esc closes.
    expect(await b!.cdp.eval<string | null>(`document.activeElement?.getAttribute("data-testid") ?? null`)).toBe("vite-save-and-run");
    await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    expect(await waitFor(async () => !(await has("vite-run-save-notice")), 1000)).toBe(true);
    expect(await calls()).toEqual([]);
  });

  test("EN Esc hint", async () => {
    await open({ state: DIRTY, locale: "en" });
    await clickId("vite-run");
    await sleep(300);
    expect(await text('[data-testid="vite-run-esc-hint"]')).toBe("Esc to close");
  });
});

describe.skipIf(!CHROME)("S7 (3) the teal CTA has a strong two-tone focus ring", () => {
  const color = (v: string) =>
    b!.cdp.eval<string>(`(()=>{const d=document.createElement('i');d.style.color='var(${v})';document.body.appendChild(d);const c=getComputedStyle(d).color;d.remove();return c})()`);
  for (const dark of [false, true]) {
    test(`${dark ? "dark" : "light"}: keyboard focus shows popover band + foreground ring`, async () => {
      await open({ state: DIRTY });
      if (dark) await b!.cdp.eval(`document.documentElement.classList.add("dark")`);
      expect(CTA_RULE).not.toBe("");
      // Keyboard path: focus the run button, Enter opens the callout and focuses the CTA (:focus-visible).
      await b!.cdp.eval(`document.querySelector('[data-testid="vite-run"]').focus()`);
      await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      expect(await waitFor(() => has("vite-save-and-run"), 1000)).toBe(true);
      await sleep(100);
      expect(await b!.cdp.eval<boolean>(`document.activeElement.matches(".wb-cta-focus:focus-visible")`)).toBe(true);
      const shadow = await b!.cdp.eval<string>(`getComputedStyle(document.activeElement).boxShadow`);
      const pop = await color("--popover");
      const fg = await color("--foreground");
      // The theme colours really came from index.css (not an unset var falling back to the text colour).
      expect(pop).not.toBe(fg);
      expect(pop).toBe(dark ? "oklch(0.21 0.02 230)" : "oklch(0.995 0.008 210)");
      expect(shadow).toBe(`${pop} 0px 0px 0px 2px, ${fg} 0px 0px 0px 4px`);
    });
  }
});

// S7.1 (Designer M1, an S6 regression): S7 moved ต้องบันทึกโปรเจกต์ก่อนรัน into a popover, and any open popover blocked
// Ctrl/Cmd+S. The page here is a header with ViteRunButton and the top bar's REAL save control (SaveStatusButton),
// plus the REAL Ctrl/Cmd+S handler EditorPage uses (useSaveShortcut).
const CTRL = 2;
const META = 4;
async function saveKey(modifiers: number) {
  await b!.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "s", code: "KeyS", windowsVirtualKeyCode: 83, modifiers });
  await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "s", code: "KeyS", windowsVirtualKeyCode: 83, modifiers });
}
/** The header's save control: บันทึก while dirty, บันทึกแล้ว once saved (the last button of the top bar). */
const headerSave = () => b!.cdp.eval<string>(`[...document.querySelectorAll("header button")].pop()?.innerText.trim() ?? ""`);
const allCalls = () => b!.cdp.eval<string[]>(`window.__calls`);
/** Backend writes and starts only: the store's project-list refresh after a save is not counted. */
const actions = async () => (await calls()).filter((c) => c !== "list_projects");

describe.skipIf(!CHROME)("S7.1 Ctrl/Cmd+S while the save notice is open", () => {
  for (const [name, mod, locale, saveLabel, savedLabel] of [
    ["Ctrl+S", CTRL, "th", "บันทึก", "บันทึกแล้ว"],
    ["Cmd+S", META, "en", "Save", "Saved"],
  ] as const) {
    test(`${name} saves once, the header reads ${savedLabel}, the notice closes, Vite is NOT started`, async () => {
      await open({ state: DIRTY, header: true, locale });
      expect(await headerSave()).toBe(saveLabel);
      await clickId("vite-run");
      expect(await waitFor(() => has("vite-run-save-notice"), 1000)).toBe(true);
      // Focus is inside the notice (its CTA), as the Designer had it.
      expect(await b!.cdp.eval<boolean>(`!!document.activeElement?.closest('[data-testid="vite-run-save-notice"]')`)).toBe(true);
      await saveKey(mod);
      expect(await waitFor(async () => (await headerSave()) === savedLabel, 2000)).toBe(true);
      expect(await waitFor(async () => !(await has("vite-run-save-notice")), 1000)).toBe(true);
      await sleep(600); // a start would have been called by now
      expect(await actions()).toEqual(["save_project"]);
      expect((await allCalls()).filter((c) => c === "preview_sidecar_start")).toEqual([]);
      expect(await b!.cdp.eval<boolean>(`window.__stores.projects.getState().dirty`)).toBe(false);
      expect(await has("vite-run")).toBe(true); // still รันด้วย Vite (not running)
    });
  }

  test("guard: any OTHER open popover still blocks Ctrl+S (nothing saved); once it closes, Ctrl+S saves", async () => {
    await open({ state: DIRTY, header: true });
    await clickId("other-popover-trigger");
    expect(await waitFor(() => has("other-popover"), 1000)).toBe(true);
    await saveKey(CTRL);
    await sleep(500);
    expect(await actions()).toEqual([]);
    expect(await headerSave()).toBe("บันทึก");
    expect(await b!.cdp.eval<boolean>(`window.__stores.projects.getState().dirty`)).toBe(true);
    expect(await has("other-popover")).toBe(true);
    // Control: the same key with nothing open does save, so the block above came from the popover.
    await press(b!.cdp, "Escape", "Escape", 27);
    expect(await waitFor(async () => !(await has("other-popover")), 1000)).toBe(true);
    await saveKey(CTRL);
    expect(await waitFor(async () => (await headerSave()) === "บันทึกแล้ว", 2000)).toBe(true);
    expect(await actions()).toEqual(["save_project"]);
  });
});
