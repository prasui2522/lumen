// PHASE-11 S8 in a REAL Chromium with the app's REAL Tailwind CSS (compiled from src/index.css by @tailwindcss/node,
// which @tailwindcss/vite already uses; no new dependency):
// (1) FOLLOWUPS item 1: a locked page / layer row dims its CONTENT only, so its keyboard focus ring keeps full
//     strength: opacity chain 1 and ring contrast ≥ 3:1 against the row and the panel, light and dark.
// (2) FOLLOWUPS 92.4: under forced colours (Chromium emulation) every keyboard focus gets a real outline, including
//     controls whose ring is a box-shadow (`outline-none` + `focus-visible:ring-*`), which forced colours drop.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { compile } from "@tailwindcss/node";
import type { PageDocument } from "@/schema";
import { createNode, insertNode } from "@/lib/document-ops";
import { addPage, openPageIdOf, togglePageRootLocked } from "@/lib/project-pages";
import { EMPTY } from "@/lib/a25-kinds.test";
import { CHROME, bootBrowser, closeBrowser, openPage, sleep, type Browser } from "@/lib/cdp-kit.test";

const SRC = join(import.meta.dir, "..");
const ENTRY = join(SRC, "components", "editor", "s8-focus-browser-entry.tsx");
const INDEX_CSS = readFileSync(join(SRC, "index.css"), "utf8");

/** Every class-like token in src/**\/*.tsx (what Tailwind's scanner would see), compiled with the app's index.css. */
async function appCss(): Promise<string> {
  const tokens = new Set<string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".tsx") || (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts"))) {
        for (const t of readFileSync(p, "utf8").split(/[\s"'`{}()<>,;]+/)) if (t && t.length < 120) tokens.add(t);
      }
    }
  };
  walk(SRC);
  const c = await compile(INDEX_CSS, { base: SRC, onDependency: () => {} });
  return c.build([...tokens]);
}

function fixture(): { doc: PageDocument; open: string } {
  const t = createNode("text");
  const first = EMPTY as PageDocument;
  const { doc: two, pageId } = addPage(first, openPageIdOf(first));
  let d = insertNode(two, { ...t, id: "t1", locked: true, props: { ...t.props, content: "ล็อกอยู่" } as typeof t.props }, two.root, 0)!;
  d = insertNode(d, { ...t, id: "t2", props: { ...t.props, content: "ปกติ" } as typeof t.props }, d.root, 1)!;
  d = togglePageRootLocked(d, d.pages![0].id)!; // the home page is locked; the open (second) page is not
  return { doc: d, open: pageId };
}

// In-page measuring kit: colours are resolved by the browser (canvas), opacity is the real computed chain.
const KIT = `
window.__s8 = (() => {
  const px = (paint) => { const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d"); paint(g); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const chain = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const alphaOf = (c) => px((g) => { g.fillStyle = c; g.fillRect(0, 0, 1, 1); }) && (() => { const cv = document.createElement("canvas"); cv.width = cv.height = 1; const g = cv.getContext("2d"); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return g.getImageData(0, 0, 1, 1).data[3] / 255; })();
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (alphaOf(c) > 0.99) return c; } return "#ffffff"; };
  const over = (bg, fg, a) => px((g) => { g.fillStyle = bg; g.fillRect(0, 0, 1, 1); g.globalAlpha = a; g.fillStyle = fg; g.fillRect(0, 0, 1, 1); });
  const read = (sel) => {
    const el = document.querySelector(sel);
    const cs = getComputedStyle(el);
    const rowBg = bgOf(el), panelBg = bgOf(el.parentElement);
    const o = chain(el);
    const ring = over(rowBg, cs.outlineColor, o * alphaOf(cs.outlineColor));
    return {
      focusVisible: el.matches(":focus-visible"), chain: o, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth,
      ring: cs.outlineColor, rowBg, panelBg,
      vsRow: ratio(ring, px((g) => { g.fillStyle = rowBg; g.fillRect(0, 0, 1, 1); })),
      vsPanel: ratio(over(panelBg, cs.outlineColor, o * alphaOf(cs.outlineColor)), px((g) => { g.fillStyle = panelBg; g.fillRect(0, 0, 1, 1); })),
    };
  };
  return { focus: (sel) => document.querySelector(sel).focus({ preventScroll: true }), read };
})();`;
type M = { focusVisible: boolean; chain: number; outlineStyle: string; outlineWidth: string; ring: string; rowBg: string; panelBg: string; vsRow: number; vsPanel: number };

let b: Browser | null = null;
const F = fixture();
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, `<div id="root"></div>`, await appCss());
  if (b.bundleError) throw new Error(b.bundleError);
}, 90000);
afterAll(() => closeBrowser(b));

async function open(dark: boolean, select: string | null = null) {
  await openPage(b!, F.doc, `window.__OPEN=${JSON.stringify(F.open)};window.__SELECT=${JSON.stringify(select)};${KIT}${dark ? 'document.addEventListener("DOMContentLoaded",()=>document.documentElement.classList.add("dark"));' : ""}`);
}
/** Focus, let any transition settle (the shadcn Button has `transition-all`, so outline-width animates), then read. */
async function measure(sel: string): Promise<M> {
  await b!.cdp.eval(`window.__s8.focus(${JSON.stringify(sel)})`);
  await sleep(400);
  return b!.cdp.eval<M>(`window.__s8.read(${JSON.stringify(sel)})`);
}
const opacity = (sel: string) => b!.cdp.eval<number>(`Number(getComputedStyle(document.querySelector(${JSON.stringify(sel)})).opacity)`);

