// S9 PM ruling (b): the native save-dialog titles follow the UI language (phrase(peekLocale(), …)); Thai stays exact.
// Rule 5 of s9-i18n-source.test.ts guards both save() call sites statically; this runs the .sql export for real.
import { afterEach, describe, expect, test } from "bun:test";
import { exportSql, type SqlExportDeps } from "./db-export";
import { addTable, EMPTY_DB_MODEL } from "./db-model";
import { setLocale } from "./locale";
import { phrase } from "./phrases";

function titleOf() {
  const titles: string[] = [];
  const d: SqlExportDeps = {
    save: async (o) => (titles.push(o.title), null),
    invoke: async () => "",
    toast: { success: () => {}, error: () => {} },
  };
  return { d, titles };
}

describe("S9 native save-dialog titles", () => {
  afterEach(() => setLocale("th"));

  test(".sql export: English title in English, the exact Thai in Thai", async () => {
    const m = addTable(EMPTY_DB_MODEL).model;
    const en = titleOf();
    setLocale("en");
    expect(await exportSql(m, "My Site", false, en.d)).toEqual({ status: "cancelled" });
    expect(en.titles).toEqual(["Export database schema"]);
    const th = titleOf();
    setLocale("th");
    await exportSql(m, "My Site", false, th.d);
    expect(th.titles).toEqual(["ส่งออกโครงสร้างฐานข้อมูล"]);
  });

  test("site export title key has English", () => {
    expect(phrase("en", "ส่งออกเว็บไซต์")).toBe("Export website");
    expect(phrase("th", "ส่งออกเว็บไซต์")).toBe("ส่งออกเว็บไซต์");
  });
});
