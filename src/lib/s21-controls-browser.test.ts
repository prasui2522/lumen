// S21 #4 (FOLLOWUPS item 13) in REAL headless Chromium: the export's input / select / textarea / button have the
// canvas's font (family, size, weight, line-height, letter-spacing), text colour and placeholder colour.
// The canvas is the real DesignCanvas under the app's Tailwind CSS (preflight inherits control fonts); the export is
// the Rust golden (fixtures/s21/controls.{html,css}) opened as its own page (NOT inside the canvas page, whose
// preflight would hide a missing rule). Env for the Designer shots: S21_SHOTS=<dir> S21_TAG=<before|after>
// S21_FX=<dir with controls.html/css to use instead of the fixtures> S21_NOASSERT=1 (shots only).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PageDocument } from "@/schema";
import { BODY, ENTRY } from "@/lib/a25-kinds.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { CHROME, bootBrowser, closeBrowser, openPage, sleep, type Browser } from "@/lib/cdp-kit.test";

const FX = process.env.S21_FX ?? join(import.meta.dir, "..", "..", "src-tauri", "src", "fixtures", "s21");
const DOC = JSON.parse(readFileSync(join(import.meta.dir, "..", "..", "src-tauri", "src", "fixtures", "s21", "controls.json"), "utf8")) as PageDocument;
const SHOTS = process.env.S21_SHOTS ?? "";
const TAG = process.env.S21_TAG ?? "x";
const NOASSERT = !!process.env.S21_NOASSERT;
let b: Browser | null = null;

beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, BODY, await s14Css());
  if (b.bundleError) throw new Error(b.bundleError);
}, 120000);
afterAll(() => closeBrowser(b));

const PROPS = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "color"] as const;
type Look = Record<string, string>;
const READ = (sel: string, ph: boolean) =>
  `(()=>{const e=${sel};if(!e)return null;const c=getComputedStyle(e);const o={};for(const p of ${JSON.stringify(PROPS)})o[p]=c[p];` +
  (ph ? `o.placeholder=getComputedStyle(e,'::placeholder').color;` : "") +
  `return o})()`;
// [canvas tag, export selector, has a placeholder]. The static export draws a `button` node as `span.t-button`
// (a native `<button>` appears only where a block needs one), so it is read by class there and checked on a real
// `<button>` too (see `native <button>` below).
const KINDS: [string, string, boolean][] = [["input", "input", true], ["select", "select", false], ["textarea", "textarea", true], ["button", ".t-button", false]];

async function canvasLooks(): Promise<Record<string, Look>> {
  const cdp = b!.cdp;
  await openPage(b!, DOC);
  await cdp.eval(`document.querySelector('[data-node-id="root"]')?.scrollIntoView()`);
  const out: Record<string, Look> = {};
  for (const [tag, , ph] of KINDS) {
    out[tag] = await cdp.eval<Look>(READ(`document.querySelector(${JSON.stringify(tag === "button" ? '[data-node-id="go"]' : `[data-node-id="root"] ${tag}`)})`, ph));
  }
  return out;
}

async function shot(name: string, selector: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // the box around the four controls (+16 px), not the whole page
  const clip = await b!.cdp.eval<{ x: number; y: number; width: number; height: number }>(
    `(()=>{const els=[...document.querySelectorAll(${JSON.stringify(selector)})];let x0=1e9,y0=1e9,x1=0,y1=0;
      for(const e of els){const r=e.getBoundingClientRect();x0=Math.min(x0,r.left);y0=Math.min(y0,r.top);x1=Math.max(x1,r.right);y1=Math.max(y1,r.bottom)}
      x0=Math.max(0,x0-16);y0=Math.max(0,y0-16);return {x:x0,y:y0,width:Math.ceil(x1+16-x0),height:Math.ceil(y1+16-y0)}})()`,
  );
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
}