const LOCKED_LAYER = '[data-layer-id="t1"]';
const PLAIN_LAYER = '[data-layer-id="t2"]';
const LOCKED_PAGE = '[role="option"][data-locked]:not([data-layer-row])';

test("reports which browser the S8 tests used", () => {
  console.log(CHROME ? `s8: ${CHROME}` : "s8: NO headless Chromium, the behavioural tests are SKIPPED");
});

describe.skipIf(!CHROME)("S8 (1) locked rows keep a full-strength focus ring", () => {
  for (const dark of [false, true]) {
    const mode = dark ? "dark" : "light";
    test(`${mode}: locked layer row and locked page row — opacity chain 1, ring ≥ 3:1 vs row and panel`, async () => {
      await open(dark);
      expect(await b!.cdp.eval<number>(`document.querySelectorAll('[role="option"][data-locked]').length`)).toBe(2);
      for (const [name, sel] of [["layer", LOCKED_LAYER], ["page", LOCKED_PAGE]] as const) {
        const m = await measure(sel);
        console.log(`s8 ratio ${mode} locked ${name}: ring ${m.ring} chain ${m.chain} vsRow ${m.vsRow.toFixed(2)} vsPanel ${m.vsPanel.toFixed(2)} (row ${m.rowBg}, panel ${m.panelBg})`);
        expect(m.focusVisible).toBe(true);
        expect(m.outlineStyle).toBe("solid");
        expect(m.outlineWidth).toBe("2px");
        expect(m.chain).toBe(1);
        expect(m.vsRow).toBeGreaterThanOrEqual(3);
        expect(m.vsPanel).toBeGreaterThanOrEqual(3);
      }
    });

    test(`${mode}: a selected locked layer row — ring ≥ 3:1 vs the selected background too`, async () => {
      await open(dark, "t1");
      const m = await measure(LOCKED_LAYER);
      console.log(`s8 ratio ${mode} locked+selected layer: chain ${m.chain} vsRow ${m.vsRow.toFixed(2)} vsPanel ${m.vsPanel.toFixed(2)} (row ${m.rowBg})`);
      expect(m.chain).toBe(1);
      expect(m.vsRow).toBeGreaterThanOrEqual(3);
      expect(m.vsPanel).toBeGreaterThanOrEqual(3);
    });
  }

  test("guard: locked content is still dimmed (label + icons 0.6), the row is not, and its ring equals an unlocked row's", async () => {
    await open(false);
    expect(await opacity(LOCKED_LAYER)).toBe(1);
    expect(await opacity(`${LOCKED_LAYER} span.truncate`)).toBeCloseTo(0.6, 5);
    expect(await b!.cdp.eval<number[]>(`[...document.querySelectorAll('${LOCKED_LAYER} svg')].map((s) => Number(getComputedStyle(s).opacity))`)).toEqual([0.6, 0.6]);
    expect(await opacity(LOCKED_PAGE)).toBe(1);
    expect(await opacity(`${LOCKED_PAGE} span.font-medium`)).toBeCloseTo(0.6, 5);
    expect(await opacity(`${PLAIN_LAYER} span.truncate`)).toBe(1);
    const locked = await measure(LOCKED_LAYER);
    const plain = await measure(PLAIN_LAYER);
    expect(locked.vsRow).toBeCloseTo(plain.vsRow, 5);
  });
});

describe.skipIf(!CHROME)("S8 (2) forced colours: every keyboard focus keeps a visible outline", () => {
  test("the rule is unlayered in index.css: @media (forced-colors: active) { :focus-visible { solid 2px Highlight } }", () => {
    const m = /@media \(forced-colors: active\)\s*\{\s*:focus-visible\s*\{([^}]*)\}\s*\}/.exec(INDEX_CSS);
    expect(m).not.toBeNull();
    expect(m![1].replace(/\s+/g, "")).toBe("outline-style:solid;outline-width:2px;outline-color:Highlight;");
  });

  test("emulated forced-colors: the shadcn Button (outline-none + ring) and a locked row get a solid 2px outline", async () => {
    await open(false);
    // Without forced colours the Button draws its ring as a box-shadow and has no outline.
    const before = await measure('[data-testid="s8-button"]');
    expect(before.focusVisible).toBe(true);
    expect(before.outlineStyle).toBe("none");
    await b!.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    try {
      expect(await b!.cdp.eval<boolean>(`matchMedia('(forced-colors: active)').matches`)).toBe(true);
      for (const sel of ['[data-testid="s8-button"]', LOCKED_LAYER, LOCKED_PAGE]) {
        const m = await measure(sel);
        expect(m.focusVisible).toBe(true);
        expect(m.outlineStyle).toBe("solid");
        expect(m.outlineWidth).toBe("2px");
        expect(m.chain).toBe(1);
      }
    } finally {
      await b!.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "none" }] });
    }
  });
});
