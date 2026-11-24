// S9b Designer Lows in a REAL Chromium (entry: s9b-lows-browser-entry.tsx), both UI languages:
//   1. the opacity slider thumb is named in the UI language (it used the raw Thai label);
//   2. the page-options button names the default page as the Pages list shows it ("Page options Home");
//   3. the shadcn dialog's corner X is named "ปิด" in Thai and "Close" in English (was always "Close");
//   4. FieldRow `wrap` lets a long caption wrap instead of truncating (class check; layout is in the real-app check).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EMPTY } from "@/lib/a25-kinds.test";
import { ALLOW_NO_CHROME, CHROME, bootBrowser, closeBrowser, openPage, type Browser } from "@/lib/cdp-kit.test";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s9b-lows-browser-entry.tsx");
type Read = { thumb: string | null; pageOptions: string[]; close: string | null; wrapCls: string; plainCls: string };
const READ = `(() => ({
  thumb: document.querySelector("#s9b-opacity [data-slot=slider-thumb]")?.getAttribute("aria-label") ?? null,
  pageOptions: [...document.querySelectorAll("#s9b-pages [aria-haspopup=menu][aria-label]")].map((e) => e.getAttribute("aria-label")),
  close: document.querySelector("[role=dialog] [data-slot=dialog-close] .sr-only")?.textContent ?? null,
  wrapCls: document.querySelector("#s9b-bf-label span:last-child")?.className ?? "",
  plainCls: document.querySelector("#s9b-plain-label span:last-child")?.className ?? "",
}))()`;

let b: Browser | null = null;
beforeAll(async () => {
  if (!CHROME) return;
  b = await bootBrowser(ENTRY, `<div id="root"></div>`);
  if (b.bundleError) throw new Error(b.bundleError);
}, 180000);
afterAll(async () => {
  await closeBrowser(b);
});

async function load(locale: "th" | "en"): Promise<Read> {
  await openPage(b!, EMPTY, `try{localStorage.setItem("wb.locale",${JSON.stringify(locale)})}catch{}`);
  return (await b!.cdp.eval(READ)) as Read;
}

describe.skipIf(!CHROME && ALLOW_NO_CHROME)("S9b Designer Lows in a real Chromium", () => {
  test("Chromium is available (set WB_ALLOW_NO_CHROME=1 to skip)", () => {
    expect(CHROME).toBeTruthy();
  });

  test("English: opacity thumb, page options, dialog close", async () => {
    const r = await load("en");
    expect(r.thumb).toBe("Opacity");
    expect(r.pageOptions).toEqual(["Page options Home"]);
    expect(r.close).toBe("Close");
    expect(r.wrapCls).toContain("line-clamp-2");
    expect(r.wrapCls).not.toContain("truncate");
    expect(r.plainCls).toBe("truncate");
  }, 60000);

  test("Thai: the same names in exact Thai", async () => {
    const r = await load("th");
    expect(r.thumb).toBe("ความทึบ");
    expect(r.pageOptions).toEqual(["ตัวเลือกหน้า หน้าแรก"]);
    expect(r.close).toBe("ปิด");
  }, 60000);
});
