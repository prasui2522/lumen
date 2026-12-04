// S18 (S9d leftovers 3a / 3b) in real headless Chromium: the compile() static page of the S9d "a13-surfaces" fixture
// (grey surfaces #808080 / #6b7280 / #7a7a7a with data-wb-ink) and, for the template's shadcn Button (1 px transparent
// border), the same markup with the Vite export's kinds.css.
//  - 3a: on hover an ink link keeps its ink colour but its underline gets thicker (2 px) and further away (3 px).
//  - 3b / S18.1: the ink is the outermost pixel (border-color if the button has a border; a 1 px outline at rest otherwise).
//    Size and position stay the same; a node's own box-shadow does not hide the edge; the focus-visible ring stays visible.
//  - S18.1 accept condition: keyboard :focus-visible shows a 2 px ring at offset 2 on both button kinds, and the resting 1 px outline is gone (no doubled ring).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, bootBrowser, closeBrowser, press, sleep, type Browser } from "@/lib/cdp-kit.test";

const FIX = join(import.meta.dir, "..", "..", "src-tauri", "src", "fixtures", "s9b");
const BEFORE = join(process.env.HOME!, "agent-tools/p11/s18-backup/src-tauri/src/fixtures/s9b");
const S18_INSET = join(process.env.HOME!, "agent-tools/p11/s18.1-backup/src-tauri/src/fixtures/s9b");
const SHOTS = process.env.S18_SHOTS ?? "";
const TAG = process.env.S18_TAG ?? "x";
let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(join(import.meta.dir, "..", "components", "editor", "s18-lazy-entry.tsx"), `<div id="root"></div>`);
}, 120000);
afterAll(() => closeBrowser(b));

async function loadStatic(cssFrom: string) {
  const html = readFileSync(join(FIX, "a13-surfaces.static.html"), "utf8");
  const css = readFileSync(join(cssFrom, "a13-surfaces.static.css"), "utf8");
  const page = html.includes("</head>") ? html.replace("</head>", `<style>${css}</style></head>`) : `<style>${css}</style>${html}`;
  writeFileSync(join(b!.dir, "s18-static.html"), page);
  await b!.cdp.send("Page.navigate", { url: "about:blank" });
  await b!.cdp.send("Page.navigate", { url: "file://" + join(b!.dir, "s18-static.html") });
  await sleep(300);
}
const byText = (t: string) => `[...document.querySelectorAll('.t-link,.t-button')].find(e=>e.textContent.trim()===${JSON.stringify(t)})`;
const styleOf = (text: string) =>
  b!.cdp.eval<Record<string, string>>(`(()=>{const e=${byText(text)};const s=getComputedStyle(e);return {color:s.color,thickness:s.textDecorationThickness,offset:s.textUnderlineOffset,deco:s.textDecorationLine,shadow:s.boxShadow,hover:String(e.matches(':hover'))}})()`);
