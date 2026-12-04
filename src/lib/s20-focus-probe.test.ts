// S20: per-flow assertion tests for FOLLOWUPS L18.
// A gap is real only if an rAF frame saw <body>, or a microtask after focusout
// still saw <body>. focusout timestamps are not used (they report body even
// when relatedTarget is the next element).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { tmpdir } from "node:os";
import { CHROME, closeBrowser, click, press, sleep, type Browser } from "@/lib/cdp-kit.test";
import { s14Css } from "@/lib/s14-fixture.test";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s20-focus-entry.tsx");
const PORT = 1530;
/** Longer than the 1.5 s hold, so a wrongly held trigger would have pulled focus back by then. */
const FOCUS_WAIT_MS = 1800;
let b: Browser | null = null;

const BUILDER = `
const entry = process.argv[2];
const outdir = process.argv[3];
const r = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  outdir,
  naming: "bundle.js",
  define: { "process.env.NODE_ENV": '"development"' },
  plugins: [{
    name: "raw-text",
    setup(build) {
      build.onResolve({ filter: /\\?raw$/ }, (args) => {
        const path = args.path.replace(/\\?raw$/, "");
        const abs = new URL(path, "file://" + args.resolveDir + "/").pathname;
        return { path: abs, namespace: "rawtext" };
      });
      build.onLoad({ filter: /.*/, namespace: "rawtext" }, async (args) => {
        const text = await Bun.file(decodeURIComponent(args.path)).text();
        return { contents: "export default " + JSON.stringify(text) + ";", loader: "js" };
      });
    },
  }],
});
if (!r.success) {
  console.error(r.logs.map(String).join("\\n"));
  process.exit(1);
}
`;

async function bootWithRaw(entry: string, css: string): Promise<Browser> {
  const dir = mkdtempSync(join(resolve(tmpdir()), "s20-"));
  const builder = join(dir, "build-entry.ts");
  writeFileSync(builder, BUILDER);
  const out = spawnSync("bun", [builder, entry, dir], {
    encoding: "utf8",
    cwd: join(import.meta.dir, "..", ".."),
    timeout: 120000,
  });
  if (out.status !== 0) {
    return { cdp: null as unknown as Browser["cdp"], proc: null as unknown as ChildProcess, dir, bundleError: `${out.stdout}\n${out.stderr}` };
  }
  writeFileSync(
    join(dir, "page.html"),
    `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}*{box-sizing:border-box}${css}</style><div id="root"></div><script type="module" src="bundle.js"></script>`,
  );
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: PORT,
    async fetch(req: Request) {
      const u = new URL(req.url);
      const rel = decodeURIComponent(u.pathname === "/" ? "/page.html" : u.pathname).replace(/^\/+/, "");
      const file = join(dir, rel);
      if (!file.startsWith(dir)) return new Response("no", { status: 403 });
      const f = Bun.file(file);
      if (!(await f.exists())) return new Response("missing", { status: 404 });
      return new Response(f);
    },
  });
  (globalThis as unknown as { __s20server: typeof server }).__s20server = server;
  const proc = spawn(
    CHROME!,
    ["--no-sandbox", "--disable-gpu", "--headless", "--remote-debugging-port=0", `--user-data-dir=${join(dir, "profile")}`, "--window-size=1100,760", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const base = await new Promise<string>((res, rej) => {
    const t = setTimeout(() => rej(new Error("chrome did not start")), 20000);
    let buf = "";
    proc.stderr!.on("data", (c) => {
      buf += String(c);
      const m = /DevTools listening on ws:\/\/([\d.]+:\d+)\//.exec(buf);
      if (m) {
        clearTimeout(t);
        res(m[1]);
      }
    });
  });
  const list = (await (await fetch(`http://${base}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const page = list.find((x) => x.type === "page");
  if (!page) throw new Error("no page target");
  const { Cdp } = await import("@/lib/cdp-kit.test");
  const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/page.html` });
  return { cdp, proc, dir, bundleError: "" };
}

const ev = <T,>(js: string) => b!.cdp.eval<T>(js);

const PROBE = `(() => {
  const desc = (el) => {
    if (!el) return 'null';
    if (el === document.body) return 'BODY';
    if (el === document.documentElement) return 'HTML';
    if (el instanceof HTMLElement && el.hasAttribute('data-focus-bridge')) return 'BRIDGE';
    const tag = el.tagName ? el.tagName.toLowerCase() : String(el);
    const id = el.id ? '#' + el.id : '';
    const role = el.getAttribute && el.getAttribute('role');
    const aria = el.getAttribute && el.getAttribute('aria-label');
    const slot = el.getAttribute && el.getAttribute('data-slot');
    const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 48);
    return tag + id + (slot ? '[slot=' + slot + ']' : '') + (role ? '[role=' + role + ']' : '') + (aria ? '[aria=' + JSON.stringify(aria) + ']' : '') + (txt ? ':' + txt : '');
  };
  if (window.__focusProbe && window.__focusProbe.raf) cancelAnimationFrame(window.__focusProbe.raf);
  const log = window.__focusProbe && window.__focusProbe.log ? (window.__focusProbe.log.length = 0, window.__focusProbe.log) : [];
  if (!window.__focusInstalled) {
    window.__focusInstalled = true;
    document.addEventListener('focusout', (e) => {
      const related = e.relatedTarget;
      const target = e.target;
      // Measure in a microtask, not from the focusout timestamp (which reports
      // body even when relatedTarget is the next element). A real gap is one
      // that is still on <body> in the following animation frame.
      queueMicrotask(() => {
        if (!window.__focusProbe) return;
        const active = desc(document.activeElement);
        window.__focusProbe.log.push({ ev: 'micro-after-focusout', target: desc(target), related: desc(related), active });
        if (active === 'BODY') {
          requestAnimationFrame(() => {
            if (!window.__focusProbe) return;
            if (desc(document.activeElement) === 'BODY') {
              window.__focusProbe.log.push({ ev: 'body-held-until-frame', target: 'BODY', active: 'BODY' });
            }
          });
        }
      });
    }, true);
  }
  const tick = () => {
    if (!window.__focusProbe) return;
    const a = desc(document.activeElement);
    if (a === 'BODY') window.__focusProbe.log.push({ ev: 'raf', target: a, active: a });
    window.__focusProbe.raf = requestAnimationFrame(tick);
  };
  window.__focusProbe = { log, desc, raf: 0 };
  window.__focusProbe.raf = requestAnimationFrame(tick);
  return 1;
})()`;

type Ev = { ev: string; target?: string; related?: string; active: string };
type Flow = { name: string; log: Ev[]; final: string; extra?: Record<string, unknown> };

const results: Record<string, Flow> = {};

async function waitFor(js: string, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await ev<boolean>(js).catch(() => false)) return true;
    await sleep(50);
  }
  return false;
}

