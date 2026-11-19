import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { text } from "@/lib/messages";
import { phrase } from "@/lib/phrases";

const ROOT = join(import.meta.dir, "..", "..");

describe("S3 Split + A5 เปิดโฟลเดอร์", () => {
  test("ModeSwitch and EditorPage include split", () => {
    const store = readFileSync(join(ROOT, "src/stores/editor-store.ts"), "utf8");
    expect(store).toMatch(/EditorMode = .*\| "split"/);
    const mode = readFileSync(join(ROOT, "src/components/editor/ModeSwitch.tsx"), "utf8");
    expect(mode).toContain('value="split"');
    // the Split label is the message key "split" (Thai แยก, English Split), rendered inside the split item
    expect(mode).toMatch(/<ToggleGroupItem value="split"[^>]*>[\s\S]*?<span>\{t\("split"\)\}<\/span>/);
    expect(mode).toContain("const t = useT();");
    expect(text("th", "split")).toBe("แยก");
    expect(text("en", "split")).toBe("Split");
    const page = readFileSync(join(ROOT, "src/pages/EditorPage.tsx"), "utf8");
    expect(page).toContain('mode === "split"');
    expect(page).toContain("<SplitStage");
  });

  test("SplitDivider has A3 separator contract", () => {
    const src = readFileSync(
      join(ROOT, "src/components/editor/SplitDivider.tsx"),
      "utf8",
    );
    expect(src).toContain('role="separator"');
    expect(src).toContain("aria-valuemin");
    expect(src).toContain("aria-valuemax");
    expect(src).toContain("aria-valuenow");
    expect(src).toContain("ปรับขนาดแผงแยก (Resize split)");
    expect(src).toContain("resetSplitSize");
    expect(src).toContain("onDoubleClick");
  });

  test("code-view has copy, open folder, tabs", () => {
    const src = readFileSync(join(ROOT, "src/components/editor/code-view.tsx"), "utf8");
    // the labels go through the phrase table: Thai literal in p(...), each with an English entry
    expect(src).toContain('{p("คัดลอกโค้ด")}');
    expect(src).toContain('{p("เปิดโฟลเดอร์")}');
    expect(src).toContain('p("ยังไม่ได้ส่งออกโปรเจกต์")');
    expect(src).toContain('invoke("open_export_folder"');
    expect(src).toContain('aria-label={p("โค้ดโปรเจกต์ (Project code)")}');
    const en: Record<string, string> = {
      "คัดลอกโค้ด": "Copy code",
      "เปิดโฟลเดอร์": "Open folder",
      "ยังไม่ได้ส่งออกโปรเจกต์": "Project not exported yet",
      "โค้ดโปรเจกต์ (Project code)": "Project code",
    };
    for (const [th, want] of Object.entries(en)) {
      expect(phrase("th", th)).toBe(th);
      expect(phrase("en", th)).toBe(want);
    }
  });
});
