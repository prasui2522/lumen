// S5 (c): English row labels read "Label row 1"; counted rows / columns follow the count ("1 row", "5 rows").
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phrase, phraseUnit } from "./phrases";

const ROOT = join(import.meta.dir, "..", "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("S5 row copy", () => {
  test("แถว is 'row' in English, so row-numbered labels read 'Label row 1'", () => {
    expect(phrase("en", "แถว")).toBe("row");
    expect(phrase("th", "แถว")).toBe("แถว");
    expect(`${phrase("en", "ป้ายกำกับ")} ${phrase("en", "แถว")} 1`).toBe("Label row 1");
    expect(`${phrase("en", "ลิงก์")} ${phrase("en", "เมนู")} 2 ${phrase("en", "แถว")} 3`).toBe("Link Menu 2 row 3");
  });

  test("counts pick the English plural; Thai has none", () => {
    expect(phraseUnit("en", 1, "แถว", "row", "rows")).toBe("row");
    expect(phraseUnit("en", 0, "แถว", "row", "rows")).toBe("rows");
    expect(phraseUnit("en", 5, "แถว", "row", "rows")).toBe("rows");
    expect(phraseUnit("th", 5, "แถว", "row", "rows")).toBe("แถว");
    expect(phraseUnit("th", 1, "คอลัมน์", "column", "columns")).toBe("คอลัมน์");
  });

  test("the counted sites use the plural helper, not the singular phrase", () => {
    const grid = src("src/components/database/TestDataGrid.tsx");
    expect(grid).toContain('{tr("ลบ")} {selected.size} {phraseUnit(locale, selected.size, "แถว", "row", "rows")}');
    const panel = src("src/components/editor/StylePanel.tsx");
    expect(panel).toContain('{columns.length} {unit(columns.length, "คอลัมน์", "column", "columns")} · {rows.length} {unit(rows.length, "แถว", "row", "rows")}');
    for (const s of [grid, panel]) expect(s).not.toMatch(/\{(selected\.size|rows\.length)\} \{tr\("แถว"\)\}/);
  });
});