async function resetProbe() {
  await ev(PROBE);
}

async function snapshot(name: string, extra: Record<string, unknown> = {}): Promise<Flow> {
  await sleep(80);
  const log = await ev<Ev[]>(`window.__focusProbe ? window.__focusProbe.log.slice() : []`);
  const final = await ev<string>(`window.__focusProbe ? window.__focusProbe.desc(document.activeElement) : ''`);
  const flow = { name, log, final, extra };
  results[name] = flow;
  return flow;
}

function assertFlow(flow: Flow | undefined, finalRe: RegExp) {
  expect(flow, "flow ran").toBeTruthy();
  const rafBody = (flow!.log || []).filter((e) => e.ev === "raf" && e.active === "BODY");
  const held = (flow!.log || []).filter((e) => e.ev === "body-held-until-frame");
  expect(rafBody, `${flow!.name} rAF saw <body>`).toEqual([]);
  expect(held, `${flow!.name} microtask after focusout was still on <body> in the next frame`).toEqual([]);
  expect(flow!.final, `${flow!.name} final focus`).toMatch(finalRe);
}

async function pressEnter() {
  await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await b!.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
}

async function pointerClickSel(sel: string): Promise<boolean> {
  const box = await ev<{ x: number; y: number; w: number; h: number } | null>(
    `(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};})()`,
  );
  if (!box || box.w === 0) return false;
  await click(b!.cdp, box.x + box.w / 2, box.y + box.h / 2);
  return true;
}

async function pointerClickMatch(re: string): Promise<boolean> {
  const sel = await ev<string>(`(()=>{const rx=new RegExp(${JSON.stringify(re)}); const el=[...document.querySelectorAll('button,[role=menuitem],[role=menuitemradio],[role=option]')].find(e=>rx.test((e.getAttribute('aria-label')||'')+' '+(e.textContent||'').trim())); if(!el) return ''; el.setAttribute('data-s20p','1'); return '[data-s20p="1"]';})()`);
  if (!sel) return false;
  const ok = await pointerClickSel(sel);
  await ev(`document.querySelector('[data-s20p]')?.removeAttribute('data-s20p')`);
  return ok;
}

