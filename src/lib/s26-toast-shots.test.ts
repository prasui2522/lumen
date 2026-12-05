// S26 in REAL headless Chromium: the real app Toaster shows the S26 copy through the same call the error sites use
// (toast.error(toastIpcError(msg))). Record-only shots: S26_SHOTS=<dir> writes the 4 PNGs (image import + preset error, TH/EN).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BODY } from "@/lib/a25-kinds.test";
import { s14Css } from "@/lib/s14-fixture.test";
import { CHROME, bootBrowser, closeBrowser, openPage, sleep, type Browser } from "@/lib/cdp-kit.test";

const SHOTS = process.env.S26_SHOTS ?? "";
let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(join(import.meta.dir, "..", "components", "editor", "s26-toast-entry.tsx"), BODY, await s14Css());
  if (b.bundleError) throw new Error(b.bundleError);
}, 120000);
afterAll(() => closeBrowser(b));

const CASES = [
  {
    id: "image-import",
    th: "รองรับเฉพาะ jpeg, png, gif และ webp",
    en: "Only JPEG, PNG, GIF and WebP images are supported",
  },
  {
    id: "preset-error",
    th: "คลังเต็ม (สูงสุด 200 รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่",
    en: "Library full (max 200 rows), remove unused items and try again",
  },
];

async function show(msg: string, locale: "th" | "en") {
  await openPage(b!, {}, `window.__MSG=${JSON.stringify(msg)};try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{};`);
  for (let i = 0; i < 100; i++) {
    if (await b!.cdp.eval<boolean>(`!!document.querySelector('[data-sonner-toast]')`)) break;
    await sleep(50);
  }
  await sleep(500);
  return b!.cdp.eval<string>(`document.querySelector('[data-sonner-toast]')?.textContent ?? ''`);
}

async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await b!.cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 760, deviceScaleFactor: 2, mobile: false });
  const rect = await b!.cdp.eval<{ x: number; y: number; width: number; height: number }>(
    `(()=>{const r=document.querySelector('[data-sonner-toast]').getBoundingClientRect();return {x:Math.max(0,r.left-16),y:Math.max(0,r.top-16),width:r.width+32,height:r.height+32}})()`,
  );
  const r = await b!.cdp.send("Page.captureScreenshot", { format: "png", clip: { ...rect, scale: 1 } });
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
}

describe.skipIf(!CHROME)("S26: real toast, TH and EN", () => {
  for (const c of CASES) {
    test(`${c.id}: Thai exact in TH, mapped English in EN`, async () => {
      expect(await show(c.th, "th")).toContain(c.th);
      await shot(`s26-${c.id}-th.png`);
      const t = await show(c.th, "en");
      expect(t).toContain(c.en);
      expect(t).not.toMatch(/[\u0E00-\u0E7F]/);
      await shot(`s26-${c.id}-en.png`);
    });
  }
});
