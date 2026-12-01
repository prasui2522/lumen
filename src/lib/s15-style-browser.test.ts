// PHASE-11 S15 (RAM fix 2): the Style panel subscribes narrowly (selected node, page meta, a locked boolean) instead of
// the whole document, its sections / state bar are memoised and its static icons hoisted, with NO visible change.
// Real headless Chromium with the app's real Tailwind CSS, driven through the real stores and trusted CDP input:
// markup byte-identical to 5d3dffc (golden s15-style-golden.json, EN + TH, several node kinds, phone segment, hover
// state, locked), and every Style field shows the right value after selection changes A→B→A, half-typed drafts,
// multi-field edits, inline (content) edits, undo / redo and edits elsewhere: the live panel must equal a FRESH mount
// of the same document + selection (the oracle). Render counts pin the memo / selector behaviour. Isolation is the
// S14.2 pattern (epoch guard + about:blank reset, browser restart after a failure). Regenerate the golden only for an
// intended Style panel markup change (S15_WRITE_GOLDEN=1).
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, bootBrowser, closeBrowser, openPage, press, sleep, type Browser } from "@/lib/cdp-kit.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { EMPTY } from "@/lib/a25-kinds.test";
import { createNode, insertNode } from "@/lib/document-ops";
import type { PageDocument } from "@/schema";

const SRC = join(import.meta.dir, "..");
const ENTRY = join(SRC, "components", "editor", "s15-style-browser-entry.tsx");
const BODY = `<div style="display:flex;height:760px"><div id="style" style="width:288px;height:760px;display:flex;flex-direction:column"></div></div>`;
const GOLDEN_FILE = join(import.meta.dir, "s15-style-golden.json");
const WRITE = process.env.S15_WRITE_GOLDEN === "1";
const GOLDEN: Record<string, string> = existsSync(GOLDEN_FILE) ? JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) : {};

/** page > [section s1 > (heading h1, text t1, button b1, container c1 > image i1)], text t2 (locked). Styled so most fields are set. */
export function s15Doc(): PageDocument {
  const mk = <T extends Parameters<typeof createNode>[0]>(type: T, id: string, extra: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
    const n = createNode(type);
    return { ...n, ...extra, id, style: { ...(n.style ?? {}), ...((extra.style as object) ?? {}) }, props: { ...n.props, ...props } as typeof n.props };
  };
  let d = EMPTY as PageDocument;
  d = insertNode(d, mk("section", "s1", { style: { padding: { t: 24, b: 24 }, backgroundColor: "#f5f5f5" }, styleBreakpoints: { phone: { padding: 8 } } }), d.root, 0)!;
  d = insertNode(d, mk("heading", "h1", { style: { fontSize: 40, color: "#112233", textAlign: "center" }, states: { hover: { color: "#ff0000" } } }, { content: "Hello heading", level: 2 }), "s1", 0)!;
  d = insertNode(d, mk("text", "t1", { style: { fontWeight: 700, lineHeight: 1.6 } }, { content: "Body text" }), "s1", 1)!;
  d = insertNode(d, mk("button", "b1", { style: { borderRadius: 12, backgroundColor: "#0055ff" } }, { label: "Go" }), "s1", 2)!;
  d = insertNode(d, mk("container", "c1", { style: { borderStyle: "dashed", borderWidth: 2, borderColor: "#333333", width: 240, opacity: 0.8, overflow: "hidden" } }), "s1", 3)!;
  d = insertNode(d, mk("image", "i1", { style: { borderRadius: 6 } }), "c1", 0)!;
  d = insertNode(d, mk("text", "t2", { locked: true }, { content: "Locked text" }), d.root, 1)!;
  return d;
}