async function clipShot(name: string, containerIdx: number) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const clip = await b!.cdp.eval(`(()=>{const r=document.querySelectorAll('[data-wb-ink]')[${containerIdx}].getBoundingClientRect();return {x:Math.max(0,r.x-4),y:Math.max(0,r.y-4),width:r.width+8,height:r.height+8,scale:3}})()`);
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
}
const sizeOf = (sel: string) =>
  b!.cdp.eval<Record<string, number | string>>(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});const r=e.getBoundingClientRect();const s=getComputedStyle(e);return {w:r.width,h:r.height,x:r.x,y:r.y,ow:e.offsetWidth,oh:e.offsetHeight,cw:s.width,ch:s.height,border:s.borderTopWidth+' '+s.borderTopColor,shadow:s.boxShadow}})()`);

test("S18 3a: ink links on mid-grey keep their ink colour on hover, with a thicker, lower underline", async () => {
  if (!CHROME) return;
  // headless Chromium reports (hover: none); emulate a mouse so the existing `@media (hover:hover)` hover rules apply
  await b!.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "hover", value: "hover" }, { name: "any-hover", value: "hover" }, { name: "pointer", value: "fine" }] });
  await loadStatic(FIX);
  // ...and make those hover rules apply in this media: drop the `(hover:hover)` wrapper only for the ink rules' media
  await b!.cdp.eval(`(()=>{for(const ss of document.styleSheets){try{for(const r of ss.cssRules){if(r.media&&r.conditionText.includes('hover'))r.media.mediaText='all'}}catch{}}return 1})()`);
  const forceHover = async (t: string, on: boolean) => {
    await b!.cdp.send("DOM.enable");
    await b!.cdp.send("CSS.enable");
    const doc = await b!.cdp.send("DOM.getDocument", { depth: -1 });
    const { nodeId } = await b!.cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: `a[href="https://example.com/${{ "Grey 808080 link": "l3", "Grey 6b7280 link": "l4", "Grey 7a7a7a link": "l5", "Page link": "l9" }[t]}"]` });
    await b!.cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: on ? ["hover"] : [] });
    await sleep(150);
  };
  const want: Record<string, string> = { "Grey 808080 link": "rgb(0, 0, 0)", "Grey 6b7280 link": "rgb(255, 255, 255)", "Grey 7a7a7a link": "rgb(0, 0, 0)" };
  const idx: Record<string, number> = { "Grey 808080 link": 0, "Grey 6b7280 link": 1, "Grey 7a7a7a link": 2 };
  for (const [t, c] of Object.entries(want)) {
    await forceHover(t, false);
    const rest = await styleOf(t);
    await clipShot(`${TAG}-3a-${t.includes("808080") ? "808080" : t.includes("6b7280") ? "6b7280" : "7a7a7a"}-rest.png`, idx[t]);
    await forceHover(t, true);
    const hov = await styleOf(t);
    await clipShot(`${TAG}-3a-${t.includes("808080") ? "808080" : t.includes("6b7280") ? "6b7280" : "7a7a7a"}-hover.png`, idx[t]);
    expect(rest.color).toBe(c);
    expect(hov.color).toBe(c);
    expect(parseFloat(hov.thickness)).toBe(2);
    expect(parseFloat(hov.offset)).toBe(3);
    expect(parseFloat(rest.thickness) || 1).toBeLessThanOrEqual(1.5);
  }
  if (SHOTS && TAG === "after") {
    // "before" shots: the backed-up S9d static CSS (no ink hover decoration)
    await loadStatic(BEFORE);
    await b!.cdp.eval(`(()=>{for(const ss of document.styleSheets){try{for(const r of ss.cssRules){if(r.media&&r.conditionText.includes('hover'))r.media.mediaText='all'}}catch{}}return 1})()`);
    for (const [t, i] of [["Grey 808080 link", 0], ["Grey 6b7280 link", 1]] as const) {
      await forceHover(t, false);
      await clipShot(`before-3a-${t.includes("808080") ? "808080" : "6b7280"}-rest.png`, i);
      await forceHover(t, true);
      await clipShot(`before-3a-${t.includes("808080") ? "808080" : "6b7280"}-hover.png`, i);
    }
  }
  // a link outside any ink surface (Page link) keeps the default hover (no thickness change)
  await forceHover("Page link", true);
  const pl = await styleOf("Page link");
  expect(parseFloat(pl.thickness) || 1).toBeLessThanOrEqual(1.5);
});


const lum = (r: number, g: number, b: number) => {
  const c = [r, g, b].map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [x, y] = [lum(...a), lum(...b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const near = (p: [number, number, number], q: [number, number, number], d = 8) =>
  Math.abs(p[0] - q[0]) <= d && Math.abs(p[1] - q[1]) <= d && Math.abs(p[2] - q[2]) <= d;

/** Mid-left edge of `sel`, with `pad` CSS px of the surface around it, at `scale` device pixels per CSS px. */
async function midLeftEdge(sel: string, pad: number, scale: number) {
  const clip = await b!.cdp.eval<{ x: number; y: number; width: number; height: number; scale: number }>(
    `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:Math.max(0,r.x-${pad}),y:r.y+r.height/2-2,width:${pad}*2+8,height:4,scale:${scale}}})()`,
  );
  const png = await b!.cdp.send("Page.captureScreenshot", { format: "png", clip });
  const runs = await b!.cdp.eval<{ r: number; g: number; b: number; n: number }[]>(
    `new Promise((res)=>{const i=new Image();i.onload=()=>{const c=document.createElement("canvas");c.width=i.width;c.height=i.height;const x=c.getContext("2d");x.drawImage(i,0,0);const mid=Math.floor(c.height/2);const d=x.getImageData(0,mid,c.width,1).data;const out=[];let cur=null;for(let k=0;k<c.width;k++){const p=[d[k*4],d[k*4+1],d[k*4+2]];if(!cur||Math.abs(cur.r-p[0])+Math.abs(cur.g-p[1])+Math.abs(cur.b-p[2])>12){cur={r:p[0],g:p[1],b:p[2],n:1};out.push(cur)}else cur.n++}res(out)};i.src="data:image/png;base64,${png.data}"})`,
  );
  return { runs, scale };
}
const firstNonBg = (runs: { r: number; g: number; b: number; n: number }[], bg: [number, number, number], scale: number) => {
  let acc = 0;
  for (const run of runs) {
    const p: [number, number, number] = [run.r, run.g, run.b];
    if (!near(p, bg, 12)) return { color: p, cssPx: run.n / scale, run, startCss: acc / scale };
    acc += run.n;
  }
  return null;
};

const BTN_CLS =
  "inline-flex items-center justify-center rounded-lg border border-transparent bg-[var(--primary)] px-3 py-1.5 text-sm font-medium text-[var(--primary-foreground)] transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)] disabled:opacity-50 t-button";
const TPL_UTILS = `body{margin:0;font:16px sans-serif}*{box-sizing:border-box}
.border{border-width:1px;border-style:solid}.border-transparent{border-color:transparent}
.inline-flex{display:inline-flex}.items-center{align-items:center}.justify-center{justify-content:center}
.rounded-lg{border-radius:8px}.px-3{padding-left:12px;padding-right:12px}.py-1\\.5{padding-top:6px;padding-bottom:6px}
.text-sm{font-size:14px;line-height:20px}.font-medium{font-weight:500}`;
const tplHtml = (css: string) => `<!doctype html><meta charset="utf-8"><style>${TPL_UTILS}
${css}</style>
<div class="t-container" data-wb-tone="dark" data-wb-ink="black" style="padding:16px;background:#808080">
  <button type="button" class="${BTN_CLS}" id="g">Grey button</button>
  <button type="button" class="${BTN_CLS}" id="g-shadow" style="margin-left:12px;box-shadow:8px 8px 0 rgba(220,0,0,1)">Shadow button</button>
