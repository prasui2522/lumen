// S21 #3 in REAL headless Chromium: the REAL StylePanel (a25 entry) shows the full-range-gradient warning under the
// Effects → ไล่สี sub-group header (collapsed or not), hides it for a safe gradient / a leaf / a non-a13 project, and
// follows the document live. EN / TH, light / dark. Shots for the Designer: S21_SHOTS=<dir>.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GradientValue, PageDocument } from "@/schema";
import { join as pjoin } from "node:path";
import { BODY } from "@/lib/a25-kinds.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { CHROME, bootBrowser, closeBrowser, openPage, sleep, type Browser } from "@/lib/cdp-kit.test";
import { GRADIENT_INK_HINT, GRADIENT_INK_WARNING } from "@/lib/gradient-ink";
import { phrase } from "@/lib/phrases";

const SHOTS = process.env.S21_SHOTS ?? "";
let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(pjoin(import.meta.dir, "..", "components", "editor", "s21-ink-entry.tsx"), BODY, await s14Css());
  if (b.bundleError) throw new Error(b.bundleError);
}, 120000);
afterAll(() => closeBrowser(b));

const grad = (...cols: string[]): GradientValue => ({
  kind: "linear",
  angle: 90,
  stops: cols.map((color, i) => ({ color, at: Math.round((i * 100) / (cols.length - 1)) })),
});
const FULL = grad("#000000", "#ffffff");
const SAFE = grad("#ffffff", "#e2e8f0");

function doc(boxGradient: GradientValue | undefined, a13 = true): PageDocument {
  return {
    version: 4,
    meta: { title: "s21", lang: "th", ...(a13 ? { defaultColors: "a13" } : {}) },
    root: "r",
    nodes: {
      r: { id: "r", type: "page", props: { type: "page", children: ["box", "leaf"] }, style: {} },
      box: {
        id: "box",
        type: "container",
        props: { type: "container", children: ["t"] },
        style: boxGradient ? { backgroundGradient: boxGradient, padding: 16 } : { padding: 16 },
      },
      t: { id: "t", type: "text", props: { type: "text", content: "x" }, style: {} },
      leaf: { id: "leaf", type: "text", props: { type: "text", content: "y" }, style: { backgroundGradient: FULL } },
    },
  } as unknown as PageDocument;
}

async function load(d: PageDocument, select: string, locale: "th" | "en", dark: boolean) {
  const cdp = b!.cdp;
  await openPage(
    b!,
    d,
    `window.__SELECT=${JSON.stringify(select)};try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{};`,
  );
  // `<html>` does not exist yet when the page's start-up script runs, so the dark class goes on after the load
  await cdp.eval(`document.documentElement.classList.toggle("dark",${dark})`);
  // open Effects (collapsed by default or not: only click when it is closed)
  await cdp.eval(`(()=>{const x=[...document.querySelectorAll('#style button[aria-expanded]')].find(e=>/เอฟเฟกต์|Effects/.test(e.textContent||''));if(x&&x.getAttribute('aria-expanded')==='false')x.click()})()`);
  for (let i = 0; i < 100; i++) {
    // the lazy chunk has mounted when the gradient sub-group header is there
    if (await cdp.eval<boolean>(`!!document.querySelector('#fx-gradient-body, [aria-controls="fx-gradient-body"]')`)) break;
    await sleep(50);
  }
  await sleep(100);
}

const warnText = () => b!.cdp.eval<string | null>(`document.querySelector('[data-ink-warn="gradient"] [data-ink-warn-text]')?.textContent ?? null`);
const hintText = () => b!.cdp.eval<string | null>(`document.querySelector('[data-ink-hint="gradient"] [data-ink-hint-text]')?.textContent ?? null`);
/** Every ⚠ is decorative: aria-hidden, and the accessible text of the note is the copy alone. */
const iconsHidden = () =>
  b!.cdp.eval<{ n: number; hidden: number; inText: boolean }>(
    `(()=>{const i=[...document.querySelectorAll('[data-ink-warn-icon]')];return {n:i.length,hidden:i.filter(e=>e.getAttribute('aria-hidden')==='true'&&e.textContent.trim()==='⚠').length,inText:[...document.querySelectorAll('[data-ink-warn-text],[data-ink-hint-text]')].some(e=>e.textContent.includes('⚠'))}})()`,
  );
const subgroupOpen = () => b!.cdp.eval<string | null>(`document.querySelector('[aria-controls="fx-gradient-body"]')?.getAttribute('aria-expanded') ?? null`);