// Render counter (installed before React loads): names of function components that RENDERED in a commit (React's
// PerformedWork flag on fibers reached this commit; untouched subtrees are skipped like React DevTools does), each
// as "Name|<aria-controls or aria-label of the nearest host element above it>".
const RENDER_HOOK = `window.__s15r={on:false,names:[]};window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,isDisabled:false,renderers:new Map(),inject(r){this.renderers.set(this.renderers.size+1,r);return this.renderers.size},checkDCE(){},onScheduleFiberRoot(){},onCommitFiberUnmount(){},onPostCommitFiberRoot(){},onCommitFiberRoot(id,root){if(!window.__s15r.on)return;
const nm=(f)=>{const t=f.type;if(!t)return "?";if(t.displayName)return t.displayName;if(t.name)return t.name;if(t.type)return t.type.displayName||t.type.name||"?";if(t.render)return t.render.displayName||t.render.name||"?";return "?"};
const host=(f)=>{for(let h=f.return;h;h=h.return)if(h.tag===5){const p=h.memoizedProps||{};return p["aria-controls"]||p["aria-label"]||""}return ""};
const walk=(f)=>{const p=f.alternate;if(p&&f.child===p.child)return;for(let c=f.child;c;c=c.sibling){if((c.tag===0||c.tag===11||c.tag===14||c.tag===15)&&(!c.alternate||(c.flags&1)))window.__s15r.names.push(nm(c)+"|"+host(c));walk(c);}};walk(root.current);}};`;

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