</div>
<div class="t-container" data-wb-tone="dark" data-wb-ink="white" style="padding:16px;background:#6b7280">
  <button type="button" class="${BTN_CLS}" id="s">Slate button</button>
  <button type="button" class="${BTN_CLS}" id="s-shadow" style="margin-left:12px;box-shadow:8px 8px 0 rgba(220,0,0,1)">Shadow button</button>
</div>`;

async function loadTpl(css: string, width: number, theme: "light" | "dark") {
  writeFileSync(join(b!.dir, "s18-tpl.html"), tplHtml(css));
  await b!.cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
  await b!.cdp.send("Page.navigate", { url: "about:blank" });
  await b!.cdp.send("Page.navigate", { url: "file://" + join(b!.dir, "s18-tpl.html") });
  for (let i = 0; i < 40 && !(await b!.cdp.eval<boolean>(`!!document.documentElement && !!document.getElementById('g')`).catch(() => false)); i++) await sleep(50);
  await b!.cdp.eval(`document.documentElement.classList.toggle('dark',${theme === "dark"});document.body.style.background=${theme === "dark" ? "'#0f172a'" : "'#ffffff'"};1`);
  await sleep(200);
}
async function shotSel(name: string, sel: string, scale = 3) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const clip = await b!.cdp.eval(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:Math.max(0,r.x-12),y:Math.max(0,r.y-12),width:r.width+24,height:r.height+24,scale:${scale}}})()`);
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png", clip });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
}

