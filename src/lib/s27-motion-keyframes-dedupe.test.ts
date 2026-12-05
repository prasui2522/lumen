// S27 (FOLLOWUPS, the S23 Low): a multi-page Vite `site.css` writes the entrance `@keyframes wb-in-*` and the led border's
// `@property --wb-angle` + `@keyframes wb-led` once. The Rust side (`compiler_s27_tests.rs`) pins the bytes; this file pins
// that dropping the repeats changes nothing a visitor sees: the Vite export built with the OLD per-page site.css and with
// the NEW one gives identical computed styles AND identical running animations (names, keyframes) on three pages, at rest,
// on hover, on keyboard focus, on a phone width, with prefers-reduced-motion emulated and with forced-colors emulated.
// Needs headless Chromium and the template's node_modules (a missing browser fails the full gate unless WB_ALLOW_NO_CHROME=1).
import { describe, expect, test } from "bun:test";
import { spawnSync, type ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { CHROME, Cdp, sleep, stopChrome } from "./cdp-kit.test";

const ROOT = join(import.meta.dir, "..", "..");
const FX = join(ROOT, "src-tauri", "src", "fixtures", "s27");
const TPL = join(ROOT, "export-templates", "vite-react");
const BEFORE = readFileSync(join(FX, "s27-multipage.site.before.css"), "utf8");
const AFTER = readFileSync(join(FX, "s27-multipage.site.css"), "utf8");
const SITE = readFileSync(join(FX, "s27-multipage.site.json"), "utf8");
const KINDS = readFileSync(join(FX, "s27-multipage.kinds.css"), "utf8");

const KEYFRAMES = [
  "@keyframes wb-in-fade{",
  "@keyframes wb-in-slideUp{",
  "@keyframes wb-in-slideDown{",
  "@keyframes wb-in-slideLeft{",
  "@keyframes wb-in-slideRight{",
  "@keyframes wb-in-scaleIn{",
  "@keyframes wb-led{",
  "@property --wb-angle{",
];
const count = (s: string, n: string) => s.split(n).length - 1;

describe("S27 site.css: motion keyframes are written once (golden bytes)", () => {
  test("every keyframes rule appears exactly once in the new golden and at least once in the old one", () => {
    for (const r of KEYFRAMES) {
      expect({ r, n: count(AFTER, r) }).toEqual({ r, n: 1 });
      expect(count(BEFORE, r)).toBeGreaterThanOrEqual(1);
    }
    expect(count(BEFORE, KEYFRAMES[0])).toBe(3);
    expect(count(BEFORE, KEYFRAMES[1])).toBe(3);
    expect(count(BEFORE, KEYFRAMES[6])).toBe(3);
  });
  test("byte saving on the 3-page fixture", () => {
    expect(Buffer.byteLength(BEFORE)).toBe(7947);
    expect(Buffer.byteLength(AFTER)).toBe(7303);
    expect(Buffer.byteLength(BEFORE) - Buffer.byteLength(AFTER)).toBe(644);
  });
});

const HAS_TPL_DEPS = existsSync(join(TPL, "node_modules", ".bin", "vite"));
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

const PROPS = ["animation-name", "animation-duration", "animation-timing-function", "animation-delay", "animation-fill-mode",
  "animation-iteration-count", "animation-timeline", "opacity", "transform", "background-color", "color", "font-size",
  "outline-style", "box-shadow", "transition-duration"];
/** Probes per page: [label, selector, focusable]. Every node with an entrance preset or the led border, plus a button for hover/focus. */
const PAGES: { path: string; probes: [string, string, boolean][] }[] = [
  { path: "/", probes: [["h1-fade", '[data-wb-id="h1"]', false], ["c1a-slideUp-led", '[data-wb-id="c1a"]', false], ["c1b-slideRight", '[data-wb-id="c1b"]', false],
      ["bp1-scaleIn", '[data-wb-id="bp1"]', false], ["btn", '[data-wb-id="b1"]', true]] },
  { path: "/two", probes: [["c2a-fade", '[data-wb-id="c2a"]', false], ["sa2t-slideUp-led", '[data-wb-id="sa2t"]', false], ["b2-slideDown-view", '[data-wb-id="b2"]', true],
      ["bp2-slideLeft", '[data-wb-id="bp2"]', false]] },
  { path: "/three", probes: [["c3a-fade", '[data-wb-id="c3a"]', false], ["c3b-slideUp-led", '[data-wb-id="c3b"]', false], ["b3-slideDown", '[data-wb-id="b3"]', true]] },
];

/** Computed style + the ::after of the led probes + every running animation of the element (name, keyframes). */
const readExpr = (probes: [string, string, boolean][]) => `(()=>{const props=${JSON.stringify(PROPS)};const out={};
 for(const [label,sel] of ${JSON.stringify(probes)}){const el=document.querySelector(sel);if(!el){out[label]=null;continue;}
 const c=getComputedStyle(el);const o={focusVisible:el.matches(':focus-visible')};for(const p of props)o[p]=c.getPropertyValue(p);
 const a=getComputedStyle(el,'::after');o.afterAnimationName=a.getPropertyValue('animation-name');o.afterContent=a.getPropertyValue('content');
 const kf=(n)=>{let t=null;for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch{continue}for(const r of rs){if(r.type===7&&r.name===n)t=r.cssText}}return t};
 o.kfText=kf(c.getPropertyValue('animation-name'));o.ledKf=kf('wb-led');
 o.anims=document.getAnimations().filter((x)=>x.effect&&x.effect.target===el&&!(x.effect.pseudoElement)).map((x)=>({name:x.animationName,
   keyframes:x.effect.getKeyframes().map((k)=>({offset:k.offset,opacity:k.opacity??null,transform:k.transform??null}))}));
 o.afterAnims=document.getAnimations().filter((x)=>x.effect&&x.effect.target===el&&x.effect.pseudoElement).map((x)=>({name:x.animationName,
   keyframes:x.effect.getKeyframes().map((k)=>Object.keys(k).sort().join(','))}));
 out[label]=o;}return out;})()`;

/** How many rules of each name the loaded stylesheets hold (S27: one copy each; not compared old vs new). */
const COUNTS = `(()=>{const n={};for(const sh of document.styleSheets){let rs;try{rs=sh.cssRules}catch{continue}for(const r of rs){
 const k=r.type===7?'@keyframes '+r.name:(r.constructor.name==='CSSPropertyRule'?'@property '+r.name:null);if(k)n[k]=(n[k]||0)+1;}}return n;})()`;

async function launch(): Promise<{ cdp: Cdp; proc: ChildProcess; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "s27c-"));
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
  out.__counts = await c.eval(COUNTS);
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

