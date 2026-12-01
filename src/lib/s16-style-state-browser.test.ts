// PHASE-11 S16 (RAM fix 3): the Style panel body is no longer remounted per selection (no key={node.id} on it); only
// the components that hold local state are keyed (style/state-key.tsx: by node, or by node + breakpoint + state for
// the number / unit / opacity / blur drafts) and SelectField closes its open list on a node change. Real headless
// Chromium (the S15 harness): for every stateful field, dirty it on node A (half-typed draft, open popover / dialog,
// link toggle, drag in progress, busy file pick), switch the selection to an IDENTICAL node B, and the whole page
// (panel + portals + body attributes) must equal a FRESH mount of B (the oracle). No blur before the snapshot, so a
// leaked draft is seen, not committed. The S15 tests (A→B→A, undo / redo, breakpoint, golden) stay as they are.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { join } from "node:path";
import { CHROME, bootBrowser, closeBrowser, mouse, openPage, press, sleep, type Browser } from "@/lib/cdp-kit.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { EMPTY } from "@/lib/a25-kinds.test";
import { createNode, insertNode } from "@/lib/document-ops";
import type { PageDocument } from "@/schema";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s15-style-browser-entry.tsx");
const BODY = `<div style="display:flex;height:760px"><div id="style" style="width:288px;height:760px;display:flex;flex-direction:column"></div></div>`;

/** Two identical nodes per kind (`<k>A`, `<k>B`), so anything left over from A shows on B. */
const PAIRS: [string, Parameters<typeof createNode>[0], Record<string, unknown>?][] = [
  ["h", "heading"],
  ["c", "container", { borderStyle: "dashed", borderWidth: 2, borderColor: "#333333", opacity: 0.8, boxShadow: [{ x: 0, y: 2, blur: 8, spread: 0, color: "#00000033" }] }],
  ["i", "image"],
  ["bt", "button"],
  ["in", "input"],
  ["se", "select"],
  ["ls", "list"],
  ["tb", "table"],
  ["ch", "chart"],
  ["ic", "icon"],
  ["av", "avatar"],
  ["cm", "command"],
];
export function s16Doc(): PageDocument {
  let d = EMPTY as PageDocument;
  let at = 0;
  for (const [k, type, style] of PAIRS)
    for (const s of ["A", "B"]) {
      const n = createNode(type);
      d = insertNode(d, { ...n, id: k + s, style: { ...(n.style ?? {}), ...(style ?? {}) } }, d.root, at++)!;
    }
  return d;
}

let b: Browser | null = null;
let css = "";
async function boot() {
  b = await bootBrowser(ENTRY, BODY, css);
  if (b.bundleError) throw new Error(b.bundleError);
}
beforeAll(async () => {
  if (!CHROME) return;
  css = await s14Css();
  await boot();
}, 120000);
afterAll(() => closeBrowser(b));

// S14.2 isolation: epoch guard + about:blank after a pass, restart after a failure.
const als = new AsyncLocalStorage<number>();
let epoch = 0;
let passed = true;
function live(): Browser {
  const mine = als.getStore();
  if (mine !== undefined && mine !== epoch) throw new Error("S16 stale test continuation (it failed or timed out earlier)");
  return b!;
}
const iso = (fn: () => Promise<void>) => async () => {
  if (!CHROME) return;
  const mine = ++epoch;
  passed = false;
  await als.run(mine, fn);
  passed = true;
};
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("reset timed out")), ms))]);
afterEach(async () => {
  epoch++;
  if (!CHROME || !b) return;
  if (passed) {
    const ok = await withTimeout(b.cdp.send("Page.navigate", { url: "about:blank" }), 5000).then(() => true, () => false);
    if (ok) return;
  }
  passed = true;
  await withTimeout(closeBrowser(b), 10000).catch(() => {});
  await boot();
}, 120000);