const INK: Record<string, [number, number, number]> = { black: [0, 0, 0], white: [255, 255, 255] };
const BG: Record<string, [number, number, number]> = { "#808080": [128, 128, 128], "#6b7280": [107, 114, 128] };
const FILL: [number, number, number] = [56, 189, 248]; // #38bdf8

async function assertOuterInk(sel: string, bg: [number, number, number], ink: [number, number, number], label: string) {
  const pad = 4, scale = 3;
  const { runs } = await midLeftEdge(sel, pad, scale);
  const edge = firstNonBg(runs, bg, scale);
  expect(edge, `${label}: no edge against the surface, runs=${JSON.stringify(runs)}`).not.toBeNull();
  expect(near(edge!.color, fillish(edge!.color), 8) && !near(edge!.color, ink, 8), `${label}: outer pixel is the fill ${JSON.stringify(edge!.color)}, not the ink`).toBe(false);
  expect(near(edge!.color, ink, 20), `${label}: outer pixel ${JSON.stringify(edge!.color)} is not the ink ${JSON.stringify(ink)} (runs=${JSON.stringify(runs)})`).toBe(true);
  // ink must start at the border-box (pad CSS px into the clip), not 1 px outside (outline-offset: 0)
  expect(edge!.startCss, `${label}: edge starts at ${edge!.startCss.toFixed(3)}px, expected the box at ${pad}px (runs=${JSON.stringify(runs)})`).toBeGreaterThanOrEqual(pad - 0.75);
  expect(edge!.startCss, `${label}: edge starts at ${edge!.startCss.toFixed(3)}px, expected the box at ${pad}px`).toBeLessThanOrEqual(pad + 0.75);
  const c = contrast(edge!.color, bg);
  expect(c, `${label}: contrast ${c.toFixed(3)}`).toBeGreaterThanOrEqual(3);
  return c;
}
const fillish = (p: [number, number, number]) => (near(p, FILL, 30) ? FILL : p);

