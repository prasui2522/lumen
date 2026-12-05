// S24 in REAL headless Chromium: the REAL StylePanel shows the muted override-only-gradient note under
// Effects → ไล่สี (collapsed or not), hides it for a base gradient / no gradient, and follows EN / TH.
// Shots for the Designer: S24_SHOTS=<dir> (280 px style column, cropped).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GradientValue, PageDocument } from "@/schema";
import { BODY } from "@/lib/a25-kinds.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { CHROME, bootBrowser, closeBrowser, openPage, sleep, type Browser } from "@/lib/cdp-kit.test";
import { GRADIENT_BASE_ONLY_NOTE } from "@/lib/gradient-ink";
import { phrase } from "@/lib/phrases";

const SHOTS = process.env.S24_SHOTS ?? "";
let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(join(import.meta.dir, "..", "components", "editor", "s21-ink-entry.tsx"), BODY, await s14Css());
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

function doc(kind: "override-bp" | "override-state" | "base" | "none"): PageDocument {
  const box: any = {
    id: "box",
    type: "container",
    props: { type: "container", children: ["t"] },
    style: { padding: 16 },
  };
  if (kind === "override-bp") box.styleBreakpoints = { tablet: { backgroundGradient: FULL } };
  if (kind === "override-state") box.states = { hover: { backgroundGradient: SAFE } };
  if (kind === "base") box.style.backgroundGradient = SAFE;
  return {
    version: 4,
    meta: { title: "s24", lang: "th", defaultColors: "a13" },
    root: "r",
    nodes: {
      r: { id: "r", type: "page", props: { type: "page", children: ["box"] }, style: {} },
      box,
      t: { id: "t", type: "text", props: { type: "text", content: "x" }, style: {} },
    },
  } as unknown as PageDocument;
}

async function load(d: PageDocument, locale: "th" | "en", dark: boolean) {
  const cdp = b!.cdp;
  await openPage(
    b!,
    d,
    `window.__SELECT=${JSON.stringify("box")};try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{};`,
  );
  await cdp.eval(`document.documentElement.classList.toggle("dark",${dark})`);
  await cdp.eval(`(()=>{const x=[...document.querySelectorAll('#style button[aria-expanded]')].find(e=>/เอฟเฟกต์|Effects/.test(e.textContent||''));if(x&&x.getAttribute('aria-expanded')==='false')x.click()})()`);
  for (let i = 0; i < 100; i++) {
    if (await cdp.eval<boolean>(`!!document.querySelector('#fx-gradient-body, [aria-controls="fx-gradient-body"]')`)) break;
    await sleep(50);
  }
  await sleep(100);
}

const noteText = () => b!.cdp.eval<string | null>(`document.querySelector('[data-ink-note="base-only"]')?.textContent ?? null`);
const noteClass = () => b!.cdp.eval<string | null>(`document.querySelector('[data-ink-note="base-only"]')?.className ?? null`);

async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // style column is 280 px in BODY; capture the viewport and crop the Effects section in the shot script
  await b!.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 760, deviceScaleFactor: 2, mobile: false });
  const rect = await b!.cdp.eval<{ x: number; y: number; width: number; height: number }>(
    `(()=>{const h=document.querySelector('[aria-controls="fx-gradient-body"]');const sec=h.closest('section');sec.scrollIntoView({block:'start',behavior:'instant'});const r=sec.getBoundingClientRect();
      return {x:r.left,y:r.top,width:r.width,height:r.height}})()`,
  );
  await sleep(150);
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
  writeFileSync(join(SHOTS, name + ".rect.json"), JSON.stringify({ ...rect, scale: 2 }));
}

describe.skipIf(!CHROME)("S24: override-only gradient note in the real StylePanel", () => {
  test("TH: a breakpoint-only gradient shows the muted note (sub-group still collapsed)", async () => {
    await load(doc("override-bp"), "th", false);
    expect(await noteText()).toBe(GRADIENT_BASE_ONLY_NOTE);
    const cls = await noteClass();
    expect(cls).toContain("text-muted-foreground");
    expect(cls).toContain("text-[11px]");
    expect(cls).not.toContain("amber");
    await shot("s24-note-th-light.png");
  });
  test("EN / dark: exact English phrase; light and dark", async () => {
    await load(doc("override-bp"), "en", false);
    expect(await noteText()).toBe(phrase("en", GRADIENT_BASE_ONLY_NOTE));
    expect(await noteText()).toBe("Set only for a breakpoint or state, so text colour isn't checked.");
    await shot("s24-note-en-light.png");
    await load(doc("override-bp"), "en", true);
    expect(await noteText()).toBe(phrase("en", GRADIENT_BASE_ONLY_NOTE));
    expect(await b!.cdp.eval(`document.documentElement.classList.contains("dark")`)).toBe(true);
    await shot("s24-note-en-dark.png");
    await load(doc("override-bp"), "th", true);
    expect(await noteText()).toBe(GRADIENT_BASE_ONLY_NOTE);
    await shot("s24-note-th-dark.png");
  });
  test("a state-only gradient also shows the note; a base gradient and no gradient hide it", async () => {
    await load(doc("override-state"), "th", false);
    expect(await noteText()).toBe(GRADIENT_BASE_ONLY_NOTE);
    await load(doc("base"), "th", false);
    expect(await noteText()).toBeNull();
    await shot("s24-control-base-gradient-th-light.png");
    await load(doc("none"), "th", false);
    expect(await noteText()).toBeNull();
  });
});
