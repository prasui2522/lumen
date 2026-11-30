// PHASE-11 S14 (fix 1): the Layers panel uses ONE shared context menu + memoised rows. Behaviour parity in a REAL
// headless Chromium with the app's real Tailwind CSS (s14-fixture.test.ts), driven with trusted CDP input:
// markup byte-identical to 51925e3 (golden s14-layers-golden.json, EN + TH, menu closed / open, the menu itself),
// right-click / Shift+F10 / ContextMenu key open the menu for the right row, actions hit the right node, Esc closes,
// focus returns to the row, arrow keys, rename, reorder, lock, selection sync with the canvas, and rows re-render
// when (and only when) their own node changes. S14.1: the touch / pen long-press (700 ms, one delegated handler) with
// synthetic pointer events, and a Designer check that the menu always acts on the row that opened it. S14.2: each test
// is isolated (epoch guard + afterEach page reset, browser restart after a failure), see live() below. The golden was captured from the pre-S14 panel; regenerate it only
// for an intended row/menu markup change.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, bootBrowser, click, closeBrowser, openPage, press, rectOf, sleep, type Browser, type Rect } from "@/lib/cdp-kit.test";
import { S14_BODY, S14_ENTRY, s14Css, s14Doc } from "@/lib/s14-fixture.test";

const GOLDEN = JSON.parse(readFileSync(join(import.meta.dir, "s14-layers-golden.json"), "utf8")) as Record<string, string>;

// Render counter (installed before React loads): ids of LayerRow-level fibers whose props object changed in a commit
// (a memo bail-out reuses the previous props object). `window.__s14r.on` gates recording.
const RENDER_HOOK = `window.__s14r={on:false,ids:[]};window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,isDisabled:false,renderers:new Map(),inject(r){this.renderers.set(this.renderers.size+1,r);return this.renderers.size},checkDCE(){},onScheduleFiberRoot(){},onCommitFiberUnmount(){},onPostCommitFiberRoot(){},onCommitFiberRoot(id,root){if(!window.__s14r.on)return;const walk=(f)=>{for(;f;f=f.sibling){const p=f.memoizedProps;if(typeof f.type==="string"&&p&&p["data-layer-row"]===true){const c=f.return;if(c&&(c.alternate===null||c.memoizedProps!==c.alternate.memoizedProps))window.__s14r.ids.push(p["data-layer-id"]);}else walk(f.child);}};walk(root.current.child);}};`;

let b: Browser | null = null;
let css = "";
async function boot() {
  b = await bootBrowser(S14_ENTRY, S14_BODY, css);
  if (b.bundleError) throw new Error(b.bundleError);
}
beforeAll(async () => {
  if (!CHROME) return;
  css = await s14Css();
  await boot();
}, 120000);
afterAll(() => closeBrowser(b));

/**
 * S14.2 isolation. A failed test (an assertion, or bun's per-test timeout, after which bun does NOT stop the test's
 * async chain) must not leak into the next one. Each test body runs under its own epoch (AsyncLocalStorage); the
 * browser is reachable only through live(), which throws for a stale epoch, so a timed-out chain dies at its next
 * step instead of driving the next test's page. afterEach then resets: after a pass, the page is navigated to
 * about:blank (unmounts both React roots, drops the stores, portals / menus, timers and focus with the document);
 * after a failure, the whole browser is restarted, since a wedged CDP session or held input cannot be trusted.
 */
