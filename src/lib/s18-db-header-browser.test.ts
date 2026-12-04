// S18 (S12 Low 2a) in real headless Chromium with the app's Tailwind CSS: the Database mode schema header, EN + TH.
// The "Primary key" header keeps a visible gap before the next header ("Default"): the PK column has a min width.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, bootBrowser, closeBrowser, sleep, type Browser } from "@/lib/cdp-kit.test";
import { s14Css } from "@/lib/s14-fixture.test";

const ENTRY = join(import.meta.dir, "..", "components", "database", "s18-db-entry.tsx");
const SHOTS = process.env.S18_SHOTS ?? "";
const TAG = process.env.S18_TAG ?? "x";
let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, `<div id="root"></div>`, await s14Css());
  if (b.bundleError) throw new Error(b.bundleError);
}, 120000);
afterAll(() => closeBrowser(b));

for (const locale of ["en", "th"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`S18 2a ${locale} ${theme}: Database header — gap between "Primary key" and the next header ≥ 16 px`, async () => {
      if (!CHROME) return;
      const { cdp } = b!;
      await cdp.send("Page.navigate", { url: "about:blank" });
      if (b!.scriptId) await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: b!.scriptId }).catch(() => {});
      b!.scriptId = (await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{}` })).identifier;
      await cdp.send("Page.navigate", { url: "file://" + join(b!.dir, "page.html") });
      for (let i = 0; i < 80 && !(await cdp.eval<boolean>(`document.querySelectorAll('thead th').length>3`).catch(() => false)); i++) await sleep(50);
      await cdp.eval(`document.documentElement.classList.toggle('dark',${theme === "dark"});1`);
      await sleep(300);
      const hd = await cdp.eval<{ t: string; l: number; r: number; cellL: number; cellR: number }[]>(`[...document.querySelectorAll('thead th')].map(e=>{const rg=document.createRange();rg.selectNodeContents(e);const t=rg.getBoundingClientRect();const c=e.getBoundingClientRect();return {t:e.textContent.trim(),l:t.left,r:t.right,cellL:c.left,cellR:c.right}})`);
      const pk = hd.findIndex((h) => /Primary key|คีย์หลัก/.test(h.t));
      expect(pk).toBeGreaterThanOrEqual(0);
      const gap = hd[pk + 1].l - hd[pk].r;
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        const clip = await cdp.eval(`(()=>{const t=document.querySelector('table');const r=t.getBoundingClientRect();return {x:Math.max(0,r.x-8),y:Math.max(0,r.y-60),width:Math.min(1100,r.width+16),height:260,scale:2}})()`);
        const r = await cdp.send("Page.captureScreenshot", { format: "png", clip });
        writeFileSync(join(SHOTS, `${TAG}-2a-${locale}-db-header-${theme}.png`), Buffer.from(r.data, "base64"));
      }
      expect(gap).toBeGreaterThanOrEqual(16);
    }, 120000);
  }
}
