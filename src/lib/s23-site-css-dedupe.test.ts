// S23 (FOLLOWUPS 93.3): a multi-page Vite `site.css` writes the per-type shared rules (state, @keyframes,
// reduced-motion, forced-colors) once. The Rust side (`compiler_s23_tests.rs`) pins the bytes; this file pins that
// dropping the repeats changes nothing a visitor sees: the Vite export built with the OLD per-page site.css and with
// the NEW one gives identical computed styles on three pages, at rest, on hover, on keyboard focus, on a phone width,
// with prefers-reduced-motion emulated and with forced-colors emulated. Needs headless Chromium and the template's
// node_modules (the same gates as a1fix-vite-fx.test.ts: a missing browser fails the full gate unless WB_ALLOW_NO_CHROME=1).
import { describe, expect, test } from "bun:test";
import { spawnSync, type ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { CHROME, Cdp, sleep, stopChrome } from "./cdp-kit.test";

const ROOT = join(import.meta.dir, "..", "..");
const FX = join(ROOT, "src-tauri", "src", "fixtures", "s23");
const TPL = join(ROOT, "export-templates", "vite-react");
const BEFORE = readFileSync(join(FX, "s23-multipage.site.before.css"), "utf8");
const AFTER = readFileSync(join(FX, "s23-multipage.site.css"), "utf8");
const SITE = readFileSync(join(FX, "s23-multipage.site.json"), "utf8");
const KINDS = readFileSync(join(FX, "s23-multipage.kinds.css"), "utf8");

const SHARED = [
  ".t-switch input:focus-visible+.sw-track{outline:2px solid #0077c2;outline-offset:2px}",
  "@media (prefers-reduced-motion:reduce){.t-switch .sw-track,.t-switch .sw-thumb{transition:none}}",
  "@keyframes t-spin{to{transform:rotate(360deg)}}",
  "@media (prefers-reduced-motion:reduce){.t-spinner svg{animation:none}}",
  ".t-scrollArea:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
  ".t-checkbox input:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
  "@media (forced-colors:active){.t-checkbox input,.t-checkbox input:checked{-webkit-appearance:auto;appearance:auto;background-image:none}}",
  ".t-tablewrap:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
  ".t-carousel:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
  "@media (forced-colors:active){.t-switch .sw-track,.t-switch .sw-thumb{forced-color-adjust:none}",
];
const count = (s: string, n: string) => s.split(n).length - 1;

describe("S23 site.css: shared type rules are written once (golden bytes)", () => {
  test("every shared rule appears exactly once in the new golden and repeats in the old one", () => {
    for (const r of SHARED) {
      expect({ r, n: count(AFTER, r) }).toEqual({ r, n: 1 });
      expect(count(BEFORE, r)).toBeGreaterThanOrEqual(1);
    }
    expect(count(BEFORE, SHARED[0])).toBe(3);
    expect(count(BEFORE, SHARED[2])).toBe(2);
  });
  test("byte saving on the 3-page fixture", () => {
    expect(Buffer.byteLength(BEFORE)).toBe(6155);
    expect(Buffer.byteLength(AFTER)).toBe(4346);
    expect(Buffer.byteLength(AFTER)).toBeLessThan(Buffer.byteLength(BEFORE) * 0.75);
  });
});

const HAS_TPL_DEPS = existsSync(join(TPL, "node_modules", ".bin", "vite"));
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

const PROPS = ["outline-style", "outline-width", "outline-color", "outline-offset", "transition-duration", "transition-property",
  "animation-name", "animation-duration", "background-color", "border-top-color", "color", "transform", "box-shadow",
  "appearance", "forced-color-adjust", "background-image", "font-size", "opacity"];
/** Probes per page: [label, selector, focusable]. The selectors are the shared `.t-x` rules' own targets plus the page-scoped hooks. */
const PAGES: { path: string; probes: [string, string, boolean][] }[] = [
  { path: "/", probes: [["carousel", ".t-carousel", true], ["sw-track", ".t-switch .sw-track", false], ["sw-input", ".t-switch input", true],
      ["sw-thumb", ".t-switch .sw-thumb", false], ["spinner", ".t-spinner svg", false], ["btn", '[data-wb-id="b1"]', true],
      ["heading", '[data-wb-id="h1"]', false], ["bp-text", '[data-wb-id="bp1"]', false]] },
  { path: "/two", probes: [["carousel", ".t-carousel", true], ["sw-track", ".t-switch .sw-track", false], ["sw-input", ".t-switch input", true],
      ["cb-input", ".t-checkbox input", true], ["scroll", ".t-scrollArea", true], ["btn", '[data-wb-id="b2"]', true], ["bp-text", '[data-wb-id="bp2"]', false]] },
  { path: "/three", probes: [["spinner", ".t-spinner svg", false], ["cb-input", ".t-checkbox input", true], ["table", ".t-tablewrap", true],
      ["carousel", ".t-carousel", true], ["sw-track", ".t-switch .sw-track", false], ["sw-input", ".t-switch input", true], ["btn", '[data-wb-id="b3"]', true]] },
];

const readExpr = (probes: [string, string, boolean][]) => `(()=>{const props=${JSON.stringify(PROPS)};const out={};
 for(const [label,sel] of ${JSON.stringify(probes)}){const el=document.querySelector(sel);if(!el){out[label]=null;continue;}
 const c=getComputedStyle(el);const o={focusVisible:el.matches(':focus-visible')};for(const p of props)o[p]=c.getPropertyValue(p);
 if(o['animation-name']!=='none'&&label==='spinner')o.transform='(rotating: time-dependent)';out[label]=o;}return out;})()`;

async function launch(): Promise<{ cdp: Cdp; proc: ChildProcess; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "s23c-"));
  const proc = spawn(CHROME!, ["--no-sandbox", "--disable-gpu", "--headless", "--remote-debugging-port=0",
    // headless has no pointer device -> (hover:none); declare a mouse like a desktop machine
    "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
    `--user-data-dir=${join(dir, "profile")}`, "--window-size=1280,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const base = await new Promise<string>((res, rej) => {
    const t = setTimeout(() => rej(new Error("chrome did not start")), 20000);
    let buf = "";
    proc.stderr!.on("data", (c) => {
      buf += String(c);
      const m = /DevTools listening on ws:\/\/([\d.]+:\d+)\//.exec(buf);
      if (m) { clearTimeout(t); res(m[1]); }
    });
  });
  const list = (await (await fetch(`http://${base}/json/list`)).json()) as any[];
  const cdp = await Cdp.connect(list.find((x) => x.type === "page").webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  return { cdp, proc, dir };
}