const als = new AsyncLocalStorage<number>();
let epoch = 0;
let passed = true;
function live(): Browser {
  const mine = als.getStore();
  if (mine !== undefined && mine !== epoch) throw new Error("S14 stale test continuation (it failed or timed out earlier)");
  return b!;
}
const iso = (fn: () => Promise<void>) => async () => {
  const mine = ++epoch;
  passed = false;
  await als.run(mine, fn);
  passed = true;
};
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("reset timed out")), ms))]);
afterEach(async () => {
  epoch++; // invalidate the finished (or abandoned) test's chain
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
async function open(loc: "en" | "th" = "en", select: string | null = "t1") {
  await openPage(live(), s14Doc(), `try{localStorage.setItem("wb.locale","${loc}")}catch{};window.__SELECT=${JSON.stringify(select)};${RENDER_HOOK}`);
}
/** Poll a page condition (robust under load instead of fixed sleeps); resolves false on timeout. */
async function until(js: string, ms = 3000): Promise<boolean> {
  for (let i = 0; i < ms / 25; i++) {
    if (await cdp().eval<boolean>(`!!(${js})`).catch(() => false)) return true;
    await sleep(25);
  }
  return false;
}
const MENU_OPEN = `[...document.querySelectorAll('[role="menu"]')].some(e=>e.dataset.state==="open")`;
const MENU_GONE = `!document.querySelector('[role="menu"]')`;
const row = (id: string) => `[data-layer-row][data-layer-id="${id}"]`;
const listHtml = () => cdp().eval<string>(`document.querySelector('[data-kbd-scope="layers"]').outerHTML`);
async function rightClick(x: number, y: number) {
  await cdp().send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
  await cdp().send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 });
  await cdp().send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1 });
  await sleep(60);
}
async function rightClickRow(id: string, dx = 60): Promise<Rect> {
  const r = await rectOf(cdp(), row(id));
  await rightClick(r.x + dx, r.y + r.h / 2);
  await until(`${MENU_OPEN}&&document.querySelector('${row(id)}').dataset.state==="open"`);
  await sleep(120); // let the open animation settle before reading positions
  return r;
}
type Menu = { open: boolean; items: { text: string; disabled: boolean }[]; rect: Rect | null; openRows: string[] };
const menu = () =>
  cdp().eval<Menu>(`(()=>{const m=[...document.querySelectorAll('[role="menu"]')].filter(e=>e.dataset.state==="open");const el=m[0];
    const r=el?el.getBoundingClientRect():null;
    return {open:m.length===1,items:el?[...el.querySelectorAll('[role="menuitem"]')].map(i=>({text:i.firstChild.textContent,disabled:i.hasAttribute('data-disabled')})):[],
      rect:r?{x:r.x,y:r.y,w:r.width,h:r.height}:null,openRows:[...document.querySelectorAll('[data-layer-row][data-state="open"]')].map(e=>e.dataset.layerId)}})()`);