async function exportLooks(width = 1100): Promise<Record<string, Look>> {
  const cdp = b!.cdp;
  const html = readFileSync(join(FX, "controls.html"), "utf8");
  const css = readFileSync(join(FX, "controls.css"), "utf8");
  const page = html.includes("</head>") ? html.replace("</head>", `<style>${css}</style></head>`) : `<style>${css}</style>${html}`;
  writeFileSync(join(b!.dir, "s21-export.html"), page);
  await cdp.send("Page.navigate", { url: "about:blank" });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Page.navigate", { url: "file://" + join(b!.dir, "s21-export.html") });
  await sleep(400);
  const out: Record<string, Look> = {};
  for (const [tag, sel, ph] of KINDS) out[tag] = await cdp.eval<Look>(READ(`document.querySelector('.t-page ${sel}')`, ph));
  out.nativeButton = await cdp.eval<Look>(
    `(()=>{const p=document.querySelector('.t-page');p.insertAdjacentHTML('beforeend','<button id="s21-nb" type="button">x</button>');return null})()`,
  ).then(() => cdp.eval<Look>(READ(`document.getElementById('s21-nb')`, false)));
  await cdp.eval(`document.getElementById('s21-nb')?.remove()`);
  return out;
}

describe.skipIf(!CHROME)("S21 #4: native controls in the export match the canvas", () => {
  test("canvas vs export: font, text colour and placeholder colour of input / select / textarea / button", async () => {
    const canvas = await canvasLooks();
    // shot of the canvas (the page node), then the export
    await b!.cdp.eval(`window.scrollTo(0,0)`);
    await shot(`${TAG}-canvas-desktop.png`, `[data-node-id="root"] input, [data-node-id="root"] select, [data-node-id="root"] textarea, [data-node-id="go"]`);
    const exp = await exportLooks();
    await shot(`${TAG}-export-desktop.png`, `.t-page > *`);
    await exportLooks(390);
    await shot(`${TAG}-export-phone.png`, `.t-page > *`);
    if (NOASSERT) return;
    // the page really has a font that is not the browser's control font
    expect(canvas.input.fontFamily).toContain("Courier New");
    expect(canvas.select.fontFamily).toContain("Courier New");
    for (const [tag] of KINDS) {
      for (const p of PROPS) expect(`${tag}.${p}=${exp[tag][p]}`).toBe(`${tag}.${p}=${canvas[tag][p]}`);
    }
    // a native <button> (Vite export / blocks that need one) takes the page font too
    expect(exp.nativeButton.fontFamily).toBe(canvas.button.fontFamily);
    expect(exp.nativeButton.letterSpacing).toBe(canvas.button.letterSpacing);
    // placeholder colour: the canvas's (currentcolor 50%) on input and textarea
    // S21.1 (Designer L4): text colour at 60% (lowest whole % >= 4.5:1 on white for the default #0f172a, as Chromium paints it)
    const ratio = (c: string) =>
      b!.cdp.eval<number>(`(()=>{const x=document.createElement('canvas').getContext('2d',{willReadFrequently:true});x.fillStyle='#fff';x.fillRect(0,0,1,1);x.fillStyle=${JSON.stringify("__C__")}.replace('__C__',${JSON.stringify(c)});x.fillRect(0,0,1,1);
        const [r,g,b2]=x.getImageData(0,0,1,1).data;const L=v=>{v/=255;return v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4};const l=0.2126*L(r)+0.7152*L(g)+0.0722*L(b2);return 1.05/(l+0.05)})()`);
    const r60 = await ratio("color-mix(in oklab, #0f172a 60%, transparent)");
    const r59 = await ratio("color-mix(in oklab, #0f172a 59%, transparent)");
    if (process.env.S21_RATIO) console.log(`placeholder ratio on white: 60% ${r60.toFixed(3)}, 59% ${r59.toFixed(3)}, export input ${(await ratio(exp.input.placeholder)).toFixed(3)}`);
    expect(r60).toBeGreaterThanOrEqual(4.5);
    expect(r59).toBeLessThan(4.5);
    for (const tag of ["input", "textarea"]) {
      expect(canvas[tag].placeholder).not.toBe("rgb(117, 117, 117)"); // not the UA default grey
      expect(exp[tag].placeholder).toContain("/ 0.6)");
      expect(await ratio(exp[tag].placeholder)).toBeGreaterThanOrEqual(4.5);
      expect(`${tag}.placeholder=${exp[tag].placeholder}`).toBe(`${tag}.placeholder=${canvas[tag].placeholder}`);
    }
  });

  test("the export gives the controls NOTHING but the inherit rules: no height / line-box change (inline-block items stay)", async () => {
    const css = readFileSync(join(import.meta.dir, "..", "..", "src-tauri", "src", "fixtures", "s21", "controls.css"), "utf8");
    const rule = /button,input,select,textarea\{([^}]*)\}/.exec(css)![1];
    expect(rule.split(";").map((d) => d.split(":")[0]).sort()).toEqual(["color", "font", "letter-spacing"]);
  });
});