// Screenshots: the viewport as rendered (the Effects section scrolled to the top) plus the section's rectangle in
// viewport pixels; the shot script crops the PNG by it (Page.captureScreenshot's clip is document-based and the
// panel scrolls the document, so a clip would be off by the scroll).
async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await b!.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 760, deviceScaleFactor: 2, mobile: false });
  const rect = await b!.cdp.eval<{ x: number; y: number; width: number; height: number }>(
    `(()=>{const h=document.querySelector('[aria-controls="fx-gradient-body"]');const sec=h.closest('section');sec.scrollIntoView({block:'start',behavior:'instant'});const r=sec.getBoundingClientRect();
      return {x:r.left,y:r.top,width:r.width,height:r.height}})()`,
  );
  await sleep(150);
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
  writeFileSync(join(SHOTS, name + ".rect.json"), JSON.stringify({ ...rect, scale: 2 }));
  const hint = await b!.cdp.eval<{ x: number; y: number; width: number; height: number } | null>(
    `(()=>{const h=document.querySelector('[data-ink-hint]');if(!h)return null;const sec=h.closest('section');sec.scrollIntoView({block:'start',behavior:'instant'});const r=sec.getBoundingClientRect();
      return {x:r.left,y:r.top,width:r.width,height:r.height}})()`,
  );
  if (!hint) return;
  await sleep(150);
  const name2 = name.replace(".png", "-bg-hint.png");
  writeFileSync(join(SHOTS, name2), Buffer.from((await b!.cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  writeFileSync(join(SHOTS, name2 + ".rect.json"), JSON.stringify({ ...hint, scale: 2 }));
}

describe.skipIf(!CHROME)("S21 #3: the gradient-ink warning in the real StylePanel", () => {
  test("TH: a full-range gradient on a container shows the warning (role=status), sub-group still collapsed", async () => {
    await load(doc(FULL), "box", "th", false);
    expect(await subgroupOpen()).toBe("false");
    expect(await warnText()).toBe(GRADIENT_INK_WARNING);
    expect(await b!.cdp.eval(`document.querySelector('[data-ink-warn]').getAttribute('role')`)).toBe("status");
    // S21.1: the hint under Colour → background, and the decorative ⚠ on both
    expect(await hintText()).toBe(GRADIENT_INK_HINT);
    expect(await iconsHidden()).toEqual({ n: 2, hidden: 2, inText: false });
    // light mode uses amber-800
    expect(await b!.cdp.eval<boolean>(`document.querySelector('[data-ink-warn]').className.includes('text-amber-800')`)).toBe(true);
    await shot("s21-3-warning-th-light.png");
  });

  test("EN: the English phrase (light and dark)", async () => {
    await load(doc(FULL), "box", "en", false);
    expect(await warnText()).toBe(phrase("en", GRADIENT_INK_WARNING));
    expect(await warnText()).not.toBe(GRADIENT_INK_WARNING);
    expect(await hintText()).toBe(phrase("en", GRADIENT_INK_HINT));
    expect(await hintText()).toBe("Gradient too wide, see Effects → Gradient");
    expect(await warnText()).toBe("Gradient range is wide: no single text colour reaches 4.5:1 on every stop, so links may be unclear. Narrow the range.");
    expect(await iconsHidden()).toEqual({ n: 2, hidden: 2, inText: false });
    await shot("s21-3-warning-en-light.png");
    await load(doc(FULL), "box", "en", true);
    expect(await warnText()).toBe(phrase("en", GRADIENT_INK_WARNING));
    expect(await b!.cdp.eval(`document.documentElement.classList.contains("dark")`)).toBe(true);
    await shot("s21-3-warning-en-dark.png");
    await load(doc(FULL), "box", "th", true);
    expect(await warnText()).toBe(GRADIENT_INK_WARNING);
    await shot("s21-3-warning-th-dark.png");
  });

  test("a safe gradient, a plain surface, a leaf, and a non-a13 project show no warning (controls)", async () => {
    await load(doc(SAFE), "box", "th", false);
    expect(await warnText()).toBeNull();
    expect(await hintText()).toBeNull();
    await shot("s21-3-control-safe-gradient-th-light.png");
    await load(doc(SAFE), "box", "en", true);
    expect(await warnText()).toBeNull();
    await shot("s21-3-control-safe-gradient-en-dark.png");
    await load(doc(undefined), "box", "th", false);
    expect(await warnText()).toBeNull();
    // `leaf` has a full-range gradient but no children: it is not a surface, no link can sit in it
    await load(doc(FULL), "leaf", "th", false);
    expect(await warnText()).toBeNull();
    await load(doc(FULL, false), "box", "th", false);
    expect(await warnText()).toBeNull();
  });

  test("it follows the document: safe → full-range shows, back → hides; the open sub-group keeps it visible too", async () => {
    await load(doc(SAFE), "box", "th", false);
    expect(await warnText()).toBeNull();
    const set = (g: GradientValue) =>
      b!.cdp.eval(
        `(()=>{const s=window.__stores.projects;const d=s.getState().openDocument;s.setState({openDocument:{...d,nodes:{...d.nodes,box:{...d.nodes.box,style:{...d.nodes.box.style,backgroundGradient:${JSON.stringify(g)}}}}}})})()`,
      );
    await set(FULL);
    await sleep(300);
    expect(await warnText()).toBe(GRADIENT_INK_WARNING);
    expect(await hintText()).toBe(GRADIENT_INK_HINT);
    // open the sub-group: the warning stays, once
    await b!.cdp.eval(`document.querySelector('[aria-controls="fx-gradient-body"]').click()`);
    await sleep(150);
    expect(await subgroupOpen()).toBe("true");
    expect(await b!.cdp.eval<number>(`document.querySelectorAll('[data-ink-warn]').length`)).toBe(1);
    await set(SAFE);
    await sleep(300);
    expect(await warnText()).toBeNull();
    expect(await hintText()).toBeNull();
  });
});
