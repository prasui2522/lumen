// S20 unit tests for holdFocusTarget, the disabled-button watcher, and triggerForContent.
// Runs in a tiny Chromium page (bun test has no document). Port 1531.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { CHROME, click, closeBrowser, sleep, type Browser } from "@/lib/cdp-kit.test";
import { FOCUS_HOLD_MS } from "@/lib/focus-return";

let b: Browser | null = null;
const PORT = 1531;

const BUILDER = `
const entry = process.argv[2];
const outdir = process.argv[3];
const r = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  outdir,
  naming: "bundle.js",
  define: { "process.env.NODE_ENV": '"development"' },
});
if (!r.success) {
  console.error(r.logs.map(String).join("\\n"));
  process.exit(1);
}
`;

const ROOT = join(import.meta.dir, "..", "..");
const FOCUS_RETURN = join(import.meta.dir, "focus-return.ts");
const REACT = join(ROOT, "node_modules/react");
const REACT_DOM = join(ROOT, "node_modules/react-dom");
const REACT_DOM_CLIENT = join(ROOT, "node_modules/react-dom/client");
const ENTRY_SRC = `
import { createElement, useCallback, useLayoutEffect, useRef } from ${JSON.stringify(REACT)};
import { createRoot } from ${JSON.stringify(REACT_DOM_CLIENT)};
import { flushSync } from ${JSON.stringify(REACT_DOM)};
import { holdFocusTarget, triggerForContent, FOCUS_HOLD_MS, useRouteFocusHandoff } from ${JSON.stringify(FOCUS_RETURN)};

function Handoff() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const getTarget = useCallback(() => document.getElementById("pagebtn"), []);
  useRouteFocusHandoff(getTarget, rootRef);
  return createElement("div", { ref: rootRef, id: "page-root" },
    createElement("button", { id: "pagebtn", tabIndex: 0 }, "P"));
}

/** Samples activeElement in the layout phase of a sibling (after deleted
 *  useLayoutEffect cleanups, before useEffect). Distinguishes the two. */
function Witness() {
  useLayoutEffect(() => {
    const el = document.activeElement;
    (window as unknown as { __layoutSample: string }).__layoutSample =
      el && el.hasAttribute("data-focus-bridge") ? "bridge" : (el && (el.id || el.tagName)) || "null";
  });
  return null;
}

(window as unknown as Record<string, unknown>).__s20 = {
  holdFocusTarget, triggerForContent, FOCUS_HOLD_MS,
  createElement, createRoot, flushSync, Handoff, Witness,
};
(window as unknown as { __ready: boolean }).__ready = true;
`;