async function pick(text: string) {
  const r = await cdp().eval<Rect>(`(()=>{const i=[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(e=>e.firstChild.textContent===${JSON.stringify(text)});const r=i.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
  await click(cdp(), r.x + r.w / 2, r.y + r.h / 2);
  await until(MENU_GONE);
  await sleep(150); // focus restore runs in a rAF after close
}
type St = { sel: string | null; editing: string | null; active: string | null; kids: string[]; rootKids: string[]; locked: Record<string, boolean>; rows: string[] };
const st = () =>
  cdp().eval<St>(`(()=>{const s=window.__stores;const d=s.projects.getState().openDocument;const e=s.editor.getState();const a=document.activeElement;
    const L={};for(const k in d.nodes)L[k]=!!d.nodes[k].locked;
    return {sel:e.selectedNodeId,editing:e.editingNodeId,active:a&&a.dataset&&a.dataset.layerRow!==undefined?a.dataset.layerId:(a?a.tagName:null),
      kids:d.nodes.s1?d.nodes.s1.props.children:[],rootKids:d.nodes[d.root].props.children,locked:L,rows:[...document.querySelectorAll('[data-layer-row]')].map(e=>e.dataset.layerId)}})()`);
const label = (id: string) => cdp().eval<string>(`document.querySelector('${row(id)} span.truncate').textContent`);
/** Apply a document edit the way the canvas / Style panel do (updateOpenDocument), from page JS. */
const edit = (js: string) => cdp().eval(`(()=>{const s=window.__stores.projects;const d=structuredClone(s.getState().openDocument);${js};s.getState().updateOpenDocument(d);return 1})()`);
const renders = async (fn: () => Promise<unknown>) => {
  await cdp().eval(`window.__s14r.ids=[];window.__s14r.on=true`);
  await fn();
  await sleep(150);
  return (await cdp().eval<string[]>(`(window.__s14r.on=false,[...new Set(window.__s14r.ids)].sort())`));
};

/** Synthetic pointer / native-contextmenu events on a row's label (what a finger on that row produces). */
const onRow = (type: string, id: string, init: { dx?: number; dy?: number; pointerType?: string; ctor?: "pointer" | "mouse" } = {}) =>
  cdp().eval(`(()=>{const el=document.querySelector('${row(id)} span.truncate');const r=el.getBoundingClientRect();
    const o={bubbles:true,cancelable:true,clientX:r.x+20+${init.dx ?? 0},clientY:r.y+r.height/2+${init.dy ?? 0},pointerType:${JSON.stringify(init.pointerType ?? "touch")},pointerId:7,isPrimary:true};
    el.dispatchEvent(${init.ctor === "mouse" ? "new MouseEvent(" : "new PointerEvent("}${JSON.stringify(type)},o));return {x:o.clientX,y:o.clientY}})()`);
/** Count the open requests the shared trigger receives (one per menu open / re-anchor). */
const countOpens = () =>
  cdp().eval(`(()=>{window.__opens=0;const l=document.querySelector('[data-kbd-scope="layers"]');l.closest('aside').querySelector('[data-slot="context-menu-trigger"]:not([role="option"])').addEventListener('contextmenu',()=>window.__opens++);return 1})()`);
const opens = () => cdp().eval<number>(`window.__opens`);

test("reports which browser the S14 tests used", () => {
  console.log(CHROME ? `s14: ${CHROME}` : "s14: NO headless Chromium, the behavioural tests are SKIPPED");
});

describe.skipIf(!CHROME)("S14 Layers: shared context menu + memoised rows, parity with 51925e3", () => {
  test("markup is byte-identical to the pre-S14 panel: list (EN/TH), list with the menu open, the menu (a11y roles/aria unchanged)", iso(async () => {
    for (const loc of ["en", "th"] as const) {
      await open(loc, "t1");
      expect(await listHtml()).toBe(GOLDEN[`${loc}-list`]);
      await rightClickRow("t2");
      expect(await listHtml()).toBe(GOLDEN[`${loc}-list-open`]);
      expect(await cdp().eval<string>(`document.querySelector('[role="menu"]').outerHTML`)).toBe(GOLDEN[`${loc}-menu`]);
    }
  }), 60000);

  test("one shared menu: a single hidden aria-hidden trigger outside the listbox; the listbox holds only option rows", iso(async () => {
    await open();
    const s = await cdp().eval<{ triggers: number; hidden: boolean; inList: boolean; nonOptions: number }>(`(()=>{const l=document.querySelector('[data-kbd-scope="layers"]');const t=[...l.closest('aside').querySelectorAll('[data-slot="context-menu-trigger"]:not([data-layer-row]):not([role="option"])')];
      return {triggers:t.length,hidden:!!t[0]&&t[0].hidden&&t[0].getAttribute('aria-hidden')==="true"&&t[0].getClientRects().length===0,inList:!!t[0]&&l.contains(t[0]),nonOptions:[...l.children].filter(c=>c.getAttribute('role')!=="option").length}})()`);
    expect(s).toEqual({ triggers: 1, hidden: true, inList: false, nonOptions: 0 });
  }));

  test("right-click (on the label) selects the row and opens ITS menu at the pointer; only that row is data-state=open", iso(async () => {
    await open("en", null);
    const r = await rightClickRow("t1", 80);
    const m = await menu();
    expect(m.open).toBe(true);
    expect((await st()).sel).toBe("t1");
    expect(m.openRows).toEqual(["t1"]);
    expect(m.items.map((i) => i.text)).toEqual(["Edit text", "Lock", "Move up", "Move down", "Delete"]);
    expect(m.items.every((i) => !i.disabled)).toBe(true); // t1 is the middle child: every action allowed
    expect(Math.abs(m.rect!.x - (r.x + 80))).toBeLessThanOrEqual(4);
    expect(Math.abs(m.rect!.y - (r.y + r.h / 2))).toBeLessThanOrEqual(4);
  }));

  test("right-click another row while the menu is open: the menu is now for that row (heading first child: Move up disabled)", iso(async () => {
    await open();
    await rightClickRow("t1");
    await rightClickRow("h1");
    const m = await menu();
    expect(m.open).toBe(true);
    expect((await st()).sel).toBe("h1");
    expect(m.openRows).toEqual(["h1"]);
    expect(m.items.find((i) => i.text === "Move up")!.disabled).toBe(true);
    expect(m.items.find((i) => i.text === "Move down")!.disabled).toBe(false);
  }));

  test("Shift+F10 and the ContextMenu key open the menu for the focused row, anchored at the row; Esc closes and focus returns to the row", iso(async () => {
    await open();
    const r = await rectOf(cdp(), row("h1"));
    await click(cdp(), r.x + 60, r.y + r.h / 2);
    await sleep(100);
    expect((await st()).active).toBe("h1");
    await press(cdp(), "F10", "F10", 121, true);
    await until(MENU_OPEN);
    await sleep(120);
    let m = await menu();
    expect(m.open).toBe(true);
    expect(m.openRows).toEqual(["h1"]);
    expect(Math.abs(m.rect!.x - (r.x + 24))).toBeLessThanOrEqual(4);
    expect(Math.abs(m.rect!.y - (r.y + r.h - 2))).toBeLessThanOrEqual(4);
    await press(cdp(), "Escape", "Escape", 27);
    await until(MENU_GONE);
    await sleep(150);
    expect((await menu()).open).toBe(false);
    expect((await st()).active).toBe("h1");
    await press(cdp(), "ArrowDown", "ArrowDown", 40);
    await sleep(100);
    expect((await st()).active).toBe("t1");
    await press(cdp(), "ContextMenu", "ContextMenu", 93);
    await until(MENU_OPEN);
    await sleep(120);
    m = await menu();
    expect(m.open).toBe(true);
    expect(m.openRows).toEqual(["t1"]);
    expect(m.items.find((i) => i.text === "Lock")).toBeTruthy();
    await press(cdp(), "Escape", "Escape", 27);
    await until(MENU_GONE);
    await sleep(150);
    expect((await menu()).open).toBe(false);
    expect((await st()).active).toBe("t1");
  }));

  test("menu actions hit the right node: Move up, Lock / Unlock, Edit text (rename flow), Delete; focus returns to the layers", iso(async () => {
    await open();
    await rightClickRow("b1");
    await pick("Move up");
    let s = await st();
    expect(s.kids).toEqual(["h1", "b1", "t1"]);
    expect(s.sel).toBe("b1");
    expect(s.active).toBe("b1");
    expect(s.rows).toEqual(["root", "s1", "h1", "b1", "t1", "t2"]);
    await rightClickRow("t1");
    await pick("Lock");
    s = await st();
    expect(s.locked).toMatchObject({ t1: true, t2: true, h1: false, b1: false });
    expect(s.active).toBe("t1");
    expect(await cdp().eval<number>(`document.querySelectorAll('${row("t1")} .sr-only').length`)).toBe(1);
    await rightClickRow("t2");
    await pick("Unlock");
    expect((await st()).locked).toMatchObject({ t1: true, t2: false });
    await rightClickRow("h1");
    await pick("Edit text");
    await until(`window.__stores.editor.getState().editingNodeId`);
    expect((await st()).editing).toBe("h1");
    await open();
    await rightClickRow("h1");
    await pick("Delete");
    await until(`document.activeElement&&document.activeElement.dataset.layerRow!==undefined`);
    s = await st();
    expect(s.kids).toEqual(["t1", "b1"]);
    expect(s.rows).not.toContain("h1");
    expect(s.sel).not.toBeNull();
    expect(s.active).toBe(s.sel);
  }));

  test("arrow keys: ↑/↓/Home/End move focus + selection, ← goes to the parent", iso(async () => {
    await open("en", "root");
    const r = await rectOf(cdp(), row("root"));
    await click(cdp(), r.x + 60, r.y + r.h / 2);
    const seq: [string, string, number, string][] = [
      ["ArrowDown", "ArrowDown", 40, "s1"], ["ArrowDown", "ArrowDown", 40, "h1"], ["ArrowDown", "ArrowDown", 40, "t1"],
      ["ArrowLeft", "ArrowLeft", 37, "s1"], ["End", "End", 35, "t2"], ["ArrowUp", "ArrowUp", 38, "b1"], ["Home", "Home", 36, "root"],
    ];
    for (const [k, c, vk, want] of seq) {
      await press(cdp(), k, c, vk);
      await sleep(80);
      const s = await st();
      expect([k, s.sel, s.active]).toEqual([k, want, want]);
    }
  }));

  test("selection sync with the canvas: a canvas click selects the row (aria-selected + the Tab stop), a row click selects on the canvas", iso(async () => {
    await open("en", null);
    const n = await rectOf(cdp(), `[data-node-id="t2"]`);
    await click(cdp(), n.x + 5, n.y + n.h / 2);
    await sleep(120);
    expect((await st()).sel).toBe("t2");
    expect(await cdp().eval<string[]>(`[...document.querySelectorAll('[data-layer-row]')].filter(e=>e.getAttribute('aria-selected')==="true"||e.tabIndex===0).map(e=>e.dataset.layerId)`)).toEqual(["t2"]);
    const r = await rectOf(cdp(), row("b1"));
    await click(cdp(), r.x + 60, r.y + r.h / 2);
    await sleep(120);
    expect((await st()).sel).toBe("b1");
    expect(await cdp().eval<string | null>(`document.querySelector('${row("b1")}').getAttribute('aria-selected')`)).toBe("true");
  }));

  test("rows re-render when their own node changes — no stale name / icon / lock / depth / order", iso(async () => {
    await open();
    await edit(`d.nodes.t1.name="Renamed layer"`);
    await sleep(100);
    expect(await label("t1")).toBe("Renamed layer");
    await edit(`d.nodes.h1.props.content="New heading"`);
    await sleep(100);
    expect(await label("h1")).toBe("New heading");
    expect(await label("t2")).toBe("Locked text");
    // same id and SAME label, new type → the icon and title still follow (heading → text)
    await edit(`d.nodes.h1={...d.nodes.t1,id:"h1",name:undefined,props:{...d.nodes.t1.props,content:d.nodes.h1.props.content}}`);
    await sleep(100);
    expect(await label("h1")).toBe("New heading");
    expect(await cdp().eval<string>(`document.querySelector('${row("h1")} svg').getAttribute('class')`)).toContain("lucide-type");
    expect(await cdp().eval<string>(`document.querySelector('${row("h1")}').title`)).toBe("Text");
    await edit(`d.nodes.b1.locked=true`);
    await sleep(100);
    expect(await cdp().eval<number>(`document.querySelectorAll('${row("b1")} svg').length`)).toBe(2);
    // reorder from outside (as a canvas drag does) + depth change: b1 moves to the page root
    await edit(`d.nodes.s1.props.children=d.nodes.s1.props.children.filter(i=>i!=="b1");d.nodes[d.root].props.children.unshift("b1")`);
    await sleep(100);
    const s = await st();
    expect(s.rows).toEqual(["root", "b1", "s1", "h1", "t1", "t2"]);
    expect(await cdp().eval<string>(`document.querySelector('${row("b1")}').style.paddingLeft`)).toBe("20px");
  }));

  test("memoised rows: a node edit re-renders only its row; a selection change only the two rows involved", iso(async () => {
    await open("en", "h1");
    expect(await renders(() => edit(`d.nodes.t1.name="Only me"`))).toEqual(["t1"]);
    expect(await renders(() => cdp().eval(`window.__stores.editor.getState().setSelectedNodeId("t1")`))).toEqual(["h1", "t1"]);
    expect(await label("t1")).toBe("Only me");
  }));

  test("right-click on the list's empty area: no menu, the native default is not prevented (as before)", iso(async () => {
    await open();
    await cdp().eval(`window.__ctx=[];window.addEventListener('contextmenu',e=>window.__ctx.push(e.defaultPrevented))`);
    const l = await rectOf(cdp(), '[data-kbd-scope="layers"]');
    await rightClick(l.x + 100, l.y + l.h - 20);
    await sleep(300);
    expect((await menu()).open).toBe(false);
    expect(await cdp().eval<boolean[]>(`window.__ctx`)).toEqual([false]);
  }));

  test("right-click row A, close, then right-click row B: Lock, Move down and Delete each act on B, and focus returns to B", iso(async () => {
    for (const action of ["Lock", "Move down", "Delete"]) {
      await open("en", null);
      await rightClickRow("h1");
      await press(cdp(), "Escape", "Escape", 27);
      await until(MENU_GONE);
      await rightClickRow("t1");
      const m = await menu();
      expect([action, m.openRows]).toEqual([action, ["t1"]]);
      await pick(action);
      const s = await st();
      if (action === "Lock") {
        expect(s.locked).toMatchObject({ t1: true, h1: false });
        expect(s.active).toBe("t1");
      } else if (action === "Move down") {
        expect(s.kids).toEqual(["h1", "b1", "t1"]);
        expect(s.active).toBe("t1");
      } else {
        await until(`document.activeElement&&document.activeElement.dataset.layerRow!==undefined`);
        expect((await st()).kids).toEqual(["h1", "b1"]);
        expect((await st()).rows).toContain("h1");
      }
    }
  }), 60000);

  test("long-press (touch / pen, 700 ms) opens the shared menu for the pressed row at the press point — not before", iso(async () => {
    await open("en", "h1");
    await countOpens();
    const p = await onRow("pointerdown", "t1");
    await sleep(450);
    expect([await opens(), (await menu()).open]).toEqual([0, false]);
    expect(await until(MENU_OPEN, 1500)).toBe(true);
    await sleep(120);
    const m = await menu();
    expect(await opens()).toBe(1);
    expect((await st()).sel).toBe("t1");
    expect(m.openRows).toEqual(["t1"]);
    expect(Math.abs(m.rect!.x - p.x)).toBeLessThanOrEqual(4);
    expect(Math.abs(m.rect!.y - p.y)).toBeLessThanOrEqual(4);
    await onRow("pointerup", "t1");
    await press(cdp(), "Escape", "Escape", 27);
    await until(MENU_GONE);
    await onRow("pointerdown", "b1", { pointerType: "pen" });
    expect(await until(MENU_OPEN, 1500)).toBe(true);
    expect((await menu()).openRows).toEqual(["b1"]);
  }));

  test("long-press is cancelled by a move over 8 px (a 4 px wobble still opens)", iso(async () => {
    await open();
    await countOpens();
    await onRow("pointerdown", "h1");
    await onRow("pointermove", "h1", { dx: 12 });
    await sleep(1000);
    expect([await opens(), (await menu()).open]).toEqual([0, false]);
    await onRow("pointerdown", "h1");
    await onRow("pointermove", "h1", { dx: 4 });
    expect(await until(MENU_OPEN, 1500)).toBe(true);
    expect((await menu()).openRows).toEqual(["h1"]);
  }));

  test("long-press is cancelled by pointerup, pointercancel or a list scroll before 700 ms", iso(async () => {
    await open();
    await countOpens();
    for (const end of ["pointerup", "pointercancel", "scroll"]) {
      await onRow("pointerdown", "h1");
      await sleep(300);
      if (end === "scroll") await cdp().eval(`document.querySelector('[data-kbd-scope="layers"]').dispatchEvent(new Event('scroll'))`);
      else await onRow(end, "h1");
      await sleep(800);
      expect([end, await opens(), (await menu()).open]).toEqual([end, 0, false]);
    }
  }));

  test("a mouse pointerdown never starts a long-press", iso(async () => {
    await open();
    await countOpens();
    await onRow("pointerdown", "h1", { pointerType: "mouse" });
    await sleep(1000);
    expect([await opens(), (await menu()).open]).toEqual([0, false]);
  }));

  test("no double open when the platform's long-press contextmenu also fires (before or after our 700 ms)", iso(async () => {
    await open();
    await countOpens();
    // native event first (at 400 ms): it opens the menu, our timer is dropped
    await onRow("pointerdown", "h1");
    await sleep(400);
    await onRow("contextmenu", "h1", { ctor: "mouse" });
    await until(MENU_OPEN);
    await sleep(700);
    expect([await opens(), (await menu()).openRows]).toEqual([1, ["h1"]]);
    await onRow("pointerup", "h1");
    await press(cdp(), "Escape", "Escape", 27);
    await until(MENU_GONE);
    // our timer first, then the native event (at ~800 ms): swallowed
    await onRow("pointerdown", "t1");
    await until(MENU_OPEN, 1500);
    await sleep(100);
    await onRow("contextmenu", "t1", { ctor: "mouse" });
    await sleep(300);
    expect([await opens(), (await menu()).openRows]).toEqual([2, ["t1"]]);
  }));
});
