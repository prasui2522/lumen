// PHASE-11 S9 in a REAL Chromium: with the UI language set to English, strings converted in the S9 i18n sweep render
// in English (visible text, aria-labels and a toast sent through src/lib/toast.ts), and with Thai they stay the exact
// Thai copy. Plus a fast non-browser check that lib/toast puts every message through phrase().
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { toast as sonner } from "sonner";
import { toast } from "@/lib/toast";
import { setLocale } from "@/lib/locale";
import { phrase } from "@/lib/phrases";
import { EMPTY } from "@/lib/a25-kinds.test";
import { ALLOW_NO_CHROME, CHROME, bootBrowser, closeBrowser, openPage, type Browser } from "@/lib/cdp-kit.test";

const ENTRY = join(import.meta.dir, "..", "components", "editor", "s9-i18n-browser-entry.tsx");
const THAI = /[\u0E00-\u0E7F]/;

/** A sample of S9 keys and their English (also guards against an EN entry being dropped). */
const SAMPLE: [string, string][] = [
  ["บันทึกการเปลี่ยนแปลงไหม", "Save changes?"],
  ["ไม่บันทึก", "Don't Save"],
  ["ปรับขนาดแผง", "Resize panel"],
  ["ปรับขนาดแผงแยก (Resize split)", "Resize split"],
  ["ผืนผ้าใบ", "Canvas"],
  ["หน้ายังว่าง", "This page is empty"],
  ["เพิ่มตัวอย่างเนื้อหา", "Add sample content"],
  ["วางองค์ประกอบที่นี่", "Drop elements here"],
  ["เส้นขอบแยกด้าน", "Border per side"],
  ["แยกแต่ละด้าน", "Per side"],
  ["ความโปร่งของสี", "Color opacity"],
  ["บันทึกไม่สำเร็จ — ยังไม่ได้ออกจากหน้านี้", "Save failed. You are still on this page."],
  ["ข้อความว่างไม่ได้ — คงข้อความเดิมไว้", "Text cannot be empty. The original text was kept."],
  ["เปิดตัวแก้ไขไม่ได้", "The editor could not be opened"],
  ["ฉากหลังเบลอเปลืองหน่วยความจำ ใช้เท่าที่จำเป็น", "Backdrop blur uses a lot of memory. Use it only where needed."],
];

describe("S9 phrase table sample", () => {
  test("English for the converted keys; Thai stays the key", () => {
    for (const [th, en] of SAMPLE) {
      expect(phrase("en", th)).toBe(en);
      expect(phrase("th", th)).toBe(th);
    }
  });
});

describe("S9 lib/toast follows the UI language", () => {
  afterEach(() => setLocale("th"));
  test("error/success/info go through phrase()", () => {
    const err = spyOn(sonner, "error").mockImplementation(() => 1);
    const ok = spyOn(sonner, "success").mockImplementation(() => 1);
    const info = spyOn(sonner, "info").mockImplementation(() => 1);
    try {
      setLocale("en");
      toast.error("บันทึกไม่สำเร็จ");
      toast.success("ข้อความว่างไม่ได้ — คงข้อความเดิมไว้");
      toast.info("not a key, passes through");
      expect(err.mock.calls[0][0]).toBe("Save failed");
      expect(ok.mock.calls[0][0]).toBe("Text cannot be empty. The original text was kept.");
      expect(info.mock.calls[0][0]).toBe("not a key, passes through");
      setLocale("th");
      toast.error("บันทึกไม่สำเร็จ — ยังไม่ได้ออกจากหน้านี้");
      expect(err.mock.calls[1][0]).toBe("บันทึกไม่สำเร็จ — ยังไม่ได้ออกจากหน้านี้");
    } finally {
      err.mockRestore();
      ok.mockRestore();
      info.mockRestore();
    }
  });
});