// S14.2 isolation (see s14-layers-browser.test.ts): epoch guard + about:blank after a pass, restart after a failure.
const als = new AsyncLocalStorage<number>();
let epoch = 0;
let passed = true;
function live(): Browser {
  const mine = als.getStore();
  if (mine !== undefined && mine !== epoch) throw new Error("S15 stale test continuation (it failed or timed out earlier)");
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
type Opts = { loc?: "en" | "th"; doc?: PageDocument; select?: string | null };
async function open({ loc = "en", doc = s15Doc(), select = "h1" }: Opts = {}) {
  await openPage(live(), doc, `try{localStorage.setItem("wb.locale","${loc}")}catch{};window.__SELECT=${JSON.stringify(select)};${RENDER_HOOK}`);
  await settle();
}
const PANEL = `document.querySelector('[data-kbd-pane="style"]')`;
/** Wait until the panel markup is stable (lazy sections resolved, effects flushed). */
async function settle() {
  let last = "";
  let same = 0;
  for (let i = 0; i < 120 && same < 3; i++) {
    await sleep(50);
    const h = await cdp().eval<string>(`${PANEL}?${PANEL}.outerHTML:""`).catch(() => "");
    same = h && h === last ? same + 1 : 0;
    last = h;
  }
}
const html = () => cdp().eval<string>(`${PANEL}.outerHTML`);
/** Live values of every control (value / checked are properties, not always in the markup). */
const values = () =>
  cdp().eval<string[][]>(`[...${PANEL}.querySelectorAll('input,select,textarea')].map((e,i)=>[e.id||e.getAttribute('aria-label')||e.name||e.tagName+i,(e.type==='checkbox'||e.type==='radio')?String(e.checked):e.value])`);
/** React useId values come from a global counter, so a fresh mount numbers them differently; renumber by first use. */
const normIds = (s: string) => {
  const m = new Map<string, string>();
  return s.replace(/«[^»]+»|_r_[0-9a-z]+_|:r[0-9a-z]+:/g, (id) => {
    if (!m.has(id)) m.set(id, `«id${m.size}»`);
    return m.get(id)!;
  });
};
/** An attribute added on update is serialised after the ones set at mount; sort attributes for the oracle comparison
 * (the golden test compares raw bytes). */
const sortAttrs = (s: string) =>
  s.replace(/<([a-z][\w-]*)((?:\s+[^\s=>"]+(?:="[^"]*")?)+)\s*>/g, (_, tag: string, attrs: string) => {
    const list = attrs.match(/[^\s=>"]+(?:="[^"]*")?/g)!;
    return `<${tag} ${list.sort().join(" ")}>`;
  });
type Snap = { html: string; values: string[][] };
async function snap(): Promise<Snap> {
  await cdp().eval(`(document.activeElement&&document.activeElement.blur(),1)`);
  await settle();
  return { html: sortAttrs(normIds(await html())), values: JSON.parse(normIds(JSON.stringify(await values()))) };
}
const sel = (id: string | null) => cdp().eval(`(window.__stores.editor.getState().setSelectedNodeId(${JSON.stringify(id)}),1)`);
const doc = () => cdp().eval<PageDocument>(`window.__stores.projects.getState().openDocument`);
const undo = () => cdp().eval(`(window.__history.undo(),1)`);
const redo = () => cdp().eval(`(window.__history.redo(),1)`);
const setState = (s: string | null) => cdp().eval(`(window.__stores.editor.getState().setForceDisplayState(${JSON.stringify(s)}),1)`);
/** Apply a document edit the way the canvas / inline editor do (updateOpenDocument with structural sharing: only the
 * nodes touched through `n(id)` get new objects), from page JS. */
const edit = (js: string) =>
  cdp().eval(`(()=>{const s=window.__stores.projects;const o=s.getState().openDocument;const d={...o,nodes:{...o.nodes}};const n=(id)=>(d.nodes[id]=structuredClone(o.nodes[id]));${js};s.getState().updateOpenDocument(d);return 1})()`);
/** Click a segment of the breakpoint switch by its position (0 desktop … last phone). */
async function segment(i: number) {
  await cdp().eval(`(()=>{const items=[...document.querySelectorAll('#sf-breakpoint [role="radio"],#sf-breakpoint button')];items[${i}<0?items.length+${i}:${i}].click();return 1})()`);
  await settle();
}
/** Type into a field like a user: focus, select all, insert text, optionally commit with Enter. */
async function type(selector: string, text: string, commit = true) {
  await cdp().eval(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();e.select&&e.select();return 1})()`);
  await cdp().send("Input.insertText", { text });
  if (commit) await press(cdp(), "Enter", "Enter", 13);
  await sleep(80);
}
/** The oracle: a fresh page with the same document, selection, segment and state. */
async function fresh(select: string | null, seg = 0, state: string | null = null, loc: "en" | "th" = "en"): Promise<Snap> {
  const d = await doc();
  await open({ loc, doc: d, select });
  if (seg) await segment(seg);
  if (state) {
    await setState(state);
    await settle();
  }
  return snap();
}
const renders = async (fn: () => Promise<unknown>) => {
  await cdp().eval(`window.__s15r.names=[];window.__s15r.on=true`);
  await fn();
  await settle();
  return cdp().eval<string[]>(`(window.__s15r.on=false,[...new Set(window.__s15r.names)].sort())`);
};

test("reports which browser the S15 tests used", () => {
  console.log(CHROME ? `s15: ${CHROME}` : "s15: NO headless Chromium, the behavioural tests are SKIPPED");
});

// ---- golden: markup byte-identical to 5d3dffc ----
const CASES: { key: string; loc: "en" | "th"; select: string | null; seg?: number; state?: string }[] = [
  { key: "en-none", loc: "en", select: null },
  { key: "en-root", loc: "en", select: "root" },
  { key: "en-s1", loc: "en", select: "s1" },
  { key: "en-s1-phone", loc: "en", select: "s1", seg: -1 },
  { key: "en-h1", loc: "en", select: "h1" },
  { key: "en-h1-hover", loc: "en", select: "h1", state: "hover" },
  { key: "en-t1", loc: "en", select: "t1" },
  { key: "en-b1", loc: "en", select: "b1" },
  { key: "en-c1", loc: "en", select: "c1" },
  { key: "en-i1", loc: "en", select: "i1" },
  { key: "en-t2-locked", loc: "en", select: "t2" },
  { key: "th-h1", loc: "th", select: "h1" },
  { key: "th-c1", loc: "th", select: "c1" },
];
test(
  "Style panel markup is byte-identical to the pre-S15 golden (EN + TH, kinds, phone, hover, locked)",
  iso(async () => {
    const got: Record<string, string> = {};
    for (const c of CASES) {
      await open({ loc: c.loc, select: c.select });
      if (c.seg) await segment(c.seg);
      if (c.state) {
        await setState(c.state);
        await settle();
      }
      got[c.key] = await html();
    }
    if (WRITE) {
      writeFileSync(GOLDEN_FILE, JSON.stringify(got, null, 1) + "\n");
      return;
    }
    for (const c of CASES) expect({ k: c.key, h: got[c.key] }).toEqual({ k: c.key, h: GOLDEN[c.key] });
  }),
  240000,
);

// ---- every Style field shows the right value (live panel === fresh mount of the same state) ----
async function expectFresh(select: string | null, seg = 0, state: string | null = null) {
  const liveSnap = await snap();
  const want = await fresh(select, seg, state);
  if (process.env.S15_DUMP && liveSnap.html !== want.html) {
    writeFileSync(join(process.env.S15_DUMP, "live.html"), liveSnap.html.replace(/></g, ">\n<"));
    writeFileSync(join(process.env.S15_DUMP, "fresh.html"), want.html.replace(/></g, ">\n<"));
  }
  expect(liveSnap.values).toEqual(want.values);
  expect(liveSnap.html).toEqual(want.html);
}
const val = (id: string) => cdp().eval<string>(`document.getElementById(${JSON.stringify(id)}).value`);
const setSelect = (selector: string, v: string) =>
  cdp().eval(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`);
/** The container's gap is a layout prop (props.gap), not a style key. */
const gapOf = (d: PageDocument) => (d.nodes.c1.props as { gap?: number }).gap;
const step = async (fn: () => Promise<unknown>) => {
  await fn();
  await settle();
};

test(
  "selection A→B→A (desktop): every field shows A's values again",
  iso(async () => {
    await open({ select: "h1" });
    const a = await snap();
    await step(() => sel("t1"));
    expect((await snap()).html).not.toEqual(a.html);
    await step(() => sel("h1"));
    expect(await snap()).toEqual(a);
    await expectFresh("h1");
  }),
  60000,
);
test(
  "selection A→B→A on the phone segment and on the hover state",
  iso(async () => {
    await open({ select: "h1" });
    await segment(-1);
    await step(() => sel("s1"));
    await step(() => sel("h1"));
    await expectFresh("h1", -1);
    await open({ select: "h1" });
    await step(() => setState("hover"));
    await step(() => edit(`n("h1").states.hover.color="#00ff00"`)); // an edit keeps the state
    await expectFresh("h1", 0, "hover");
    await open({ doc: await doc(), select: "h1" });
    await step(() => setState("hover"));
    await step(() => sel("b1"));
    await step(() => setState("hover"));
    await step(() => sel("h1")); // a selection change clears the state (editor store)
    await expectFresh("h1", 0, null);
  }),
  60000,
);
test(
  "selection across kinds (container → image → container → locked text → none → container)",
  iso(async () => {
    await open({ select: "c1" });
    const c = await snap();
    for (const id of ["i1", "c1", "t2", null, "c1"]) await step(() => sel(id));
    expect(await snap()).toEqual(c);
    await step(() => sel("t2"));
    await expectFresh("t2");
  }),
  60000,
);
test(
  "a half-typed draft never shows on another node, and the field matches the document after A→B→A",
  iso(async () => {
    await open({ select: "c1" });
    const before = await val("sf-width");
    await type("#sf-width", "999", false);
    expect(await val("sf-width")).toBe("999");
    await step(() => sel("t1"));
    expect(await val("sf-width")).not.toBe("999");
    await step(() => sel("c1"));
    expect(await val("sf-width")).toBe(String((await doc()).nodes.c1.style?.width ?? ""));
    void before;
    await expectFresh("c1");
  }),
  60000,
);
test(
  "multi-field edits (number, padding, layout prop, native select), then A→B→A",
  iso(async () => {
    await open({ select: "c1" });
    await type("#sf-width", "320");
    await type("#sf-fontSize", "18");
    await type("#sf-padding", "12");
    await type("#sf-gap", "6");
    await setSelect("select:has(option[value='pointer'])", "pointer");
    await settle();
    const s = (await doc()).nodes.c1.style!;
    expect([s.width, s.fontSize, s.padding, gapOf(await doc()), s.cursor]).toEqual([320, 18, 12, 6, "pointer"]);
    const edited = await snap();
    await step(() => sel("h1"));
    await step(() => sel("c1"));
    expect(await snap()).toEqual(edited);
    await expectFresh("c1");
  }),
  90000,
);
test(
  "undo / redo: fields follow every step, also when undoing with another node selected",
  iso(async () => {
    await open({ select: "c1" });
    const s0 = await snap();
    await type("#sf-width", "320");
    await type("#sf-fontSize", "18");
    const s2 = await snap();
    expect(s2).not.toEqual(s0);
    await step(undo);
    expect((await doc()).nodes.c1.style?.fontSize).not.toBe(18);
    await step(undo);
    expect((await doc()).nodes.c1.style?.width).toBe(240);
    expect(await snap()).toEqual(s0);
    await step(redo);
    await step(redo);
    expect(await snap()).toEqual(s2);
    await step(() => sel("h1"));
    await step(undo); // undo while another node is selected, then come back
    await step(() => sel("c1"));
    expect((await doc()).nodes.c1.style?.fontSize).not.toBe(18);
    await step(redo);
    await step(undo);
    await expectFresh("c1");
  }),
  90000,
);
test(
  "inline (content) edit and edits elsewhere: content, page lock (+undo), page dark mode, page default colours, a sibling's text",
  iso(async () => {
    await open({ select: "t1" });
    await step(() => edit(`n("t1").props.content="Edited body"`));
    await expectFresh("t1");
    await open({ select: "c1" });
    await step(() => edit(`n("root").locked=true`));
    expect(await cdp().eval<boolean>(`!!${PANEL}.querySelector('svg.lucide-lock')`)).toBe(true);
    await expectFresh("c1");
    await open({ select: "c1" });
    await step(() => edit(`n("root").locked=true`));
    await step(undo);
    expect(await cdp().eval<boolean>(`!!${PANEL}.querySelector('svg.lucide-lock')`)).toBe(false);
    await expectFresh("c1");
    await open({ select: "root" });
    await step(() => edit(`d.meta={...d.meta,darkMode:"auto"}`));
    await expectFresh("root");
    // page default colours feed the shown (resolved) values: an A13 page swaps the default button background
    await open({ select: "b1" });
    await step(() => edit(`n("b1").style={borderRadius:12}`));
    const bg = await val("sf-backgroundColor");
    await step(() => edit(`d.meta={...d.meta,defaultColors:"a13"}`));
    expect(await val("sf-backgroundColor")).not.toBe(bg);
    await expectFresh("b1");
    await open({ select: "c1" });
    await step(() => edit(`n("b1").props.label="Go now"`));
    await expectFresh("c1");
  }),
  90000,
);

// ---- render counts (memo / selectors) ----
const names = (r: string[]) => [...new Set(r.map((x) => x.split("|")[0]))].sort();
test(
  "edits to other nodes (a label, a style) render nothing in the Style panel",
  iso(async () => {
    await open({ select: "c1" });
    expect(await renders(() => edit(`n("b1").props.label="Go now"`))).toEqual([]);
    expect(await renders(() => edit(`n("t2").style={...n("t2").style,fontSize:30}`))).toEqual([]);
    await expectFresh("c1");
  }),
  60000,
);
test(
  "the selected node's own edit re-renders the sections but not the state bar; a segment switch skips the props sections",
  iso(async () => {
    await open({ select: "c1" });
    const own = names(await renders(() => type("#sf-width", "300")));
    expect(own).toContain("PanelBody");
    expect(own.some((n) => n.startsWith("StyleSection"))).toBe(true);
    expect(own.filter((n) => n.startsWith("StateBar"))).toEqual([]);
    const seg = names(await renders(() => segment(-1)));
    expect(seg.some((n) => n.startsWith("StateBar"))).toBe(true);
    // (prefix match: the bundler may suffix a component's function name, e.g. StateBar2)
    for (const n of ["NodePropsSection", "DbBindingSection", "PresetPicker"]) expect({ n, rendered: seg.some((x) => x.startsWith(n)) }).toEqual({ n, rendered: false });
  }),
  60000,
);
test(
  "static icons (section chevrons, reset, link / unlink) are not re-rendered when their row re-renders",
  iso(async () => {
    await open({ select: "c1" });
    const r = await renders(() => segment(-1));
    expect(r.some((x) => x.startsWith("StyleSection"))).toBe(true);
    expect(r.some((x) => x.startsWith("FieldRow"))).toBe(true);
    // S16: the box / border-extras rows hold per-breakpoint state and are keyed by breakpoint, so a breakpoint switch
    // MOUNTS their link icons afresh (not a re-render); those icons are checked on the own-field edit below.
    const icons = r.filter((x) => /^(ChevronDown|ChevronRight)\|sf-sec-|^RotateCcw\|/.test(x));
    expect(icons).toEqual([]);
    // an edit of an already-overridden field re-renders every row on desktop, where the reset buttons show
    await segment(0);
    const own = await renders(() => type("#sf-width", "300"));
    expect(own.some((x) => x.startsWith("FieldRow"))).toBe(true);
    expect(await cdp().eval<number>(`${PANEL}.querySelectorAll('svg.lucide-rotate-ccw').length`)).toBeGreaterThan(0);
    expect(own.filter((x) => /^RotateCcw\||^(Link2|Unlink2)\||^(ChevronDown|ChevronRight)\|sf-sec-/.test(x))).toEqual([]);
  }),
  60000,
);