const cdp = () => live().cdp;
/** File pickers never answer, so ImageFileButton / AvatarFile stay busy. */
const TAURI_STUB = `window.__TAURI_INTERNALS__={invoke:()=>new Promise(()=>{}),transformCallback:()=>0,metadata:{currentWindow:{label:"main"},currentWebview:{label:"main"}}};`;
async function open(select: string, d: PageDocument = s16Doc()) {
  await openPage(live(), d, `try{localStorage.setItem("wb.locale","th")}catch{};window.__SELECT=${JSON.stringify(select)};${TAURI_STUB}`);
  await settle();
}
/** Wait until the whole page markup is stable (lazy chunks, effects, popover animations). */
async function settle() {
  let last = "";
  let same = 0;
  for (let i = 0; i < 160 && same < 3; i++) {
    await sleep(50);
    const h = await cdp().eval<string>(`document.body.outerHTML`).catch(() => "");
    same = h && h === last ? same + 1 : 0;
    last = h;
  }
}
const normIds = (s: string) => {
  const m = new Map<string, string>();
  return s.replace(/«[^»]+»|_r_[0-9a-z]+_|:r[0-9a-z]+:/g, (id) => {
    if (!m.has(id)) m.set(id, `«id${m.size}»`);
    return m.get(id)!;
  });
};
const sortAttrs = (s: string) =>
  s.replace(/<([a-z][\w-]*)((?:\s+[^\s=>"]+(?:="[^"]*")?)+)\s*>/g, (_, tag: string, attrs: string) => {
    const list = attrs.match(/[^\s=>"]+(?:="[^"]*")?/g)!;
    return `<${tag} ${list.sort().join(" ")}>`;
  });
type Snap = { html: string; values: string[][] };
/** The whole page — panel, portals (popovers, dialogs, select lists) and body attributes — WITHOUT blurring. */
async function snapAll(): Promise<Snap> {
  await settle();
  const html = await cdp().eval<string>(`document.body.outerHTML`);
  const values = await cdp().eval<string[][]>(
    `[...document.querySelectorAll('input,select,textarea,[role="slider"]')].map((e,i)=>[e.id||e.getAttribute('aria-label')||e.name||e.tagName+i,e.getAttribute('role')==='slider'?String(e.getAttribute('aria-valuenow')):(e.type==='checkbox'||e.type==='radio')?String(e.checked):e.value])`,
  );
  // A closed modal (Radix) leaves an empty style="" where it had set pointer-events: none; same rendering.
  return { html: sortAttrs(normIds(html.replace(/ style=""/g, ""))), values: JSON.parse(normIds(JSON.stringify(values))) };
}
const sel = (id: string) => cdp().eval(`(window.__stores.editor.getState().setSelectedNodeId(${JSON.stringify(id)}),1)`);
const doc = () => cdp().eval<PageDocument>(`window.__stores.projects.getState().openDocument`);
async function segment(i: number) {
  await cdp().eval(`(()=>{const items=[...document.querySelectorAll('#sf-breakpoint [role="radio"],#sf-breakpoint button')];items[${i}<0?items.length+${i}:${i}].click();return 1})()`);
  await settle();
}
const q = (s: string) => JSON.stringify(s);
/** Half-type into a field like a user (focus, select all, insert text), no Enter, no blur. */
async function draft(selector: string, text: string) {
  await cdp().eval(`(()=>{const e=document.querySelector(${q(selector)});e.scrollIntoView({block:"center"});e.focus();e.select&&e.select();return 1})()`);
  await cdp().send("Input.insertText", { text });
  await settle();
}
/** Click a button found by selector, or by its exact text when `text` is given. */
async function clickEl(selector: string, text?: string) {
  const n = await cdp().eval<number>(
    `(()=>{const l=[...document.querySelectorAll(${q(selector)})].filter(e=>${text === undefined ? "true" : `e.textContent.trim()===${q(text ?? "")}`});if(!l.length)return 0;l[0].scrollIntoView({block:"center"});l[0].click();return l.length})()`,
  );
  if (!n) throw new Error(`no element ${selector} ${text ?? ""}`);
  await settle();
}
/** Open a Radix Select from the keyboard (its trigger opens on pointerdown / Enter, not click). */
async function openSelect(selector: string) {
  await cdp().eval(`(()=>{const e=document.querySelector(${q(selector)});e.scrollIntoView({block:"center"});e.focus();return 1})()`);
  await press(cdp(), "Enter", "Enter", 13);
  await settle();
}
/** Press on a slider thumb and move 40px right WITHOUT releasing (a drag in progress). */
async function dragHold(selector: string) {
  const r = await cdp().eval<{ x: number; y: number }>(
    `(()=>{const e=document.querySelector(${q(selector)});e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
  );
  await mouse(cdp(), "mousePressed", r.x, r.y, 1, 1);
  for (let dx = 8; dx <= 40; dx += 8) await mouse(cdp(), "mouseMoved", r.x + dx, r.y, 0, 1);
  await settle();
  return () => mouse(cdp(), "mouseReleased", r.x + 40, r.y, 1, 0);
}
/** The oracle: a fresh page with the same document and selection (+ segment / the same prep clicks). */
async function fresh(select: string, seg = 0, prep?: () => Promise<unknown>): Promise<Snap> {
  const d = await doc();
  await open(select, d);
  if (seg) await segment(seg);
  if (prep) await prep();
  return snapAll();
}
/** Dirty a field on A and check it is gone on B (and that A was really dirtied: the page changed). */
async function cleanOnSwitch(a: string, bNode: string, dirty: () => Promise<unknown>) {
  await open(a);
  // Warm-up A→B→A: lazyNamed() swaps its React.lazy element for the resolved component on the first re-render after
  // the chunk loads, which remounts lazy sections ONCE; without this a missing key could hide behind that remount.
  await sel(bNode);
  await settle();
  await sel(a);
  const before = await snapAll();
  const release = await dirty();
  const dirtied = await snapAll();
  expect(dirtied).not.toEqual(before);
  await sel(bNode);
  const got = await snapAll();
  if (typeof release === "function") await release();
  const want = await fresh(bNode);
  expect(got.values).toEqual(want.values);
  expect(got.html).toEqual(want.html);
}

test("reports which browser the S16 tests used", () => {
  console.log(CHROME ? `s16: ${CHROME}` : "s16: NO headless Chromium, the behavioural tests are SKIPPED");
});

// ---- one case per stateful field: [test name, A, B, dirty step] ----
const CASES: [string, string, string, () => Promise<unknown>][] = [
  ["NumberField draft (font size)", "hA", "hB", () => draft("#sf-fontSize", "999")],
  ["UnitField pending px (image height auto→px)", "iA", "iB", async () => {
    await openSelect("#sf-height-unit");
    await cdp().eval(`(()=>{const o=[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent.trim()==="px");o.focus();return 1})()`);
    await press(cdp(), "Enter", "Enter", 13);
    await settle();
  }],
  ["OpacityField slider drag in progress", "cA", "cB", () => dragHold('[role="slider"][aria-label="ความทึบ"]')],
  ["BoxRow linked toggle (padding sides)", "hA", "hB", () => clickEl('[data-kbd-pane="style"] button[aria-label="แยกแต่ละด้าน"]')],
  ["ColorRow hex draft (text colour)", "hA", "hB", () => draft("#sf-color", "#abcdef")],
  ["ColorRow picker popover open", "hA", "hB", () => clickEl('button[aria-label="เลือกสี: สีตัวอักษร"]')],
  ["BorderExtras per-side panel open", "cA", "cB", () => clickEl('button[aria-label="เส้นขอบแยกด้าน"]')],
  ["BorderExtras per-corner panel open", "cA", "cB", () => clickEl('button[aria-label="มุมโค้งแยกมุม"]')],
  ["ShadowSubGroup open", "cA", "cB", () => clickEl('button[aria-controls="fx-shadow-body"]')],
  ["GradientSubGroup open", "cA", "cB", () => clickEl('button[aria-controls="fx-gradient-body"]')],
  ["EffectsCollapse open (transform)", "cA", "cB", () => clickEl('button[aria-controls="fx-transform-body"]')],
  ["TextPropField draft (image alt)", "iA", "iB", () => draft("#pf-alt", "half typed")],
  ["HrefField draft (button link)", "btA", "btB", () => draft("#pf-btn-href", "https://half")],
  ["HrefField page picker popover open", "btA", "btB", () => clickEl('button[aria-label="เลือกหน้า"]')],
  ["SuggestionsLinesRow draft", "inA", "inB", () => draft("#pf-suggestions", "a\nb")],
  ["ImageFileButton busy (file pick pending)", "iA", "iB", () => clickEl("#pf-src")],
  ["StaticItemsEditor draft", "cmA", "cmB", () => draft("#pf-static-items", "x\ny")],
  ["ListPropsEditor draft", "lsA", "lsB", () => draft("#pf-list-items", "x\ny")],
  ["TablePropsEditor dialog open", "tbA", "tbB", () => clickEl('[data-kbd-pane="style"] button', "แก้ไขตาราง")],
  ["ChartPropsEditor dialog open", "chA", "chB", () => clickEl('[data-kbd-pane="style"] button', "ข้อมูลกราฟ")],
  ["IconPicker search query", "icA", "icB", () => draft('[data-kbd-pane="style"] input[type="search"]', "arr")],
  ["OptionsLinesRow draft (select options)", "seA", "seB", () => draft("#p6-options", "x\ny")],
  ["AvatarFile busy (file pick pending)", "avA", "avB", () => clickEl("#pf-avatar")],
  ["PresetPicker popover open", "cA", "cB", () => clickEl('[data-kbd-pane="style"] button[aria-haspopup="dialog"]', "พรีเซ็ต")],
  ["PresetPicker save dialog open", "cA", "cB", () => clickEl('[data-kbd-pane="style"] button', "บันทึกเป็นพรีเซ็ต")],
  ["SelectField open list closes (font family)", "hA", "hB", () => openSelect("#sf-fontFamily")],
];
for (const [name, a, bNode, dirty] of CASES)
  test(`S16 clean after A→B: ${name}`, iso(() => cleanOnSwitch(a, bNode, dirty)), 90000);

// ---- drafts that depend on the breakpoint / state are keyed by them too ----
test(
  "S16 clean after a breakpoint switch: NumberField draft (font size, desktop → phone)",
  iso(async () => {
    // "999" is out of range (max 200), so it stays a LOCAL draft: NumberField writes only valid in-range text while
    // typing (an in-range "77" would already be in the document and prove nothing).
    const fs = () => cdp().eval<string>(`document.getElementById("sf-fontSize").value`);
    const docFs = () => cdp().eval<number>(`window.__stores.projects.getState().openDocument.nodes.hA.style.fontSize`);
    await open("hA");
    const saved = await fs();
    const savedDoc = await docFs();
    await draft("#sf-fontSize", "999");
    expect(await fs()).toBe("999"); // the half-typed draft is really there …
    expect(await docFs()).toBe(savedDoc); // … and only local
    await segment(-1);
    expect(await fs()).toBe(saved); // gone after the switch …
    expect(await docFs()).toBe(savedDoc); // … and not committed
    const got = await snapAll();
    const want = await fresh("hA", -1);
    expect(got.values).toEqual(want.values);
    expect(got.html).toEqual(want.html);
  }),
  90000,
);
test(
  "S16 clean after a breakpoint switch: BlurSlider drag in progress (shadow blur)",
  iso(async () => {
    const openShadow = () => clickEl('button[aria-controls="fx-shadow-body"]');
    await open("cA");
    await openShadow();
    const release = await dragHold('#fx-shadow-body [role="slider"]');
    await segment(-1);
    const got = await snapAll();
    await release();
    const want = await fresh("cA", -1, openShadow);
    expect(got.values).toEqual(want.values);
    expect(got.html).toEqual(want.html);
  }),
  90000,
);
test(
  "S16 clean after a state switch: NumberField draft (font size, normal → hover)",
  iso(async () => {
    await open("hA");
    await draft("#sf-fontSize", "999"); // out of range → local draft only (see the breakpoint test)
    expect(await cdp().eval<string>(`document.getElementById("sf-fontSize").value`)).toBe("999");
    await cdp().eval(`(window.__stores.editor.getState().setForceDisplayState("hover"),1)`);
    const got = await snapAll();
    expect(got.values.some(([, v]) => v === "999")).toBe(false); // no field shows the draft on the hover state
    const want = await fresh("hA", 0, async () => {
      await cdp().eval(`(window.__stores.editor.getState().setForceDisplayState("hover"),1)`);
      await settle();
    });
    expect(got.values).toEqual(want.values);
    expect(got.html).toEqual(want.html);
  }),
  90000,
);

// ---- the heavy stateless tree stays mounted across selection changes ----
test(
  "S16 the panel body and its stateless rows stay mounted on a selection change",
  iso(async () => {
    await open("hA");
    await cdp().eval(`(()=>{const p=document.querySelector('[data-kbd-pane="style"] .overflow-auto');p.__s16=1;document.getElementById("sf-fontFamily").__s16=1;return 1})()`);
    await sel("hB");
    await settle();
    expect(
      await cdp().eval<number[]>(`[document.querySelector('[data-kbd-pane="style"] .overflow-auto').__s16||0,document.getElementById("sf-fontFamily").__s16||0]`),
    ).toEqual([1, 1]);
  }),
  60000,
);
test(
  "S16 the panel scroll goes back to the top on a selection change (as the old remount did), not on a breakpoint switch",
  iso(async () => {
    const SC = `document.querySelector('[data-kbd-pane="style"] .overflow-auto')`;
    await open("cA");
    await cdp().eval(`(${SC}.scrollTop=400,1)`);
    expect(await cdp().eval<number>(`${SC}.scrollTop`)).toBeGreaterThan(0);
    await sel("cB");
    await settle();
    expect(await cdp().eval<number>(`${SC}.scrollTop`)).toBe(0);
    await cdp().eval(`(${SC}.scrollTop=400,1)`);
    const kept = await cdp().eval<number>(`${SC}.scrollTop`);
    expect(kept).toBeGreaterThan(0); // a real, non-zero scroll position on cB …
    await segment(-1); // … desktop → phone on the same node …
    expect(await cdp().eval<number>(`${SC}.scrollTop`)).toBe(kept); // … is kept
  }),
  60000,
);
test(
  "S16 an open Shadow/Gradient sub-group stays open across a breakpoint switch on the same node",
  iso(async () => {
    const state = () =>
      cdp().eval<string[]>(
        `["fx-shadow-body","fx-gradient-body"].map(id=>{const t=document.querySelector('button[aria-controls="'+id+'"]');return id+":"+(t&&t.getAttribute("aria-expanded"))+":"+(document.getElementById(id)?"body":"none")})`,
      );
    const open2 = ["fx-shadow-body:true:body", "fx-gradient-body:true:body"];
    await open("cA");
    // Warm-up (see cleanOnSwitch): the first re-render after the effects chunk loads remounts lazy sections once
    // (lazyNamed, FOLLOWUPS Low); do it before the check so only the keys are tested.
    await segment(-1);
    await segment(0);
    expect(await state()).toEqual(["fx-shadow-body:false:none", "fx-gradient-body:false:none"]);
    await clickEl('button[aria-controls="fx-shadow-body"]');
    await clickEl('button[aria-controls="fx-gradient-body"]');
    expect(await state()).toEqual(open2);
    await segment(-1); // desktop → phone
    expect(await state()).toEqual(open2);
    await segment(0); // phone → desktop
    expect(await state()).toEqual(open2);
  }),
  60000,
);