describe.skipIf(!CHROME || !HAS_TPL_DEPS)("S27 parity in real Chromium (CDP): Vite export with the old per-page motion keyframes vs the new once-only ones", () => {
  test("computed styles and running animations are identical on 3 pages: rest, hover, keyboard focus, phone, reduced-motion, forced-colors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "s27-"));
    const servers: ReturnType<typeof Bun.serve>[] = [];
    let chrome: Awaited<ReturnType<typeof launch>> | null = null;
    try {
      const app = join(dir, "vite");
      cpSync(TPL, app, { recursive: true, filter: (s) => !/[\\/](node_modules|dist)$/.test(s) });
      symlinkSync(join(TPL, "node_modules"), join(app, "node_modules"));
      cpSync(join(FX, "s27-multipage.site.json"), join(app, "src", "data", "site.json"));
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
      const before = res.before;
      for (const page of PAGES) for (const k of ["before", "after"] as const) res[k][page.path] = await scenario(chrome.cdp, url[k], page);
      for (const page of PAGES) {
        const b = res.before[page.path], a = res.after[page.path];
        expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
        for (const k of Object.keys(b).filter((x) => x !== "__counts")) expect({ page: page.path, k, v: a[k] }).toEqual({ page: page.path, k, v: b[k] });
      }
      // the comparison is not vacuous: the keyframes the later pages no longer carry are still found, and do something
      const r = res.after;
      const home = r["/"], two = r["/two"], three = r["/three"];
      expect(home.rest["h1-fade"]["animation-name"]).toBe("wb-in-fade");
      expect(three.rest["c3a-fade"]["animation-name"]).toBe("wb-in-fade"); // keyframes written once, on page one
      expect(two.rest["c2a-fade"]["animation-name"]).toBe("wb-in-fade");
      expect(home.rest["h1-fade"]["animation-duration"]).toBe("0.3s");
      expect(three.rest["c3b-slideUp-led"]["animation-name"]).toBe("wb-in-slideUp");
      expect(three.rest["b3-slideDown"]["animation-name"]).toBe("wb-in-slideDown"); // keyframes written once, on page two
      expect(two.rest["b2-slideDown-view"]["animation-name"]).toBe("wb-in-slideDown");
      // each page resolves its animation to the keyframes of the single copy (opacity 0 -> 1), and the stylesheet holds one rule per name
      for (const [p, label, name] of [[home, "h1-fade", "wb-in-fade"], [two, "c2a-fade", "wb-in-fade"], [three, "c3a-fade", "wb-in-fade"],
        [three, "c3b-slideUp-led", "wb-in-slideUp"], [three, "b3-slideDown", "wb-in-slideDown"]] as const) {
        expect({ label, kf: p.rest[label].kfText }).toEqual({ label, kf: expect.stringContaining(`@keyframes ${name}`) });
        expect(p.rest[label].kfText).toContain("opacity: 0");
      }
      expect(three.rest["b3-slideDown"].kfText).toContain("translateY(-24px)");
      for (const page of [home, two, three]) {
        for (const k of ["@keyframes wb-in-fade", "@keyframes wb-in-slideUp", "@keyframes wb-in-slideDown", "@keyframes wb-in-slideLeft", "@keyframes wb-in-slideRight", "@keyframes wb-in-scaleIn", "@keyframes wb-led", "@property --wb-angle"]) {
          expect({ k, n: page.__counts[k] }).toEqual({ k, n: 1 });
        }
      }
      // (the old copies are byte-identical, so Vite's CSS minifier already merges them in both builds: the per-page counts are asserted on the golden bytes above)
      expect(home.rest["c1a-slideUp-led"].ledKf).toContain("--wb-angle");
      // led border
      expect(home.rest["c1a-slideUp-led"].afterAnimationName).toBe(before["/"].rest["c1a-slideUp-led"].afterAnimationName);
      // reduced-motion: the rule written with the per-page nodes still kills every entrance animation, on all three pages
      for (const [p, labels] of [[home, ["h1-fade", "c1a-slideUp-led", "c1b-slideRight", "bp1-scaleIn"]], [two, ["c2a-fade", "sa2t-slideUp-led", "bp2-slideLeft"]],
        [three, ["c3a-fade", "c3b-slideUp-led", "b3-slideDown"]]] as const) {
        for (const l of labels) {
          expect({ l, n: p.reduced[l]["animation-name"] }).toEqual({ l, n: "none" });
          expect(p.reduced[l].anims).toEqual([]);
        }
      }
      expect(home.forcedMatches).toBe(true);
      expect(three.forced["c3a-fade"]["animation-name"]).toBe("wb-in-fade"); // forced-colors does not touch motion
    } finally {
      for (const s of servers) s.stop(true);
      if (chrome) { chrome.cdp.close(); await stopChrome(chrome.proc, chrome.dir); }
      rmSync(dir, { recursive: true, force: true });
    }
  }, 400000);
});
