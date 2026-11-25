// S9b.1 (Designer M1): an A13 project's EXPORT carries the A13 button / link / focus defaults. The zip's generated
// files (site.json / site.css / kinds.css, read back from the Rust zip by `cargo test s9b1`) are dropped into a copy
// of the Vite template, built with vite, served, and read in real headless Chromium over CDP: base, hover (real mouse
// over a declared hover-capable pointer), press, keyboard focus. The legacy project (no `defaultColors`) must keep the
// a291af5 export (bytes: `s9b1_legacy_export_is_byte_identical_to_a291af5`; computed: shadcn #0f172a, as before);
// its compile() render keeps #0ea5e9 / #0284c7. A node's own stored colours win in both projects.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { ALLOW_NO_CHROME, CHROME } from "./cdp-kit.test";

const ROOT = join(import.meta.dir, "..", "..");
const FX = join(ROOT, "src-tauri", "src", "fixtures", "s9b");
const TPL = join(ROOT, "export-templates", "vite-react");
const HAS_TPL_DEPS = existsSync(join(TPL, "node_modules", ".bin", "vite"));
const fx = (f: string) => readFileSync(join(FX, f), "utf8");

const A13 = { bg: "rgb(3, 105, 161)", hover: "rgb(7, 89, 133)", active: "rgb(12, 74, 110)", white: "rgb(255, 255, 255)" };
const LEGACY_EXPORT = { bg: "rgb(15, 23, 42)", fg: "rgb(255, 255, 255)" };