test("S18.1 3b: compile() static and template shadcn buttons — ink is the outermost pixel, size unchanged, box-shadow kept, focus ring visible", async () => {
  if (!CHROME) return;
  const later: { c: number; label: string }[] = [];

  // --- compile() static (no border) vs the S18 inset CSS: size unchanged; outer pixel is ink ---
  await b!.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await loadStatic(FIX);
  const afterStatic = await sizeOf(".n4 .t-button");
  const cStatic8080 = await assertOuterInk(".n4 .t-button", BG["#808080"], INK.black, "static #808080");
  later.push({ c: cStatic8080, label: "static #808080" });
  await clipShot(`${TAG}-3b-static-808080-desktop.png`, 0);

  await loadStatic(S18_INSET);
  const beforeStatic = await sizeOf(".n4 .t-button");
  await clipShot(`before-3b-static-808080-desktop.png`, 0);
  for (const k of ["w", "h", "x", "y", "ow", "oh", "cw", "ch"]) expect(afterStatic[k], `static ${k}`).toBe(beforeStatic[k]);

  // static has no #6b7280 button in the fixture (only a link). That's fine; template covers that ink/surface.

  const kinds = readFileSync(join(FIX, "a13-surfaces.kinds.css"), "utf8");
  const kindsInset = readFileSync(join(S18_INSET, "a13-surfaces.kinds.css"), "utf8");
  expect(kinds).toContain("border-color:var(--wb-a13-link)");
  expect(kinds).toContain("outline-offset:-1px");
  expect(kinds).not.toContain("box-shadow:inset 0 0 0 1px var(--wb-a13-link)");

  for (const [vp, w] of [["desktop", 1280], ["phone", 390]] as const) {
    for (const theme of ["light", "dark"] as const) {
      await loadTpl(kindsInset, w, theme);
      const beforeG = await sizeOf("#g");
      const beforeS = await sizeOf("#s");
      await shotSel(`before-3b-template-808080-${theme}-${vp}.png`, "[data-wb-ink=black]");
      await shotSel(`before-3b-template-6b7280-${theme}-${vp}.png`, "[data-wb-ink=white]");

      await loadTpl(kinds, w, theme);
      const afterG = await sizeOf("#g");
      const afterS = await sizeOf("#s");
      await shotSel(`${TAG}-3b-template-808080-${theme}-${vp}.png`, "[data-wb-ink=black]");
      await shotSel(`${TAG}-3b-template-6b7280-${theme}-${vp}.png`, "[data-wb-ink=white]");
      for (const k of ["w", "h", "x", "y", "ow", "oh", "cw", "ch"]) {
        expect(afterG[k], `${vp} ${theme} grey ${k}`).toBe(beforeG[k]);
        expect(afterS[k], `${vp} ${theme} slate ${k}`).toBe(beforeS[k]);
      }
      // outer edge is the ink, not the fill, on both surfaces and on a node with its own box-shadow
      later.push({ c: await assertOuterInk("#g", BG["#808080"], INK.black, `tpl #g ${vp} ${theme}`), label: `tpl #g ${vp} ${theme}` });
      later.push({ c: await assertOuterInk("#s", BG["#6b7280"], INK.white, `tpl #s ${vp} ${theme}`), label: `tpl #s ${vp} ${theme}` });
      later.push({ c: await assertOuterInk("#g-shadow", BG["#808080"], INK.black, `tpl #g-shadow ${vp} ${theme}`), label: `tpl shadow ${vp} ${theme}` });
      later.push({ c: await assertOuterInk("#s-shadow", BG["#6b7280"], INK.white, `tpl #s-shadow ${vp} ${theme}`), label: `tpl slate-shadow ${vp} ${theme}` });

      // focus-visible ring stays the 2 px / offset-2 A13 outline (not the 1 px rest outline)
      if (vp === "desktop" && theme === "light") {
        await b!.cdp.send("DOM.enable");
        await b!.cdp.send("CSS.enable");
        const doc = await b!.cdp.send("DOM.getDocument", { depth: -1 });
        const { nodeId } = await b!.cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#g" });
        await b!.cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["focus-visible"] });
        await sleep(150);
        const fo = await b!.cdp.eval<{ w: string; off: string; style: string; color: string }>(
          `(()=>{const s=getComputedStyle(document.getElementById('g'));return {w:s.outlineWidth,off:s.outlineOffset,style:s.outlineStyle,color:s.outlineColor}})()`,
        );
        expect(fo.style, "focus outline visible").not.toBe("none");
        expect(parseFloat(fo.w), `focus width ${fo.w}`).toBeGreaterThanOrEqual(2);
        expect(parseFloat(fo.off), `focus offset ${fo.off}`).toBeGreaterThanOrEqual(2);
        await b!.cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
      }
    }
  }
  console.log("S18.1 edge contrasts", later.map((x) => `${x.label}:${x.c.toFixed(3)}`).join(" | "));
}, 180000);