beforeAll(async () => {
  if (!CHROME) throw new Error("Chrome is required for S20 unit tests");
  const dir = mkdtempSync(join(resolve(tmpdir()), "s20u-"));
  const entry = join(dir, "entry.ts");
  writeFileSync(entry, ENTRY_SRC);
  const builder = join(dir, "build-entry.ts");
  writeFileSync(builder, BUILDER);
  const out = spawnSync("bun", [builder, entry, dir], {
    encoding: "utf8",
    cwd: join(import.meta.dir, "..", ".."),
    timeout: 60000,
  });
  if (out.status !== 0) throw new Error(`bundle failed: ${out.stdout}\n${out.stderr}`);
  writeFileSync(
    join(dir, "page.html"),
    `<!doctype html><meta charset="utf-8">
<span data-focus-bridge="" tabindex="-1" style="position:fixed;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0"></span>
<button id="a" tabindex="0">A</button>
<button id="b" tabindex="0">B</button>
<button id="trig" aria-controls="dlg">Open</button>
<iframe id="fr" title="embed" style="position:fixed;left:300px;top:20px;width:200px;height:80px;border:0" srcdoc="<input id=inner style='width:180px;height:60px'>"></iframe>
<div id="dlg" role="alertdialog" data-state="open" tabindex="-1" aria-labelledby="title">
  <h2 id="title">Title</h2>
  <button id="ok">OK</button>
</div>
<script type="module" src="bundle.js"></script>`,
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
  (globalThis as unknown as { __s20uServer: typeof server }).__s20uServer = server;
  const proc = spawn(
    CHROME!,
    ["--no-sandbox", "--disable-gpu", "--headless", "--remote-debugging-port=0", `--user-data-dir=${join(dir, "profile")}`, "--window-size=600,400", "about:blank"],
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
  if (!page) throw new Error("no page");
  const { Cdp } = await import("@/lib/cdp-kit.test");
  const cdp = await Cdp.connect(page.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  b = { cdp, proc, dir, bundleError: "" };
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${PORT}/page.html` });
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    const ok = await cdp.eval<boolean>("!!window.__ready && !!window.__s20").catch(() => false);
    if (ok) break;
    await sleep(50);
  }
  if (!(await cdp.eval<boolean>("!!window.__ready && !!window.__s20"))) throw new Error("unit page did not load");
  // A fresh headless page may report document.hasFocus() === false until it is
  // clicked; the M1 guard (rightly) takes no hold then. Click an empty spot once.
  await click(cdp, 10, 380);
  if (!(await cdp.eval<boolean>("document.hasFocus()"))) throw new Error("unit page has no focus");
}, 60000);

afterAll(async () => {
  await closeBrowser(b);
  try {
    (globalThis as unknown as { __s20uServer?: { stop: (f?: boolean) => void } }).__s20uServer?.stop(true);
  } catch {}
});

const ev = <T,>(js: string) => b!.cdp.eval<T>(js);

async function resetPage() {
  await ev(`(() => {
    const ok = document.getElementById('ok');
    if (ok) ok.disabled = false;
    const dlg = document.getElementById('dlg');
    if (dlg) { dlg.setAttribute('data-state', 'open'); dlg.setAttribute('aria-labelledby', 'title'); }
    document.getElementById('a')?.focus();
    document.body.focus?.();
    document.getElementById('a')?.blur();
    document.getElementById('b')?.blur();
    return document.activeElement && document.activeElement.tagName;
  })()`);
  // Let any pending hold release (pointerup path uses setTimeout 0).
  await ev(`document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`);
  await sleep(30);
}

test("holdFocusTarget: focusout with no relatedTarget is restored", async () => {
  await resetPage();
  const after = await ev<string>(`(() => {
    const a = document.getElementById('a');
    a.focus();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); // press lands on a non-focusable spot in this document
    window.__s20.holdFocusTarget(a);
    a.blur();
    return document.activeElement && document.activeElement.id;
  })()`);
  expect(after).toBe("a");
});

test("holdFocusTarget: released on pointerup", async () => {
  await resetPage();
  await ev(`(() => {
    const a = document.getElementById('a');
    a.focus();
    window.__s20.holdFocusTarget(a);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  })()`);
  await sleep(30);
  const after = await ev<string>(`(() => {
    document.getElementById('a').blur();
    return document.activeElement && (document.activeElement.id || document.activeElement.tagName);
  })()`);
  expect(after).toBe("BODY");
});

test("holdFocusTarget: released on Tab", async () => {
  await resetPage();
  const after = await ev<string>(`(() => {
    const a = document.getElementById('a');
    a.focus();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    window.__s20.holdFocusTarget(a);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    a.blur();
    return document.activeElement && (document.activeElement.id || document.activeElement.tagName);
  })()`);
  expect(after).toBe("BODY");
});

test("holdFocusTarget: released after the 1.5 s timeout (does not trap focus)", async () => {
  expect(FOCUS_HOLD_MS).toBe(1500);
  await resetPage();
  await ev(`(() => {
    const a = document.getElementById('a');
    a.focus();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); // long press: no pointerup
    window.__s20.holdFocusTarget(a);
  })()`);
  await sleep(FOCUS_HOLD_MS + 100);
  const after = await ev<string>(`(() => {
    document.getElementById('a').blur();
    return document.activeElement && (document.activeElement.id || document.activeElement.tagName);
  })()`);
  expect(after).toBe("BODY");
}, 5000);

test("holdFocusTarget: no hold when relatedTarget is set", async () => {
  await resetPage();
  const ids = await ev<string[]>(`(() => {
    const a = document.getElementById('a');
    const b = document.getElementById('b');
    a.focus();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    window.__s20.holdFocusTarget(a);
    b.focus();
    const afterMove = document.activeElement && document.activeElement.id;
    b.blur();
    const afterBlur = document.activeElement && (document.activeElement.id || document.activeElement.tagName);
    return [afterMove, afterBlur];
  })()`);
  expect(ids[0]).toBe("b");
  expect(ids[1]).toBe("BODY");
});

test("triggerForContent prefers aria-controls, not the dialog title", async () => {
  await resetPage();
  const id = await ev<string>(`(() => {
    const dlg = document.getElementById('dlg');
    const t = window.__s20.triggerForContent(dlg);
    return t ? t.id : 'null';
  })()`);
  expect(id).toBe("trig");
});

test("triggerForContent does not return a labelled title inside the content", async () => {
  await resetPage();
  const id = await ev<string>(`(() => {
    const dlg = document.getElementById('dlg');
    document.getElementById('trig').removeAttribute('aria-controls');
    const t = window.__s20.triggerForContent(dlg);
    document.getElementById('trig').setAttribute('aria-controls', 'dlg');
    return t ? t.id : 'null';
  })()`);
  expect(id).toBe("null");
});

test("disabled watcher parks focus on the open dialog, not body", async () => {
  await resetPage();
  await ev(`document.getElementById('ok').focus()`);
  const before = await ev<string>(`document.activeElement && document.activeElement.id`);
  expect(before).toBe("ok");
  await ev(`document.getElementById('ok').disabled = true`);
  await ev(`new Promise((r) => queueMicrotask(() => queueMicrotask(r)))`);
  const after = await ev<string>(`document.activeElement && (document.activeElement.id || document.activeElement.tagName)`);
  expect(after).toBe("dlg");
});

test("useRouteFocusHandoff restores in the layout-effect cleanup, before paint", async () => {
  await resetPage();
  const after = await ev<string>(`(() => {
    // Sibling Witness useLayoutEffect samples after deleted layout cleanups
    // and before useEffect. A full root.unmount() or a post-flushSync read
    // cannot tell them apart: React 19 flushSync also flushes useEffect.
    const host = document.getElementById('handoff-host') || document.createElement('div');
    host.id = 'handoff-host';
    document.body.appendChild(host);
    const { createElement, createRoot, flushSync, Handoff, Witness } = window.__s20;
    const App2 = ({ show }) => createElement("div", { id: "app-wrap" },
      show ? createElement(Handoff) : createElement("div", { id: "empty" }),
      createElement(Witness));
    const root = createRoot(host);
    window.__layoutSample = "unset";
    flushSync(() => { root.render(createElement(App2, { show: true })); });
    document.getElementById('pagebtn').focus();
    window.__layoutSample = "unset";
    flushSync(() => { root.render(createElement(App2, { show: false })); });
    const sample = window.__layoutSample;
    flushSync(() => { root.unmount(); });
    host.remove();
    return sample;
  })()`);
  expect(after).toBe("bridge");
});


async function iframeHoldCase(): Promise<string[]> {
  await resetPage();
  await ev(`(() => { const a = document.getElementById('a'); a.focus(); window.__s20.holdFocusTarget(a); })()`);
  // Real pointer press into the embed (like clicking into the Preview iframe), no pointerup in this document.
  await click(b!.cdp, 400, 60);
  await sleep(50);
  const early = await ev<string>(`document.activeElement && (document.activeElement.id || document.activeElement.tagName)`);
  await sleep(250);
  const late = await ev<string>(`document.activeElement && (document.activeElement.id || document.activeElement.tagName)`);
  const inner = await ev<string>(`(() => { const d = document.getElementById('fr').contentDocument; return d && d.activeElement ? (d.activeElement.id || d.activeElement.tagName) : 'none'; })()`);
  return [early, late, inner];
}

test("holdFocusTarget: clicking into an iframe is not pulled back (M1)", async () => {
  const [early, late, inner] = await iframeHoldCase();
  expect(early).toBe("fr");
  expect(late).toBe("fr");
  expect(inner).toBe("inner");
});

test("holdFocusTarget: window blur releases the hold (Alt+Tab, M1)", async () => {
  await resetPage();
  const after = await ev<string>(`(() => {
    const a = document.getElementById('a');
    a.focus();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    window.__s20.holdFocusTarget(a);
    window.dispatchEvent(new FocusEvent('blur'));
    a.blur();
    return document.activeElement && (document.activeElement.id || document.activeElement.tagName);
  })()`);
  expect(after).toBe("BODY");
});

test("holdFocusTarget: no hold is taken while an iframe has focus (M1)", async () => {
  await resetPage();
  await click(b!.cdp, 400, 60);
  await sleep(50);
  const after = await ev<string>(`(() => {
    const a = document.getElementById('a');
    window.__s20.holdFocusTarget(a);
    a.focus();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    a.blur();
    return document.activeElement && (document.activeElement.id || document.activeElement.tagName);
  })()`);
  expect(after).toBe("BODY");
});
