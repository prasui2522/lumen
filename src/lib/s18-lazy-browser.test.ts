// S18 (FOLLOWUPS item 9): lazyNamed renders ONE stable component type, so loading the chunk never remounts the lazy
// subtree, and a rejected import shows the error boundary once (no throw / reload loop). Real headless Chromium.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, bootBrowser, closeBrowser, sleep, type Browser } from "@/lib/cdp-kit.test";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s18-lazy-entry.tsx");
let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, `<div id="root"></div>`);
  if (b.bundleError) throw new Error(b.bundleError);
}, 60000);
afterAll(() => closeBrowser(b));
const ev = <T,>(js: string) => b!.cdp.eval<T>(js);
const stats = () => ev<{ loads: number; mounts: number; unmounts: number }>(`(({loads,mounts,unmounts})=>({loads,mounts,unmounts}))(window.__s18)`);
async function fresh() {
  await b!.cdp.send("Page.navigate", { url: "about:blank" });
  await b!.cdp.send("Page.navigate", { url: "file://" + join(b!.dir, "page.html") });
  for (let i = 0; i < 60 && !(await ev<boolean>(`!!window.__s18 && !!document.getElementById('fallback')`).catch(() => false)); i++) await sleep(50);
}

test("S18 lazyNamed: the lazy subtree is not remounted when the chunk loads (state kept), and a later host re-render keeps it", async () => {
  if (!CHROME) return;
  await fresh();
  expect(await ev<boolean>(`!!document.getElementById('fallback')`)).toBe(true);
  await ev(`window.__s18.resolve()`);
  for (let i = 0; i < 60 && !(await ev<boolean>(`!!document.getElementById('inner')`)); i++) await sleep(50);
  await ev(`document.getElementById('inner').click()`); // local state 1
  expect(await ev<string>(`document.getElementById('inner').textContent`)).toBe("inner 1");
  await ev(`window.__s18.rerender()`); // the host re-renders: before S18 this swapped React.lazy -> resolved (remount)
  await sleep(100);
  await ev(`window.__s18.rerender()`);
  await sleep(100);
  expect(await ev<string>(`document.getElementById('inner').textContent`)).toBe("inner 1");
  expect(await stats()).toEqual({ loads: 1, mounts: 1, unmounts: 0 });
}, 60000);

test("S18 lazyNamed: a rejected import shows the error boundary, loads once, and does not loop on re-renders", async () => {
  if (!CHROME) return;
  await fresh();
  const errors: string[] = [];
  await ev(`(window.__s18errs=[],window.addEventListener('error',e=>window.__s18errs.push(String(e.message))),window.addEventListener('unhandledrejection',e=>window.__s18errs.push('rejection:'+String(e.reason&&e.reason.message||e.reason))),1)`);
  await ev(`window.__s18.reject()`);
  for (let i = 0; i < 60 && !(await ev<boolean>(`!!document.getElementById('boundary')`)); i++) await sleep(50);
  expect(await ev<string>(`document.getElementById('boundary')?.textContent ?? ''`)).toBe("error: chunk failed");
  for (let k = 0; k < 3; k++) {
    await ev(`window.__s18.rerender()`);
    await sleep(100);
  }
  expect(await ev<boolean>(`!!document.getElementById('boundary')`)).toBe(true);
  expect((await stats()).loads).toBe(1);
  errors.push(...(await ev<string[]>(`window.__s18errs`)));
  expect(errors.filter((e) => /chunk failed/.test(e)).length).toBeLessThanOrEqual(1);
}, 60000);

test("S18 lazyNamed: a component preloaded before it mounts renders at once (no Suspense fallback)", async () => {
  if (!CHROME) return;
  await fresh();
  await ev(`window.__s18.preload2()`);
  await ev(`window.__s18.mount2()`);
  for (let i = 0; i < 40 && !(await ev<boolean>(`!!document.getElementById('second')`)); i++) await sleep(25);
  expect(await ev<boolean>(`!!document.getElementById('second')`)).toBe(true);
  expect(await ev<boolean>(`window.__s18.fallback2Seen`)).toBe(false);
}, 60000);

test("S18 lazyNamed source: one stable type (never React.lazy / resolved ?? Lazy), and a rejection is remembered", () => {
  const src = readFileSync(join(import.meta.dir, "lazy.ts"), "utf8");
  expect(src).not.toMatch(/import \{[^}]*\blazy\b[^}]*\} from "react"/);
  expect(src).not.toMatch(/resolved\s*\?\?\s*Lazy/);
  expect(src).toContain("if (failure) throw failure.error");
});
