// S25 (FOLLOWUPS 98.3 slice A): every display site that used to show a raw Rust/IPC string now runs it through the
// existing mappers (phraseIpcError / toastIpcError). No new copy: Thai stays byte-identical (the mapper returns the
// input untouched in Thai), English comes from the tables that already exist, and a string with no row passes through.
// One test per site: (a) the site's source is wrapped (a mutant that drops the call fails here), and (b) the mapper,
// run with that site's real Rust text, leaves Thai unchanged and gives the mapped English.
// db-export is also run for real (injected deps); the Tauri-bound components are guarded by source, not rendered.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exportSql, type SqlExportDeps } from "./db-export";
import { addTable, EMPTY_DB_MODEL } from "./db-model";
import { phraseIpcError, toastIpcError } from "./ipc-error-i18n";
import { setLocale } from "./locale";
import { phrase } from "./phrases";

const SRC = join(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

type Site = {
  id: string;
  file: string;
  /** The wrapped form that must be present. */
  wrapped: RegExp;
  /** The old raw form that must be gone. */
  raw: RegExp;
  /** Real Rust/IPC text that reaches the site. */
  th: string;
  en: string;
};

const SITES: Site[] = [
  {
    id: "ProjectListPage: store error alert",
    file: "pages/ProjectListPage.tsx",
    wrapped: /<AlertDescription>\{phraseIpcError\(locale, error\)\}<\/AlertDescription>/,
    raw: /<AlertDescription>\{error\}<\/AlertDescription>/,
    th: "อ่านโฟลเดอร์โปรเจกต์ไม่สำเร็จ: denied",
    en: "Could not read the project folder: denied",
  },
  {
    id: "ProjectListPage: import (folder / zip) error alert",
    file: "pages/ProjectListPage.tsx",
    wrapped: /<AlertDescription>\{phraseIpcError\(locale, importError\)\}<\/AlertDescription>/,
    raw: /<AlertDescription>\{importError\}<\/AlertDescription>/,
    th: "ไฟล์ zip ใช้ไม่ได้",
    en: "Zip file is unusable",
  },
  {
    id: "EditorPage: open site folder toast",
    file: "pages/EditorPage.tsx",
    wrapped: /toast\.error\(toastIpcError\(errMessage\(e\)\)\)/,
    raw: /toast\.error\(errMessage\(e\)\)/,
    th: "ยังไม่มีโฟลเดอร์โปรเจกต์ — บันทึกก่อน",
    en: "No project folder yet — save first",
  },
  {
    id: "EditorPage: zip export {message} slot",
    file: "pages/EditorPage.tsx",
    wrapped: /\.replace\("\{message\}", \(\) => toastIpcError\(errMessage\(e\)\)\)/,
    raw: /\.replace\("\{message\}", \(\) => errMessage\(e\)\)/,
    th: "สร้างไฟล์ zip ไม่สำเร็จ: disk full",
    en: "Could not create the zip file: disk full",
  },
  {
    id: "db-export: save-dialog failure slot",
    file: "lib/db-export.ts",
    wrapped: /catch \(e\) \{\s*deps\.toast\.error\(fill\("ส่งออกไม่สำเร็จ: \{message\}", \{ message: toastIpcError\(errMessage\(e\)\) \}\)\);\s*return \{ status: "failed" \};\s*\}\s*if \(!dest\)/,
    raw: /message: errMessage\(e\) \}/,
    th: "ตำแหน่งบันทึกไม่ถูกต้อง",
    en: "Invalid save location",
  },
  {
    id: "db-export: db_sql_export write failure slot",
    file: "lib/db-export.ts",
    wrapped: /const name = baseName\(written\)[\s\S]*?catch \(e\) \{\s*deps\.toast\.error\(fill\("ส่งออกไม่สำเร็จ: \{message\}", \{ message: toastIpcError\(errMessage\(e\)\) \}\)\);/,
    raw: /message: errMessage\(e\) \}/,
    th: "บันทึกไฟล์ไม่ได้: denied",
    en: "Could not save the file: denied",
  },
  {
    id: "StylePanel: import_image toast",
    file: "components/editor/StylePanel.tsx",
    wrapped: /function errText\(e: unknown, fallback: string\): string \{\s*if \(typeof e === "string" && e\.trim\(\)\) return toastIpcError\(e\);\s*if \(e instanceof Error && e\.message\.trim\(\)\) return toastIpcError\(e\.message\);\s*return fallback;/,
    raw: /return e\.message;/,
    th: "รหัสรูปไม่ถูกต้อง",
    en: "Invalid image id",
  },
  {
    id: "code-view: write_project_file announce",
    file: "components/editor/code-view.tsx",
    wrapped: /writeTemplate\(path, text\)\.catch\(\(e: unknown\) => announce\(toastIpcError\(e instanceof Error \? e\.message : String\(e\)\)\)\)/,
    raw: /\.catch\(\(e: unknown\) => announce\(e instanceof Error/,
    th: "ชื่อไฟล์ในโปรเจกต์ไม่ถูกต้อง",
    en: "Invalid file name in the project",
  },
  {
    id: "code-view: parse_site_json error line",
    file: "components/editor/code-view.tsx",
    wrapped: /\? toastIpcError\(raw\)\s*:\s*`\$\{phrase\(peekLocale\(\), "JSON ไม่ถูกต้อง"\)\}: \$\{toastIpcError\(raw\)\}`/,
    raw: /\?\s*raw\s*:\s*`\$\{phrase\(peekLocale\(\), "JSON ไม่ถูกต้อง"\)\}: \$\{raw\}`/,
    th: "เอกสารไม่ถูกต้อง: x",
    en: "Document is invalid: x",
  },
  {
    id: "code-view: open_export_folder announce",
    file: "components/editor/code-view.tsx",
    wrapped: /open_export_folder", \{ destPath: path \}\)\.catch\(\(e: unknown\) => \{\s*announce\(toastIpcError\(e instanceof Error \? e\.message : String\(e\)\)\);/,
    raw: /open_export_folder", \{ destPath: path \}\)\.catch\(\(e: unknown\) => \{\s*announce\(e instanceof Error/,
    th: "ไม่พบโฟลเดอร์ปลายทาง",
    en: "Destination folder not found",
  },
  {
    id: "code-view: file list error",
    file: "components/editor/code-view.tsx",
    wrapped: /role="alert">\s*\{toastIpcError\(error\)\}/,
    raw: /role="alert">\s*\{error\}/,
    th: "อ่านโฟลเดอร์โปรเจกต์ไม่สำเร็จ: x",
    en: "Could not read the project folder: x",
  },
  {
    id: "PreviewStage: preview error line",
    file: "components/editor/PreviewStage.tsx",
    wrapped: /\{toastIpcError\(previewError\)\}/,
    raw: /\{previewError\}/,
    th: "ไม่พบ src/data/site.json",
    en: "src/data/site.json not found",
  },
  {
    id: "DeviceStage: test-db open failure toast",
    file: "components/editor/preview/DeviceStage.tsx",
    wrapped: /toast\.error\(opened\.error != null \? toastIpcError\(opened\.error\) : tr\("บันทึกไม่สำเร็จ"\)\)/,
    raw: /toast\.error\(opened\.error \?\? /,
    th: "เปิดข้อมูลทดสอบไม่ได้: x",
    en: "Could not open test data: x",
  },
  {
    id: "DeviceStage: form submit failure toast",
    file: "components/editor/preview/DeviceStage.tsx",
    wrapped: /else toast\.error\(r\.error != null \? toastIpcError\(r\.error\) : tr\("บันทึกไม่สำเร็จ"\)\)/,
    raw: /else toast\.error\(r\.error \?\? /,
    th: "อัปเดตข้อมูลทดสอบไม่ได้",
    en: "Could not update test data",
  },
];

describe("S25 raw Rust text sites", () => {
  afterEach(() => setLocale("th"));

  for (const s of SITES) {
    test(s.id, () => {
      const src = read(s.file);
      expect(src).toMatch(s.wrapped);
      expect(src).not.toMatch(s.raw);
      // Thai: byte-identical, English: from the existing tables.
      expect(phraseIpcError("th", s.th)).toBe(s.th);
      expect(phraseIpcError("en", s.th)).toBe(s.en);
      setLocale("en");
      expect(toastIpcError(s.th)).toBe(s.en);
      setLocale("th");
      expect(toastIpcError(s.th)).toBe(s.th);
    });
  }

  test("every site in the table is a distinct display site (14)", () => {
    expect(new Set(SITES.map((s) => s.id)).size).toBe(14);
  });

});

describe("S25 db-export, run for real: slot is mapped in EN, byte-identical in TH", () => {
  afterEach(() => setLocale("th"));
  const model = addTable(EMPTY_DB_MODEL).model;
  const run = async (lang: "th" | "en", fail: "save" | "write", msg: string) => {
    const errs: string[] = [];
    const d: SqlExportDeps = {
      save: async () => {
        if (fail === "save") throw new Error(msg);
        return "/tmp/a.sql";
      },
      invoke: async () => {
        throw new Error(msg);
      },
      toast: { success: () => {}, error: (m) => errs.push(m) },
    };
    setLocale(lang);
    expect(await exportSql(model, "p", false, d)).toEqual({ status: "failed" });
    return errs;
  };

  test("write failure (db_sql_export)", async () => {
    expect(await run("th", "write", "บันทึกไฟล์ไม่ได้: denied")).toEqual(["ส่งออกไม่สำเร็จ: บันทึกไฟล์ไม่ได้: denied"]);
    expect(await run("en", "write", "บันทึกไฟล์ไม่ได้: denied")).toEqual([
      `${phrase("en", "ส่งออกไม่สำเร็จ: {message}").replace("{message}", "Could not save the file: denied")}`,
    ]);
  });

  test("save-dialog failure", async () => {
    expect(await run("th", "save", "ตำแหน่งบันทึกไม่ถูกต้อง")).toEqual(["ส่งออกไม่สำเร็จ: ตำแหน่งบันทึกไม่ถูกต้อง"]);
    const en = await run("en", "save", "ตำแหน่งบันทึกไม่ถูกต้อง");
    expect(en[0]).toContain("Invalid save location");
    expect(en[0]).not.toMatch(/[\u0E00-\u0E7F]/);
  });
});

describe("S25 pass-through list, flipped by S26-B (these two now have an English row)", () => {
  const MAPPED: [string, string][] = [
    ["รองรับเฉพาะ jpeg, png, gif และ webp", "Only JPEG, PNG, GIF and WebP images are supported"], // assets.rs: StylePanel + phase6b image import
    ["ไฟล์นี้สร้างจากข้อมูลหน้า — แก้ที่ผืนผ้าหรือ site.json", "This file is generated from page data — edit it on the canvas or in site.json"], // commands.rs write_project_file: code-view announce
  ];
  for (const [u, e] of MAPPED) {
    test(u, () => {
      expect(phraseIpcError("th", u)).toBe(u);
      expect(phraseIpcError("en", u)).toBe(e);
    });
  }
});