async function focusMatch(re: string): Promise<string> {
  return ev<string>(`(()=>{const rx=new RegExp(${JSON.stringify(re)}); const el=[...document.querySelectorAll('button,input,[role=menuitem],[data-slot=select-trigger]')].find(e=>rx.test((e.getAttribute('aria-label')||'')+' '+(e.textContent||'').trim())); if(!el) return ''; el.focus(); return window.__focusProbe ? window.__focusProbe.desc(el) : 'ok';})()`);
}

async function arrowToItem(re: string, max = 6) {
  for (let i = 0; i < max; i++) {
    const cur = await ev<string>(`(document.activeElement?.textContent||'').trim()`);
    if (new RegExp(re).test(cur)) return cur;
    await press(b!.cdp, "ArrowDown", "ArrowDown", 40);
    await sleep(70);
  }
  return ev<string>(`(document.activeElement?.textContent||'').trim()`);
}

beforeAll(async () => {
  if (!CHROME) throw new Error("Chrome is required for S20 flow tests");
  b = await bootWithRaw(ENTRY, await s14Css());
  if (b.bundleError) throw new Error(b.bundleError);
  const ready = await waitFor("window.__ready === true", 12000);
  if (!ready) throw new Error("probe page did not become ready");
  await sleep(200);

  // Flow 6 first, from the list, keyboard. Stub still lists Alpha after delete.
  await focusMatch("^เมนูโปรเจกต์ Alpha");
  await pressEnter();
  await sleep(300);
  await arrowToItem("^(ลบ|Delete)$");
  await pressEnter();
  await waitFor(`!!document.querySelector('[role=alertdialog]')`, 4000);
  await ev(`(()=>{const d=document.querySelector('[role=alertdialog]'); if(!d) return; const btn=[...d.querySelectorAll('button')].find(e=>/^(ลบ|Delete)$/.test((e.textContent||'').trim())); btn && btn.focus();})()`);
  await resetProbe();
  await pressEnter();
  await sleep(800);
  await snapshot("6-delete-project");

  // Flow 6b: the stub really removes the project; focus goes to the neighbour card.
  await ev(`window.__s20DeleteRemoves = true`);
  const cardsBefore = await ev<string[]>(`[...document.querySelectorAll('[data-project-open]')].map(e=>e.getAttribute('aria-label'))`);
  await focusMatch("^เมนูโปรเจกต์ Beta");
  await pressEnter();
  await sleep(300);
  await arrowToItem("^(ลบ|Delete)$");
  await pressEnter();
  await waitFor(`!!document.querySelector('[role=alertdialog]')`, 4000);
  await ev(`(()=>{const d=document.querySelector('[role=alertdialog]'); if(!d) return; const btn=[...d.querySelectorAll('button')].find(e=>/^(ลบ|Delete)$/.test((e.textContent||'').trim())); btn && btn.focus();})()`);
  await resetProbe();
  await pressEnter();
  await sleep(800);
  const cardsAfter = await ev<string[]>(`[...document.querySelectorAll('[data-project-open]')].map(e=>e.getAttribute('aria-label'))`);
  await ev(`window.__s20DeleteRemoves = false`);
  await snapshot("6b-delete-project-neighbour", { cardsBefore, cardsAfter });

  // Flow 1: open project (keyboard)
  await focusMatch("^เปิดโปรเจกต์ Alpha");
  await resetProbe();
  await pressEnter();
  await waitFor(`!!document.querySelector('[aria-label="กลับไปรายการโปรเจกต์"]')`, 8000);
  await sleep(400);
  await snapshot("1-open-project");

  // Flow 3: command palette Esc
  await b.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
  await b.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
  await waitFor(`!!document.querySelector('[cmdk-input],[role=combobox][cmdk-input],input[role=combobox]')`, 4000);
  await sleep(200);
  await resetProbe();
  await press(b.cdp, "Escape", "Escape", 27);
  await sleep(500);
  await snapshot("3-palette-esc");

  // Flow 4: theme dropdown Esc (pointer open — Radix menu does not open from element.click)
  const theme = await ev<string>(`(()=>{const el=[...document.querySelectorAll('button')].find(e=>/ธีม|theme/i.test(e.getAttribute('aria-label')||'')); if(!el) return ''; el.setAttribute('data-s20p','theme'); return '[data-s20p="theme"]';})()`);
  if (theme) await pointerClickSel(theme);
  await waitFor(`!!document.querySelector('[data-slot=dropdown-menu-content],[role=menu]')`, 4000);
  await sleep(200);
  await resetProbe();
  await press(b.cdp, "Escape", "Escape", 27);
  await sleep(500);
  await ev(`document.querySelector('[data-s20p]')?.removeAttribute('data-s20p')`);
  await snapshot("4-theme-dropdown-esc");

  // Flow 7: page picker Enter
  await ev(`document.querySelector('[data-node-id="b1"]')?.click()`);
  await sleep(300);
  const picker = await ev<boolean>(`(()=>{const el=document.querySelector('button[aria-label="เลือกหน้า"]'); if(!el) return false; el.focus(); return true;})()`);
  if (picker) await pressEnter();
  await waitFor(`!!document.querySelector('[cmdk-list],[data-slot=popover-content],[cmdk-root]')`, 4000);
  await sleep(200);
  await resetProbe();
  await pressEnter();
  await sleep(500);
  await snapshot("7-page-picker-enter");

  // Flow 9: select click outside
  await ev(`document.querySelector('[data-node-id="b1"]')?.click()`);
  await sleep(250);
  const trig = await ev<string>(`(()=>{const el=document.querySelector('#sf-width-unit,[data-slot=select-trigger]'); if(!el) return ''; el.setAttribute('data-s20p','sel'); return '[data-s20p="sel"]';})()`);
  if (trig) await pointerClickSel(trig);
  await waitFor(`!!document.querySelector('[data-slot=select-content][data-state=open],[role=listbox]')`, 4000);
  await sleep(200);
  await resetProbe();
  await click(b.cdp, 480, 360);
  await sleep(500);
  const stillOpen = await ev<boolean>(`!!document.querySelector('[data-slot=select-content][data-state=open]')`);
  await ev(`document.querySelector('[data-s20p]')?.removeAttribute('data-s20p')`);
  await snapshot("9-select-click-outside", { stillOpen });

  // Flow 10 (M1): close a ui/select by clicking into an iframe (stand-in for the
  // Preview iframe / an embed). pointer-events:auto so the press reaches the
  // iframe even though Radix makes the rest of the page pointer-events:none.
  await ev(`(()=>{const f=document.createElement('iframe'); f.id='s20-pv'; f.title='Preview'; f.style.cssText='position:fixed;right:10px;bottom:10px;width:220px;height:120px;border:0;z-index:2147483647;pointer-events:auto'; f.srcdoc='<input id=pv-input style="width:200px;height:100px">'; document.body.appendChild(f);})()`);
  await waitFor(`!!document.getElementById('s20-pv')?.contentDocument?.getElementById('pv-input')`, 4000);
  if (trig) {
    await ev(`document.querySelector('#sf-width-unit,[data-slot=select-trigger]')?.setAttribute('data-s20p','sel')`);
    await pointerClickSel('[data-s20p="sel"]');
  }
  const opened10 = await waitFor(`!!document.querySelector('[data-slot=select-content][data-state=open],[role=listbox]')`, 4000);
  await sleep(200);
  await resetProbe();
  const fr = await ev<{ x: number; y: number }>(`(()=>{const r=document.getElementById('s20-pv').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await click(b.cdp, fr.x, fr.y);
  await sleep(FOCUS_WAIT_MS);
  const parentActive = await ev<string>(`document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : ''`);
  const inner = await ev<string>(`(()=>{const d=document.getElementById('s20-pv').contentDocument; return d && d.activeElement ? (d.activeElement.id || d.activeElement.tagName) : '';})()`);
  const stillOpen10 = await ev<boolean>(`!!document.querySelector('[data-slot=select-content][data-state=open]')`);
  await snapshot("10-select-click-into-iframe", { opened10, parentActive, inner, stillOpen: stillOpen10 });
  await ev(`document.querySelector('[data-s20p]')?.removeAttribute('data-s20p'); document.getElementById('s20-pv')?.remove(); document.querySelector('[data-node-id="b1"]')?.click();`);
  await sleep(200);

  // Flow 8: FK dialog Esc
  await pointerClickMatch("ฐานข้อมูล|Database");
  await sleep(700);
  const fk = await ev<string>(`(()=>{const el=document.querySelector('button[aria-label="เพิ่มความสัมพันธ์"]'); if(!el) return ''; el.setAttribute('data-s20p','fk'); el.focus(); return 'fk';})()`);
  if (fk) await pointerClickSel('[data-s20p="fk"]');
  await waitFor(`!!document.querySelector('[role=dialog]')`, 4000);
  await sleep(200);
  await resetProbe();
  await press(b.cdp, "Escape", "Escape", 27);
  await sleep(500);
  await ev(`document.querySelector('[data-s20p]')?.removeAttribute('data-s20p')`);
  await snapshot("8-fk-dialog-esc");

  // Flow 2: back to the list (editor is not dirty yet)
  await ev(`(()=>{const el=[...document.querySelectorAll('button')].find(e=>(e.getAttribute('aria-label')||'')==='กลับไปรายการโปรเจกต์'); if(!el) return ''; el.focus();})()`);
  await resetProbe();
  await pressEnter();
  await waitFor(`!!document.querySelector('[aria-label^="เปิดโปรเจกต์"]')`, 8000);
  await sleep(400);
  await snapshot("2-back-to-list");

  // Reopen for flow 5
  await pointerClickMatch("^เปิดโปรเจกต์ Alpha");
  await waitFor(`!!document.querySelector('[aria-label="กลับไปรายการโปรเจกต์"]')`, 8000);
  await sleep(300);
  await pointerClickMatch("ฐานข้อมูล|Database");
  await sleep(700);

  // Flow 5: delete table (keyboard)
  const tmenu = await ev<string>(`(()=>{const el=document.querySelector('button[aria-label^="ตัวเลือกของตาราง"]'); if(!el) return ''; el.focus(); return el.getAttribute('aria-label')||'';})()`);
  await pressEnter();
  await sleep(300);
  await arrowToItem("ลบตาราง|Delete table");
  await resetProbe();
  await pressEnter();
  await sleep(700);
  const tables = await ev<string[]>(`[...document.querySelectorAll('button')].map(e=>(e.textContent||'').trim()).filter(t=>/^(posts|users)$/.test(t))`);
  await snapshot("5-delete-table", { tmenu, tables });
}, 180000);

afterAll(async () => {
  await closeBrowser(b);
  try {
    (globalThis as unknown as { __s20server?: { stop: (f?: boolean) => void } }).__s20server?.stop(true);
  } catch {}
});

test("S20 flow 1: open a project from the list", () => {
  assertFlow(results["1-open-project"], /ผืนผ้าใบ/);
});

test("S20 flow 2: back to the project list", () => {
  assertFlow(results["2-back-to-list"], /สร้างโปรเจกต์/);
});

test("S20 flow 3: command palette closed with Esc", () => {
  assertFlow(results["3-palette-esc"], /ผืนผ้าใบ/);
});

test("S20 flow 4: theme dropdown closed with Esc", () => {
  assertFlow(results["4-theme-dropdown-esc"], /ธีม/);
});

test("S20 flow 5: delete a table (keyboard)", () => {
  assertFlow(results["5-delete-table"], /users/);
  expect(results["5-delete-table"]?.extra?.tables).toEqual(["users"]);
});

test("S20 flow 6: delete a project (keyboard, from the list)", () => {
  assertFlow(results["6-delete-project"], /เมนูโปรเจกต์ Alpha/);
});

test("S20 flow 6b: delete a project that leaves the list; focus lands on the neighbour card", () => {
  const f = results["6b-delete-project-neighbour"];
  expect(f?.extra?.cardsBefore).toEqual(["เปิดโปรเจกต์ Alpha", "เปิดโปรเจกต์ Beta", "เปิดโปรเจกต์ Gamma"]);
  expect(f?.extra?.cardsAfter).toEqual(["เปิดโปรเจกต์ Alpha", "เปิดโปรเจกต์ Gamma"]);
  assertFlow(f, /เปิดโปรเจกต์ Gamma/);
});

test("S20 flow 10 (M1): select closed by clicking into an iframe keeps focus in the iframe", () => {
  const f = results["10-select-click-into-iframe"];
  expect(f?.extra?.opened10).toBe(true);
  expect(f?.extra?.stillOpen).toBe(false);
  expect(f?.extra?.parentActive).toBe("s20-pv");
  expect(f?.extra?.inner).toBe("pv-input");
});

test("S20 flow 7: pick a page with Enter in เลือกหน้า", () => {
  assertFlow(results["7-page-picker-enter"], /#pf-btn-href/);
});

test("S20 flow 8: close the foreign-key dialog with Esc", () => {
  assertFlow(results["8-fk-dialog-esc"], /เพิ่มความสัมพันธ์/);
});

test("S20 flow 9: close a ui/select list by clicking outside", () => {
  assertFlow(results["9-select-click-outside"], /#sf-width-unit/);
  expect(results["9-select-click-outside"]?.extra?.stillOpen).toBe(false);
});