type Read = {
  bodyText: string;
  error: string;
  dialog: string;
  split: string | null;
  borderToggle: string | null;
  cornerToggle: string | null;
  border: string;
  spacingToggle: string | null;
  spacingGroup: string | null;
  spacingInputs: (string | null)[];
  spacing: string;
  toast: string;
  toastClose: string | null;
  toaster: string | null;
  ariaLabels: string[];
};
const READ = `(() => {
  const q = (s) => document.querySelector(s);
  const t = (s) => (q(s)?.textContent ?? "");
  const a = (s) => q(s)?.getAttribute("aria-label") ?? null;
  return {
    bodyText: document.body.innerText,
    error: t("#s9-error"),
    dialog: t("[role=alertdialog],[role=dialog]"),
    split: a("#s9-split [role=separator]"),
    borderToggle: a("#s9-border button[aria-pressed]"),
    cornerToggle: document.querySelectorAll("#s9-border button[aria-pressed]")[1]?.getAttribute("aria-label") ?? null,
    border: t("#s9-border"),
    spacingToggle: a("#s9-spacing button"),
    spacingGroup: a("#s9-spacing [role=group]"),
    spacingInputs: [...document.querySelectorAll("#s9-spacing [role=group] input")].map((i) => i.getAttribute("aria-label")),
    spacing: t("#s9-spacing"),
    toast: t("[data-sonner-toast]"),
    toastClose: a("[data-sonner-toast] [data-close-button]"),
    toaster: q("section[aria-label]")?.getAttribute("aria-label") ?? null,
    ariaLabels: [...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")),
  };
})()`;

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
  for (let i = 0; i < 40; i++) {
    const r = (await b!.cdp.eval(READ)) as Read;
    if (r.toast) return r;
    await new Promise((res) => setTimeout(res, 50));
  }
  return (await b!.cdp.eval(READ)) as Read;
}

describe.skipIf(!CHROME && ALLOW_NO_CHROME)("S9 EN mode in a real Chromium", () => {
  test("Chromium is available (set WB_ALLOW_NO_CHROME=1 to skip)", () => {
    expect(CHROME).toBeTruthy();
  });

  test("English: converted text, aria-labels and the toast are English, with no Thai left on screen", async () => {
    const r = await load("en");
    expect(r.error).toContain("The editor could not be opened");
    expect(r.error).toContain("Technical details");
    expect(r.error).toContain("Reload");
    expect(r.error).toContain("Back to projects");
    expect(r.dialog).toContain("Save changes?");
    expect(r.dialog).toContain("You have unsaved changes. If you close without saving, they will be lost.");
    expect(r.dialog).toContain("Don't Save");
    expect(r.split).toBe("Resize split");
    expect(r.borderToggle).toBe("Border per side");
    expect(r.cornerToggle).toBe("Radius per corner");
    expect(r.border).toContain("Top");
    expect(r.border).toContain("Top left");
    expect(r.spacingToggle).toBe("Per side");
    expect(r.spacingGroup).toBe("Padding");
    expect(r.spacingInputs).toEqual(["Padding Top", "Padding Right", "Padding Bottom", "Padding Left"]);
    expect(r.toast).toContain("Save failed. You are still on this page.");
    expect(r.toastClose).toBe("Close notification");
    expect(r.toaster ?? "").toStartWith("Notifications");
    expect(r.bodyText.split("\n").filter((l) => THAI.test(l))).toEqual([]);
    expect(r.ariaLabels.filter((l) => THAI.test(l ?? ""))).toEqual([]);
  }, 60000);

  test("Thai: the same spots keep the exact Thai copy", async () => {
    const r = await load("th");
    expect(r.error).toContain("เปิดตัวแก้ไขไม่ได้");
    expect(r.error).toContain("รายละเอียดทางเทคนิค");
    expect(r.dialog).toContain("บันทึกการเปลี่ยนแปลงไหม");
    expect(r.dialog).toContain("มีการแก้ไขที่ยังไม่ได้บันทึก ถ้าปิดโดยไม่บันทึก การแก้ไขจะหายไป");
    expect(r.dialog).toContain("ไม่บันทึก");
    expect(r.split).toBe("ปรับขนาดแผงแยก (Resize split)");
    expect(r.borderToggle).toBe("เส้นขอบแยกด้าน");
    expect(r.cornerToggle).toBe("มุมโค้งแยกมุม");
    expect(r.spacingToggle).toBe("แยกแต่ละด้าน");
    expect(r.spacingInputs).toEqual(["ระยะใน บน", "ระยะใน ขวา", "ระยะใน ล่าง", "ระยะใน ซ้าย"]);
    expect(r.toast).toContain("บันทึกไม่สำเร็จ — ยังไม่ได้ออกจากหน้านี้");
    expect(r.toastClose).toBe("ปิดการแจ้งเตือน");
    expect(r.toaster ?? "").toStartWith("การแจ้งเตือน");
  }, 60000);
});