/** Tab to `sel` from a sentinel so Chromium applies :focus-visible (script .focus() would not). */
async function focusByTab(sel: string) {
  await b!.cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)throw new Error('missing '+${JSON.stringify(sel)});if(!el.hasAttribute('tabindex')&&el.tabIndex<0)el.tabIndex=0;const pre=document.getElementById('s18-pre-focus')||document.createElement('button');pre.id='s18-pre-focus';pre.type='button';pre.textContent='pre';pre.style.cssText='position:fixed;left:0;top:0;width:8px;height:8px;opacity:0';if(pre.parentNode!==el.parentNode||pre.nextElementSibling!==el)el.parentNode.insertBefore(pre,el);pre.focus();return document.activeElement&&document.activeElement.id})()`);
  await press(b!.cdp, "Tab", "Tab", 9);
  await sleep(150);
}

async function assertFocusRing(sel: string, label: string, opts: { ink: [number, number, number]; bg: [number, number, number]; noInkAtBoxEdge: boolean }) {
  const fo = await b!.cdp.eval<{ w: string; off: string; style: string; color: string; fv: boolean; active: boolean }>(
    `(()=>{const e=document.querySelector(${JSON.stringify(sel)});const s=getComputedStyle(e);return {w:s.outlineWidth,off:s.outlineOffset,style:s.outlineStyle,color:s.outlineColor,fv:e.matches(':focus-visible'),active:document.activeElement===e}})()`,
  );
  expect(fo.active, `${label}: keyboard Tab did not move focus to the button`).toBe(true);
  expect(fo.fv, `${label}: :focus-visible is not set`).toBe(true);
  expect(fo.style, `${label}: focus outline visible`).not.toBe("none");
  expect(parseFloat(fo.w), `${label}: focus ring width must be exactly 2 px, got ${fo.w}`).toBe(2);
  expect(parseFloat(fo.off), `${label}: focus ring offset must be exactly 2 px, got ${fo.off}`).toBe(2);
  // the resting 1 px / offset -1 outline must be gone — otherwise this is a doubled or replaced ring
  expect(parseFloat(fo.w) === 1 && parseFloat(fo.off) <= 0, `${label}: resting 1 px outline is still applied (width ${fo.w}, offset ${fo.off})`).toBe(false);

  // painted ring: 2 px outline at offset 2 starts 4 CSS px outside the border-box
  const pad = 8, scale = 3;
  const { runs } = await midLeftEdge(sel, pad, scale);
  const edge = firstNonBg(runs, opts.bg, scale);
  expect(edge, `${label}: no painted ring against the surface, runs=${JSON.stringify(runs)}`).not.toBeNull();
  expect(near(edge!.color, opts.ink, 20), `${label}: outer focus pixel ${JSON.stringify(edge!.color)} is not the ink`).toBe(true);
  expect(edge!.startCss, `${label}: focus ring should start ~4 px outside the box (pad ${pad}), got startCss=${edge!.startCss.toFixed(3)} (runs=${JSON.stringify(runs)})`).toBeGreaterThanOrEqual(pad - 4 - 0.75);
  expect(edge!.startCss, `${label}: focus ring starts at ${edge!.startCss.toFixed(3)} px, expected ~${pad - 4} (outside the box, not the resting edge)`).toBeLessThanOrEqual(pad - 4 + 0.75);
  // compile() static has no border: the box edge itself must not still be a 1 px ink outline
  if (opts.noInkAtBoxEdge) {
    let acc = 0;
    const atBox = runs.find((r) => {
      const start = acc / scale;
      acc += r.n;
      return start <= pad && pad < acc / scale;
    });
    expect(atBox, `${label}: no pixel at the box edge, runs=${JSON.stringify(runs)}`).toBeTruthy();
    const boxColor: [number, number, number] = [atBox!.r, atBox!.g, atBox!.b];
    expect(near(boxColor, opts.ink, 20), `${label}: box edge is still ink ${JSON.stringify(boxColor)} — the resting 1 px outline was not cleared (doubled ring)`).toBe(false);
  }
}

test("S18.1 3b focus: keyboard :focus-visible shows a 2 px ring at offset 2 on both button kinds, and the resting 1 px outline is gone (no doubled ring)", async () => {
  if (!CHROME) return;
  const kinds = readFileSync(join(FIX, "a13-surfaces.kinds.css"), "utf8");

  await b!.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await loadStatic(FIX);
  await focusByTab(".n4 .t-button");
  await assertFocusRing(".n4 .t-button", "compile() static", { ink: INK.black, bg: BG["#808080"], noInkAtBoxEdge: true });

  await loadTpl(kinds, 1280, "light");
  await focusByTab("#g");
  await assertFocusRing("#g", "template shadcn #g", { ink: INK.black, bg: BG["#808080"], noInkAtBoxEdge: false });
  await focusByTab("#s");
  await assertFocusRing("#s", "template shadcn #s", { ink: INK.white, bg: BG["#6b7280"], noInkAtBoxEdge: false });
}, 60000);