describe("S9b.1 export goldens", () => {
  test("a13 kinds.css carries the defaults; legacy generated files are the a291af5 ones", () => {
    const k = fx("a13.kinds.css");
    expect(k).toContain(".t-button{background-color:#0369a1;color:#ffffff}");
    expect(k).toContain("@media (hover:hover){.t-button:hover{background-color:#075985}.t-button:hover:not(:disabled){opacity:1}}");
    expect(k).toContain(".t-button:active{background-color:#0c4a6e}");
    expect(k).toContain(".t-link{color:#0369a1;text-decoration:underline}");
    expect(k).toContain("@media (hover:hover){.t-link:hover{color:#075985}}");
    expect(k.match(/outline:2px solid #0369a1;outline-offset:2px/g)?.length).toBe(2);
    expect(fx("legacy.kinds.css")).toBe("\n");
    // S9b.2: dark values only under a dark page's scope (never under the OS media query alone)
    const kd = fx("a13-dark.kinds.css");
    expect(kd).not.toMatch(/:where\((:root:not\(\.light\)|html\.dark)\) \.t-/);
    expect(kd).not.toContain('[data-wb-page="day"]');
    expect(fx("legacy.site.css")).toBe("\n");
    expect(fx("a13.site.css")).toBe("\n");
    // a13 and legacy site.json differ only by the flag
    const a = JSON.parse(fx("a13.site.json"));
    const l = JSON.parse(fx("legacy.site.json"));
    expect(a.meta.defaultColors).toBe("a13");
    expect(l.meta.defaultColors).toBeUndefined();
  });
});

/* ---------------- CDP (own throw-away /tmp profile, always removed) ---------------- */
type Cdp = { ev: (expr: string) => Promise<any>; s: (m: string, p?: object) => Promise<any> };

type Media = { name: string; value: string }[];
type Open = (url: string, media?: Media) => Promise<Cdp>;
async function withChrome<T>(fn: (open: Open) => Promise<T>): Promise<T> {
  const profile = mkdtempSync(join(tmpdir(), "s9b1c-"));
  const proc = Bun.spawn([CHROME!, "--no-sandbox", "--disable-gpu", "--headless", "--remote-debugging-port=0",
    "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
    `--user-data-dir=${profile}`, "--window-size=1280,800", "about:blank"], { stdout: "ignore", stderr: "pipe" });
  let sock: WebSocket | null = null;
  try {
    const reader = proc.stderr.getReader();
    let buf = "";
    let wsUrl: string | null = null;
    const until = Date.now() + 20000;
    while (!wsUrl && Date.now() < until) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += new TextDecoder().decode(value);
      wsUrl = /DevTools listening on (ws:\/\/\S+)/.exec(buf)?.[1] ?? null;
    }
    if (!wsUrl) throw new Error(`no DevTools endpoint: ${buf}`);
    void (async () => { for (;;) { const r = await reader.read().catch(() => ({ done: true })); if (r.done) break; } })();
    sock = new WebSocket(wsUrl);
    await new Promise<void>((res, rej) => { sock!.onopen = () => res(); sock!.onerror = () => rej(new Error("ws")); });
    let seq = 0;
    const pending = new Map<number, (m: any) => void>();
    sock.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id && pending.has(m.id)) { pending.get(m.id)!(m); pending.delete(m.id); }
    };
    const send = (method: string, params: object = {}, sessionId?: string) =>
      new Promise<any>((res, rej) => {
        const id = ++seq;
        pending.set(id, (m) => (m.error ? rej(new Error(`${method}: ${JSON.stringify(m.error)}`)) : res(m.result)));
        sock!.send(JSON.stringify({ id, method, params, sessionId }));
      });
    const open = async (url: string, media: Media = []): Promise<Cdp> => {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const s = (m: string, p: object = {}) => send(m, p, sessionId);
      const ev = async (expression: string) =>
        (await s("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
      await s("Runtime.enable");
      await s("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await s("Emulation.setFocusEmulationEnabled", { enabled: true });
      // S9b.2: the OS colour scheme is emulated before the page loads (the export's theme script reads it at load)
      await s("Emulation.setEmulatedMedia", { features: media });
      await s("Page.navigate", { url });
      const t = Date.now() + 20000;
      while (Date.now() < t) {
        if (await ev(`document.readyState==='complete' && ${FIND("Own link")}!==null`).catch(() => false)) break;
        await Bun.sleep(100);
      }
      await Bun.sleep(300);
      return { ev, s };
    };
    return await fn(open);
  } finally {
    sock?.close();
    proc.kill();
    await proc.exited;
    rmSync(profile, { recursive: true, force: true });
  }
}

/** The innermost button / a / kind element whose text is `label` (compile() draws an action-less button as a span). */
const FIND = (label: string) =>
  `([...document.querySelectorAll('button,a,.t-button,.t-link')].filter(e=>e.textContent.trim()===${JSON.stringify(label)}).pop()??null)`;
const READ = (label: string) => `(()=>{const e=${FIND(label)};if(!e)return null;const c=getComputedStyle(e);return {
  tag:e.tagName.toLowerCase(),bg:c.backgroundColor,color:c.color,deco:c.textDecorationLine,opacity:c.opacity,
  outlineStyle:c.outlineStyle,outlineColor:c.outlineColor,outlineWidth:c.outlineWidth,outlineOffset:c.outlineOffset,
  focused:document.activeElement===e,focusVisible:e.matches(':focus-visible'),
  pageBg:getComputedStyle(e.closest('[data-wb-page]')||document.body).backgroundColor,bodyBg:getComputedStyle(document.body).backgroundColor,
  htmlClass:document.documentElement.className}})()`;
const center = async (c: Cdp, label: string) =>
  c.ev(`(()=>{const r=${FIND(label)}.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
const mouse = (c: Cdp, type: string, x: number, y: number) =>
  c.s("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
const tab = async (c: Cdp) => {
  for (const type of ["rawKeyDown", "keyUp"]) await c.s("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
};
const LABELS = ["A13 button", "A13 link", "Own button", "Own link"];

async function scenario(c: Cdp, shots?: string, labels = LABELS, act = ["A13 button", "A13 link"]) {
  const shot = async (name: string) => {
    if (!shots) return;
    const { data } = await c.s("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(shots, `${name}.png`), Buffer.from(data, "base64"));
  };
  const out: Record<string, any> = { hoverMedia: await c.ev(`matchMedia('(hover:hover)').matches`) };
  await mouse(c, "mouseMoved", 1270, 790);
  await Bun.sleep(300);
  out.base = Object.fromEntries(await Promise.all(labels.map(async (l) => [l, await c.ev(READ(l))])));
  await shot("base");
  for (const l of labels) {
    const p = await center(c, l);
    await mouse(c, "mouseMoved", p.x, p.y);
    await Bun.sleep(350);
    out[`hover:${l}`] = await c.ev(READ(l));
    if (l === "A13 button") await shot("hover-button");
    if (l === "A13 link") await shot("hover-link");
  }
  for (const l of act) {
    const p = await center(c, l);
    await mouse(c, "mouseMoved", p.x, p.y);
    await mouse(c, "mousePressed", p.x, p.y);
    await Bun.sleep(250);
    out[`active:${l}`] = await c.ev(READ(l));
    await mouse(c, "mouseMoved", 1270, 790); // release away: no navigation, no click
    await mouse(c, "mouseReleased", 1270, 790);
    await c.ev(`document.activeElement&&document.activeElement.blur(),0`);
  }
  await Bun.sleep(250);
  // keyboard focus: Tab until each target is focused (keyboard → :focus-visible)
  await c.ev(`(document.activeElement&&document.activeElement.blur(),window.focus(),0)`);
  for (const l of act) {
    for (let i = 0; i < 12; i++) {
      await tab(c);
      await Bun.sleep(60);
      if (await c.ev(`document.activeElement===${FIND(l)}`)) break;
    }
    await Bun.sleep(250);
    out[`focus:${l}`] = await c.ev(READ(l));
    if (l === "A13 button" || l === "A13 link") await shot(l === "A13 button" ? "focus-button" : "focus-link");
  }
  return out;
}

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

/** Template + the zip's generated files; or (evidence / mutant runs, `S9B1_ZIP_DIR`) the real Rust zip unpacked as-is. */
function buildVite(dir: string, name: string, statics: string[] = [name]): string {
  const app = join(dir, name);
  const zipDir = process.env.S9B1_ZIP_DIR;
  if (zipDir) {
    mkdirSync(app, { recursive: true });
    const uz = spawnSync("unzip", ["-q", join(zipDir, `${name}.zip`), "-d", app], { encoding: "utf8" });
    if (uz.status !== 0) throw new Error(`unzip ${name}: ${uz.stderr}`);
    // (no golden comparison here: the zip is judged in Chromium as-is; `cargo test s9b1` pins zip == goldens)
  } else {
    cpSync(TPL, app, { recursive: true, filter: (s) => !/[\\/](node_modules|dist)$/.test(s) });
    writeFileSync(join(app, "src", "data", "site.json"), fx(`${name}.site.json`));
    mkdirSync(join(app, "src", "styles"), { recursive: true });
    writeFileSync(join(app, "src", "styles", "site.css"), fx(`${name}.site.css`));
    writeFileSync(join(app, "src", "styles", "kinds.css"), fx(`${name}.kinds.css`));
    // darkMode auto: the zip's index.html carries the theme toggle script
    if (existsSync(join(FX, `${name}.index.html`))) writeFileSync(join(app, "index.html"), fx(`${name}.index.html`));
  }
  symlinkSync(join(TPL, "node_modules"), join(app, "node_modules"));
  const vb = spawnSync(join(app, "node_modules", ".bin", "vite"), ["build", "--logLevel", "error"], { cwd: app, encoding: "utf8", timeout: 180000 });
  if (vb.status !== 0) throw new Error(`vite build (${name}) failed: ${vb.stderr}`);
  for (const k of statics) {
    // evidence / mutant runs read the compile() renders the (possibly mutated) code just wrote
    const sfx = (f: string) => (zipDir ? readFileSync(join(zipDir, f), "utf8") : fx(f));
    writeFileSync(join(dir, `${k}.static.html`),
      sfx(`${k}.static.html`).replace('<link rel="stylesheet" href="styles.css">', `<style>${sfx(`${k}.static.css`)}</style>`));
  }
  return join(app, "dist");
}

test("gate: Chromium + template deps for the S9b.1 served-export test (WB_ALLOW_NO_CHROME=1 → reported skip)", () => {
  if (CHROME && HAS_TPL_DEPS) return;
  const why = `${CHROME ? "" : "no headless Chromium; "}${HAS_TPL_DEPS ? "" : "export-templates/vite-react/node_modules missing"}`;
  if (ALLOW_NO_CHROME) return void console.warn(`s9b1-export-browser: SKIPPING (${why})`);
  throw new Error(`s9b1-export-browser gate: ${why}`);
});

/** One server per built site (the site router owns "/"); `port` pins one (evidence runs: S9B1_PORT). */
function servers() {
  const list: ReturnType<typeof Bun.serve>[] = [];
  const serve = (root: string, port = 0) => {
    const sv = Bun.serve({ port, hostname: "127.0.0.1", fetch(req: Request) {
      const p = new URL(req.url).pathname;
      const f = p.startsWith("/assets/") || p.includes(".") ? join(root, p) : join(root, "index.html");
      return existsSync(f) ? new Response(Bun.file(f), { headers: { "content-type": TYPES[extname(f)] ?? "application/octet-stream" } }) : new Response("", { status: 404 });
    } });
    list.push(sv);
    return `http://127.0.0.1:${sv.port}`;
  };
  return { serve, stopAll: () => list.forEach((sv) => sv.stop(true)) };
}

describe.skipIf(!CHROME || !HAS_TPL_DEPS)("S9b.1 served export in real Chromium (CDP)", () => {
  test("a13 export: A13 button / link / hover / press / focus ring; own colours win; legacy export unchanged", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s9b1x-"));
    const shots = process.env.S9B1_SHOTS; // evidence run only: PNGs of the served export
    const { serve, stopAll } = servers();
    try {
      const a13Url = serve(buildVite(dir, "a13"), Number(process.env.S9B1_PORT ?? 0));
      const legacyUrl = serve(buildVite(dir, "legacy"));
      const staticUrl = serve(dir);
      const shotDir = (n: string) => (shots ? (mkdirSync(join(shots, n), { recursive: true }), join(shots, n)) : undefined);
      const res = await withChrome(async (open) => ({
        a13: await scenario(await open(`${a13Url}/`), shotDir("a13-export")),
        legacy: await scenario(await open(`${legacyUrl}/`), shotDir("legacy-export")),
        a13Static: await scenario(await open(`${staticUrl}/a13.static.html`), shotDir("a13-static")),
        legacyStatic: await scenario(await open(`${staticUrl}/legacy.static.html`), shotDir("legacy-static")),
      }));
      if (shots) writeFileSync(join(shots, "computed.json"), JSON.stringify(res, null, 2));
      const a = res.a13;
      expect(a.hoverMedia).toBe(true);
      // ---- A13 export ----
      expect(a.base["A13 button"]).toMatchObject({ tag: "button", bg: A13.bg, color: A13.white });
      expect(a.base["A13 link"]).toMatchObject({ tag: "a", color: A13.bg, deco: "underline" });
      expect(a["hover:A13 button"]).toMatchObject({ bg: A13.hover, opacity: "1" }); // S9b.2 ruling (a): opaque hover
      expect(a["hover:A13 link"]).toMatchObject({ color: A13.hover, deco: "underline" });
      expect(a["active:A13 button"].bg).toBe(A13.active);
      for (const l of ["A13 button", "A13 link"]) {
        expect(a[`focus:${l}`]).toMatchObject({ focused: true, focusVisible: true, outlineStyle: "solid", outlineColor: A13.bg, outlineWidth: "2px", outlineOffset: "2px" });
      }
      // own stored colours win (base and hover)
      expect(a.base["Own button"]).toMatchObject({ bg: "rgb(220, 38, 38)", color: A13.white });
      expect(a["hover:Own button"].bg).toBe("rgb(220, 38, 38)");
      expect(a.base["Own link"].color).toBe("rgb(22, 163, 74)");
      expect(a["hover:Own link"].color).toBe("rgb(22, 163, 74)");
      // the Vite export now matches the compile() render of the same A13 doc (base / hover / press / focus)
      const st = res.a13Static;
      expect(st.base["A13 button"]).toMatchObject({ bg: A13.bg, color: A13.white });
      expect(st.base["A13 link"]).toMatchObject({ color: A13.bg, deco: "underline" });
      expect(st["hover:A13 button"].bg).toBe(A13.hover);
      expect(st["hover:A13 link"].color).toBe(A13.hover);
      expect(st["active:A13 button"].bg).toBe(A13.active);
      // (compile()'s action-less button is a non-focusable span: only its link takes keyboard focus)
      expect(st["focus:A13 link"]).toMatchObject({ focused: true, outlineColor: A13.bg, outlineWidth: "2px", outlineOffset: "2px" });
      // ---- legacy: the export is what a291af5 shipped (template shadcn colours), compile() keeps #0ea5e9 / #0284c7 ----
      const l = res.legacy;
      expect(l.base["A13 button"]).toMatchObject({ bg: LEGACY_EXPORT.bg, color: LEGACY_EXPORT.fg });
      expect(l.base["A13 link"].color).toBe(LEGACY_EXPORT.bg);
      expect(l.base["Own button"].bg).toBe("rgb(220, 38, 38)");
      expect(l.base["Own link"].color).toBe("rgb(22, 163, 74)");
      // …and the rest of the a291af5 export behaviour Designer saw: no underline, hover stays, template --ring focus
      expect(l.base["A13 link"].deco).toBe("none");
      expect(l["hover:A13 button"]).toMatchObject({ bg: LEGACY_EXPORT.bg, opacity: "0.9" }); // template hover:opacity-90 kept
      expect(l["hover:A13 link"].color).toBe(LEGACY_EXPORT.bg);
      expect(l["focus:A13 button"]).toMatchObject({ focused: true, outlineColor: "rgb(0, 119, 194)", outlineWidth: "2px", outlineOffset: "0px" });
      const ls = res.legacyStatic;
      expect(ls.base["A13 button"].bg).toBe("rgb(14, 165, 233)"); // #0ea5e9
      expect(ls.base["A13 link"].color).toBe("rgb(2, 132, 199)"); // #0284c7
      expect(JSON.stringify(l)).not.toContain(A13.bg);
    } finally {
      stopAll();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300000);
});

/* ---------------- S9b.2 (Designer M2): the dark A13 values follow the page, not the OS ---------------- */
const DARK_OS: Media = [{ name: "prefers-color-scheme", value: "dark" }];
const LIGHT_OS: Media = [{ name: "prefers-color-scheme", value: "light" }];
const DARK = { bg: "rgb(56, 189, 248)", fg: "rgb(15, 23, 42)", hover: "rgb(125, 211, 252)", active: "rgb(186, 230, 253)" };
const RING = { outlineStyle: "solid", outlineWidth: "2px", outlineOffset: "2px" };

describe.skipIf(!CHROME || !HAS_TPL_DEPS)("S9b.2 dark scoping in real Chromium (served export + compile())", () => {
  test("white page under a dark OS keeps the light A13 values; a dark page gets the dark ones; see-through follows the body", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s9b2x-"));
    const shots = process.env.S9B1_SHOTS;
    const { serve, stopAll } = servers();
    try {
      const site = serve(buildVite(dir, "a13-dark", ["a13-dark.day", "a13-dark.night", "a13-dark.clear"]), Number(process.env.S9B2_PORT ?? 0));
      const st = serve(dir);
      const shotDir = (n: string) => (shots ? (mkdirSync(join(shots, n), { recursive: true }), join(shots, n)) : undefined);
      const r = await withChrome(async (open) => ({
        dayDarkOs: await scenario(await open(`${site}/`, DARK_OS), shotDir("s9b2-export-day-dark-os")),
        nightLightOs: await scenario(await open(`${site}/night`, LIGHT_OS), shotDir("s9b2-export-night-light-os")),
        nightDarkOs: await scenario(await open(`${site}/night`, DARK_OS), shotDir("s9b2-export-night-dark-os")),
        clearDarkOs: await scenario(await open(`${site}/clear`, DARK_OS), shotDir("s9b2-export-clear-dark-os")),
        clearLightOs: await scenario(await open(`${site}/clear`, LIGHT_OS), shotDir("s9b2-export-clear-light-os")),
        staticDayDarkOs: await scenario(await open(`${st}/a13-dark.day.static.html`, DARK_OS), shotDir("s9b2-static-day-dark-os")),
        staticNight: await scenario(await open(`${st}/a13-dark.night.static.html`, LIGHT_OS), shotDir("s9b2-static-night")),
        staticClearDarkOs: await scenario(await open(`${st}/a13-dark.clear.static.html`, DARK_OS), shotDir("s9b2-static-clear-dark-os")),
      }));
      if (shots) writeFileSync(join(shots, "s9b2-computed.json"), JSON.stringify(r, null, 2));
      const light = (x: any, focusButton = true) => {
        expect(x.base["A13 button"]).toMatchObject({ bg: A13.bg, color: A13.white });
        expect(x.base["A13 link"]).toMatchObject({ color: A13.bg, deco: "underline" });
        expect(x["hover:A13 button"].bg).toBe(A13.hover);
        expect(x["hover:A13 link"].color).toBe(A13.hover);
        expect(x["active:A13 button"].bg).toBe(A13.active);
        expect(x["focus:A13 link"]).toMatchObject({ focused: true, outlineColor: A13.bg, ...RING });
        if (focusButton) expect(x["focus:A13 button"]).toMatchObject({ focused: true, outlineColor: A13.bg, ...RING });
      };
      const dark = (x: any, focusButton = true) => {
        expect(x.base["A13 button"]).toMatchObject({ bg: DARK.bg, color: DARK.fg });
        expect(x.base["A13 link"]).toMatchObject({ color: DARK.bg, deco: "underline" });
        expect(x["hover:A13 button"].bg).toBe(DARK.hover);
        expect(x["hover:A13 link"].color).toBe(DARK.hover);
        expect(x["active:A13 button"].bg).toBe(DARK.active); // ruling (b): a press differs from hover
        expect(x["focus:A13 link"]).toMatchObject({ focused: true, outlineColor: DARK.bg, ...RING });
        if (focusButton) expect(x["focus:A13 button"]).toMatchObject({ focused: true, outlineColor: DARK.bg, ...RING });
        // own colours still win on a dark page
        expect(x.base["Own button"].bg).toBe("rgb(220, 38, 38)");
        expect(x.base["Own link"].color).toBe("rgb(22, 163, 74)");
        expect(x["hover:Own link"].color).toBe("rgb(22, 163, 74)");
      };
      // Designer M2: a white .t-page under a dark OS — the OS is dark (html.dark, dark body) but the page is white
      const d = r.dayDarkOs;
      expect(d.base["A13 link"].htmlClass).toContain("dark");
      expect(d.base["A13 link"].pageBg).toBe(A13.white);
      light(d);
      expect(d["hover:A13 button"].opacity).toBe("1"); // ruling (a)
      // a truly dark page: dark values whatever the OS says
      expect(r.nightLightOs.base["A13 link"].pageBg).toBe("rgb(15, 23, 42)");
      dark(r.nightLightOs);
      dark(r.nightDarkOs);
      expect(r.nightDarkOs["hover:A13 button"].opacity).toBe("1");
      // a see-through page shows the body: dark only when the body is (dark OS, darkMode auto)
      expect(r.clearDarkOs.base["A13 link"]).toMatchObject({ pageBg: "rgba(0, 0, 0, 0)", bodyBg: "rgb(15, 23, 42)" });
      dark(r.clearDarkOs);
      expect(r.clearLightOs.base["A13 link"].bodyBg).toBe(A13.white);
      light(r.clearLightOs);
      // compile(): the same rule (no OS setting at all); its action-less button is a span (no keyboard focus)
      light(r.staticDayDarkOs, false);
      dark(r.staticNight, false);
      light(r.staticClearDarkOs, false);
    } finally {
      stopAll();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300000);
});

/* ---------------- S9c (FOLLOWUPS 11 (i)): the nearest solid surface decides, not only the page ---------------- */
const S9C_LABELS = ["A13 button", "A13 link", "Own button", "Own link", "Card button", "Card link", "Inner link", "Page link"];
const S9C_ACT = ["A13 button", "A13 link", "Card button", "Card link", "Inner link", "Page link"];

describe.skipIf(!CHROME || !HAS_TPL_DEPS)("S9c section scoping in real Chromium (served export + compile())", () => {
  test("dark section on a white page → dark values; white card inside → light again; own colours win", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s9cx-"));
    const shots = process.env.S9B1_SHOTS;
    const { serve, stopAll } = servers();
    try {
      const site = serve(buildVite(dir, "a13-sections"), Number(process.env.S9C_PORT ?? 0));
      const st = serve(dir);
      const shotDir = (n: string) => (shots ? (mkdirSync(join(shots, n), { recursive: true }), join(shots, n)) : undefined);
      const r = await withChrome(async (open) => ({
        exportLightOs: await scenario(await open(`${site}/`, LIGHT_OS), shotDir("s9c-export-light-os"), S9C_LABELS, S9C_ACT),
        exportDarkOs: await scenario(await open(`${site}/`, DARK_OS), shotDir("s9c-export-dark-os"), S9C_LABELS, S9C_ACT),
        static: await scenario(await open(`${st}/a13-sections.static.html`, LIGHT_OS), shotDir("s9c-static"), S9C_LABELS, S9C_ACT),
      }));
      if (shots) writeFileSync(join(shots, "s9c-computed.json"), JSON.stringify(r, null, 2));
      const LIGHT = { bg: A13.bg, fg: A13.white, hover: A13.hover, active: A13.active };
      const tone = (x: any, button: string, link: string, v: typeof LIGHT, focusButton: boolean) => {
        if (button) {
          expect(x.base[button]).toMatchObject({ bg: v.bg, color: v.fg });
          expect(x[`hover:${button}`]).toMatchObject({ bg: v.hover, opacity: "1" });
          expect(x[`active:${button}`].bg).toBe(v.active);
          if (focusButton) expect(x[`focus:${button}`]).toMatchObject({ focused: true, focusVisible: true, outlineColor: v.bg, ...RING });
        }
        expect(x.base[link]).toMatchObject({ color: v.bg, deco: "underline" });
        expect(x[`hover:${link}`].color).toBe(v.hover);
        expect(x[`focus:${link}`]).toMatchObject({ focused: true, focusVisible: true, outlineColor: v.bg, ...RING });
      };
      for (const [k, x] of Object.entries(r)) {
        const fb = k !== "static"; // compile()'s action-less button is a non-focusable span
        expect(x.base["A13 link"].pageBg, k).toBe(A13.white);
        tone(x, "A13 button", "A13 link", DARK, fb); // (a) dark section (#0f172a) on a white page
        tone(x, "Card button", "Card link", LIGHT, fb); // (b) white card inside it: light again
        tone(x, "", "Inner link", DARK, fb); // #1e293b box inside the dark section: still dark
        tone(x, "", "Page link", LIGHT, fb); // outside the section: the page's light values
        expect(x.base["Own button"].bg).toBe("rgb(220, 38, 38)"); // own colours still win
        expect(x["hover:Own button"].bg).toBe("rgb(220, 38, 38)");
        expect(x.base["Own link"].color).toBe("rgb(22, 163, 74)");
        expect(x["hover:Own link"].color).toBe("rgb(22, 163, 74)");
      }
    } finally {
      stopAll();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300000);
});

/* ---------------- S9d: translucent / gradient surfaces; mid-grey link + ring ink ---------------- */
const S9D_LABELS = ["Overlay button", "Overlay link", "Gradient link", "Grey button", "Grey 808080 link", "Grey 6b7280 link", "Grey 7a7a7a link", "Page link"];

describe.skipIf(!CHROME || !HAS_TPL_DEPS)("S9d surfaces in real Chromium (served export + compile())", () => {
  test("rgba overlay and dark gradient → dark values; mid-grey links / rings take the ink; button fills unchanged", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s9dx-"));
    const shots = process.env.S9B1_SHOTS;
    const { serve, stopAll } = servers();
    try {
      const site = serve(buildVite(dir, "a13-surfaces"), Number(process.env.S9D_PORT ?? 0));
      const st = serve(dir);
      const shotDir = (n: string) => (shots ? (mkdirSync(join(shots, n), { recursive: true }), join(shots, n)) : undefined);
      const r = await withChrome(async (open) => ({
        exportLightOs: await scenario(await open(`${site}/`, LIGHT_OS), shotDir("s9d-export-light-os"), S9D_LABELS, S9D_LABELS),
        exportDarkOs: await scenario(await open(`${site}/`, DARK_OS), shotDir("s9d-export-dark-os"), S9D_LABELS, S9D_LABELS),
        static: await scenario(await open(`${st}/a13-surfaces.static.html`, LIGHT_OS), shotDir("s9d-static"), S9D_LABELS, S9D_LABELS),
      }));
      if (shots) writeFileSync(join(shots, "s9d-computed.json"), JSON.stringify(r, null, 2));
      const BLACK = "rgb(0, 0, 0)", WHITE = "rgb(255, 255, 255)";
      const link = (x: any, l: string, c: string, hover: string) => {
        expect(x.base[l], l).toMatchObject({ color: c, deco: "underline" });
        expect(x[`hover:${l}`].color, l).toBe(hover);
        expect(x[`focus:${l}`], l).toMatchObject({ focused: true, focusVisible: true, outlineColor: c, ...RING });
      };
      for (const [k, x] of Object.entries(r)) {
        const fb = k !== "static"; // compile()'s action-less button is a non-focusable span
        expect(x.base["Page link"].pageBg, k).toBe(A13.white);
        // (a) rgba(15,23,42,0.9) over white → dark values
        expect(x.base["Overlay button"]).toMatchObject({ bg: DARK.bg, color: DARK.fg });
        expect(x["hover:Overlay button"].bg).toBe(DARK.hover);
        expect(x["active:Overlay button"].bg).toBe(DARK.active);
        if (fb) expect(x["focus:Overlay button"]).toMatchObject({ focused: true, outlineColor: DARK.bg, ...RING });
        link(x, "Overlay link", DARK.bg, DARK.hover);
        // (b) #0f172a → #1e293b gradient → dark values
        link(x, "Gradient link", DARK.bg, DARK.hover);
        // (c) mid-grey: link + ring take the ink, still underlined; the button fill stays the tone's
        link(x, "Grey 808080 link", BLACK, BLACK);
        link(x, "Grey 7a7a7a link", BLACK, BLACK);
        link(x, "Grey 6b7280 link", WHITE, WHITE);
        expect(x.base["Grey button"]).toMatchObject({ bg: DARK.bg, color: DARK.fg });
        if (fb) expect(x["focus:Grey button"]).toMatchObject({ focused: true, outlineColor: BLACK, ...RING });
        // outside: the page's light values
        link(x, "Page link", A13.bg, A13.hover);
      }
    } finally {
      stopAll();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300000);
});