const mouse = (c: Cdp, type: string, x: number, y: number) =>
  c.send("Input.dispatchMouseEvent", { type, x, y, button: "none", clickCount: 0 });
const key = async (c: Cdp, k: string) => {
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: 9 });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: 9 });
};

/** All snapshots of one page: rest, hover, keyboard focus per focusable probe, phone width, reduced-motion, forced-colors. */
async function scenario(c: Cdp, base: string, page: (typeof PAGES)[number]) {
  const out: Record<string, any> = {};
  const READ = readExpr(page.probes);
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await c.send("Emulation.setEmulatedMedia", { features: [] });
  await c.send("Page.navigate", { url: base + page.path });
  for (let i = 0; i < 200; i++) {
    if (await c.eval(`document.readyState==='complete' && !!document.querySelector('[data-wb-id]')`).catch(() => false)) break;
    await sleep(100);
  }
  await sleep(700); // the 300 ms entrance animation is done
  await mouse(c, "mouseMoved", 1270, 890);
  await sleep(300);
  out.rest = await c.eval(READ);
  // hover over every probe that can be hovered
  for (const [label, sel] of page.probes) {
    const p = await c.eval(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();return {x:Math.round(r.x+Math.min(r.width/2,40)),y:Math.round(r.y+r.height/2)}})()`);
    if (!p) continue;
    await mouse(c, "mouseMoved", p.x, p.y);
    await sleep(350);
    out[`hover:${label}`] = (await c.eval(READ))[label];
  }
  await mouse(c, "mouseMoved", 1270, 890);
  // keyboard focus (focus-visible) on every focusable probe: a Tab key first puts Chromium in keyboard modality
  await key(c, "Tab");
  for (const [label, sel, focusable] of page.probes) {
    if (!focusable) continue;
    await c.eval(`document.querySelector(${JSON.stringify(sel)}).focus()`);
    await sleep(250);
    out[`focus:${label}`] = (await c.eval(READ))[label];
    await c.eval(`document.activeElement&&document.activeElement.blur()`);
  }
  await c.send("Emulation.setDeviceMetricsOverride", { width: 600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  out.phone = await c.eval(READ);
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await sleep(700); // leaving no-preference restarts nothing, but entering it again below does: let the 300 ms entrance finish
  out.reduced = await c.eval(READ);
  const b = await c.eval(`(()=>{const el=document.querySelector('[data-wb-id^="b"]');if(!el)return null;const r=el.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  if (b) { await mouse(c, "mouseMoved", b.x, b.y); await sleep(300); out.reducedHover = await c.eval(READ); await mouse(c, "mouseMoved", 1270, 890); }
  await c.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await sleep(800); // the entrance animation restarts when reduced-motion is switched off
  out.forced = await c.eval(READ);
  out.forcedMatches = await c.eval(`matchMedia('(forced-colors: active)').matches`);
  await key(c, "Tab");
  for (const [label, sel, focusable] of page.probes) {
    if (!focusable) continue;
    await c.eval(`document.querySelector(${JSON.stringify(sel)}).focus()`);
    await sleep(250);
    out[`forcedFocus:${label}`] = (await c.eval(READ))[label];
    await c.eval(`document.activeElement&&document.activeElement.blur()`);
  }
  await c.send("Emulation.setEmulatedMedia", { features: [] });
  return out;
}

function buildVite(app: string, siteCss: string, outDir: string) {
  writeFileSync(join(app, "src", "styles", "site.css"), siteCss);
  const r = spawnSync(join(app, "node_modules", ".bin", "vite"), ["build", "--logLevel", "error", "--outDir", outDir, "--emptyOutDir"], { cwd: app, encoding: "utf8", timeout: 180000 });
  if (r.status !== 0) throw new Error(`vite build failed: ${r.stderr}`);
}

describe.skipIf(!CHROME || !HAS_TPL_DEPS)("S23 parity in real Chromium (CDP): Vite export with the old per-page site.css vs the new once-only one", () => {
  test("computed styles are identical on 3 pages: rest, hover, keyboard focus, phone, reduced-motion, forced-colors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s23-"));
    const servers: ReturnType<typeof Bun.serve>[] = [];
    let chrome: Awaited<ReturnType<typeof launch>> | null = null;
    try {
      const app = join(dir, "vite");
      cpSync(TPL, app, { recursive: true, filter: (s) => !/[\\/](node_modules|dist)$/.test(s) });
      symlinkSync(join(TPL, "node_modules"), join(app, "node_modules"));
      cpSync(join(FX, "s23-multipage.site.json"), join(app, "src", "data", "site.json"));
      mkdirSync(join(app, "src", "styles"), { recursive: true });
      writeFileSync(join(app, "src", "styles", "kinds.css"), KINDS);
      expect(JSON.parse(SITE).pages.length).toBe(3);
      const dists = { before: join(dir, "dist-before"), after: join(dir, "dist-after") };
      buildVite(app, BEFORE, dists.before);
      buildVite(app, AFTER, dists.after);
      const url: Record<string, string> = {};
      for (const k of ["before", "after"] as const) {
        const dist = dists[k];
        const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req: Request) {
          const p = new URL(req.url).pathname;
          const f = p.startsWith("/assets/") || p.includes(".") ? join(dist, p) : join(dist, "index.html");
          return existsSync(f) ? new Response(Bun.file(f), { headers: { "content-type": TYPES[extname(f)] ?? "application/octet-stream" } }) : new Response("", { status: 404 });
        } });
        servers.push(s);
        url[k] = `http://127.0.0.1:${s.port}`;
      }
      chrome = await launch();
      const res: Record<string, Record<string, any>> = { before: {}, after: {} };
      for (const page of PAGES) for (const k of ["before", "after"] as const) res[k][page.path] = await scenario(chrome.cdp, url[k], page);
      for (const page of PAGES) {
        const b = res.before[page.path], a = res.after[page.path];
        expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
        for (const k of Object.keys(b)) expect({ page: page.path, k, v: a[k] }).toEqual({ page: page.path, k, v: b[k] });
      }
      // the comparison is not vacuous: the shared rules do something on each page
      const r = res.after;
      const home = r["/"], two = r["/two"], three = r["/three"];
      expect(home.rest.spinner["animation-name"]).toBe("t-spin"); // @keyframes t-spin + the svg's animation (kinds.css)
      expect(home.reduced.spinner["animation-name"]).toBe("none"); // reduced-motion rule written once, page one
      expect(three.reduced.spinner["animation-name"]).toBe("none"); // page three has no copy of its own any more
      expect(three.rest.spinner["animation-name"]).toBe("t-spin");
      expect(home.rest.heading["animation-name"]).toBe("wb-in-fade");
      expect(home.reduced.heading["animation-name"]).toBe("none");
      expect(home["focus:carousel"].focusVisible).toBe(true);
      expect(home["focus:carousel"]["outline-style"]).toBe("solid"); // .t-carousel:focus-visible, first written for page one
      expect(three["focus:carousel"]["outline-style"]).toBe("solid"); // same rule, page three
      expect(two["focus:scroll"]["outline-style"]).toBe("solid"); // first used on page two
      expect(two["focus:scroll"]["outline-width"]).toBe("2px");
      expect(three["focus:table"]["outline-style"]).toBe("solid"); // first used on page three
      expect(two["focus:cb-input"]["outline-style"]).toBe("solid");
      expect(three["focus:cb-input"]["outline-style"]).toBe("solid");
      expect(home.reduced["sw-track"]["transition-duration"]).toBe("0s");
      expect(three.reduced["sw-track"]["transition-duration"]).toBe("0s");
      expect(home.rest["sw-track"]["transition-duration"]).not.toBe("0s");
      expect(home.forcedMatches).toBe(true);
      expect(home.forced["sw-track"]["forced-color-adjust"]).toBe("none");
      expect(three.forced["sw-track"]["forced-color-adjust"]).toBe("none");
      expect(two.forced["cb-input"].appearance).toBe("auto");
      expect(three.forced["cb-input"].appearance).toBe("auto");
      expect(home.rest["cb-input"] ?? null).toBeNull();
      expect(home.phone["bp-text"]["font-size"]).toBe("12px");
      expect(two.phone["bp-text"]["font-size"]).toBe("30px");
      expect(two["hover:btn"]["background-color"]).toBe("rgb(56, 189, 248)");
      expect(three["hover:btn"]["background-color"]).toBe("rgb(56, 189, 248)");
      expect(three.reducedHover.btn["background-color"]).toBe("rgb(56, 189, 248)");
    } finally {
      for (const s of servers) s.stop(true);
      if (chrome) { chrome.cdp.close(); await stopChrome(chrome.proc, chrome.dir); }
      rmSync(dir, { recursive: true, force: true });
    }
  }, 400000);
});
