// S9b item b: the last Thai-only toast / error strings follow the UI language; the Thai output stays byte-identical.
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { toast as sonner } from "sonner";
import { toast } from "./toast";
import { exportSql, type SqlExportDeps } from "./db-export";
import { addTable, EMPTY_DB_MODEL } from "./db-model";
import { exportOpenProject } from "./export-project";
import { setLocale } from "./locale";
import { phrase } from "./phrases";
import { useProjectsStore } from "@/stores/projects-store";

function deps(dest: string | null, result: unknown = "/tmp/x/My Site-schema.sql") {
  const log: string[] = [];
  const d: SqlExportDeps = {
    save: async () => dest,
    invoke: async () => {
      if (result instanceof Error) throw result;
      return result;
    },
    toast: { success: (m) => log.push(`ok ${m}`), error: (m) => log.push(`err ${m}`) },
  };
  return { d, log };
}

describe("S9b strings", () => {
  afterEach(() => setLocale("th"));

  test(".sql export toasts: English prefixes in English, exact Thai in Thai", async () => {
    const m = addTable(EMPTY_DB_MODEL).model;
    const noPk = { ...m, tables: [{ ...m.tables[0]!, primaryKey: [] }] };
    const unnamed = { ...noPk, tables: [{ ...noPk.tables[0]!, name: "" }] };
    const run = async () => {
      const out: string[] = [];
      for (const [model, dest, result, unsaved] of [
        [EMPTY_DB_MODEL, "/tmp/a.sql", "x", false],
        [noPk, "/tmp/a.sql", "x", false],
        [unnamed, "/tmp/a.sql", "x", false],
        [m, "/tmp/a.sql", new Error("denied $& $1"), false],
        [m, "/tmp/x/My Site-schema.sql", "/tmp/x/My Site-schema.sql", true],
        [m, "/tmp/x/My Site-schema.sql", "/tmp/x/My Site-schema.sql", false],
      ] as const) {
        const { d, log } = deps(dest, result);
        await exportSql(model, "My Site", unsaved, d);
        out.push(...log);
      }
      return out;
    };
    setLocale("th");
    const th = await run();
    expect(th).toEqual([
      "err ส่งออกไม่ได้: ต้องมีอย่างน้อย 1 ตาราง",
      "err ส่งออกไม่ได้: table_1 — ต้องมีคีย์หลัก",
      "err ส่งออกไม่ได้: (ไม่มีชื่อ) — " + th[2]!.split(" — ")[1],
      "err ส่งออกไม่สำเร็จ: denied $& $1",
      "ok ส่งออกแล้ว: My Site-schema.sql (รวมการแก้ไขที่ยังไม่บันทึก)",
      "ok ส่งออกแล้ว: My Site-schema.sql",
    ]);
    setLocale("en");
    const en = await run();
    expect(en[0]).toStartWith("err Could not export: ");
    expect(en[1]).toStartWith("err Could not export: table_1 — ");
    expect(en[2]).toStartWith("err Could not export: (untitled) — ");
    expect(en.slice(3)).toEqual([
      "err Export failed: denied $& $1",
      "ok Exported: My Site-schema.sql (includes unsaved changes)",
      "ok Exported: My Site-schema.sql",
    ]);
    for (const line of en) expect(line).not.toMatch(/ส่งออก|ไม่มีชื่อ|รวมการแก้ไข/);
  });

  test("export with no open project: the error follows the UI language", async () => {
    useProjectsStore.setState({ openId: null, openDocument: null });
    setLocale("en");
    await expect(exportOpenProject()).rejects.toThrow("No project is open");
    setLocale("th");
    await expect(exportOpenProject()).rejects.toThrow("ไม่มีโปรเจกต์ที่เปิดอยู่");
  });

  test("FormDbActions skip counts have English keys with a {n} slot", () => {
    expect(phrase("en", "ข้ามแล้ว {n} รายการ").replace("{n}", "2")).toBe("Skipped: 2");
    expect(phrase("en", "ข้ามหน้าที่แก้แล้ว {n} รายการ").replace("{n}", "3")).toBe("Skipped edited pages: 3");
    expect(phrase("th", "ข้ามหน้าที่แก้แล้ว {n} รายการ").replace("{n}", "3")).toBe("ข้ามหน้าที่แก้แล้ว 3 รายการ");
  });
});

describe("S9b lib/toast.message", () => {
  afterEach(() => setLocale("th"));
  test("message and its description follow the UI language", () => {
    const msg = spyOn(sonner, "message").mockImplementation(() => 1);
    try {
      setLocale("en");
      toast.message("ไม่มีหน้าใหม่ที่จะสร้าง", "ข้ามแล้ว {n} รายการ".replace("{n}", "2"));
      expect(msg.mock.calls[0]![0]).toBe("No new pages to create");
      setLocale("th");
      toast.message("ไม่มีหน้าใหม่ที่จะสร้าง");
      expect(msg.mock.calls[1]![0]).toBe("ไม่มีหน้าใหม่ที่จะสร้าง");
      expect((msg.mock.calls[1]![1] as { description?: string }).description).toBeUndefined();
    } finally {
      msg.mockRestore();
    }
  });
});

/** WORDING.md (S9b item d): the seven EN changes, exact. */
const S9B_WORDING: [string, string, string][] = [
  ["เปิดตัวแก้ไขไม่ได้", "The editor could not open", "The editor could not be opened"],
  ["ไม่บันทึก", "Don't save", "Don't Save"],
  ["ลิงก์ยืนยัน", "Confirm link", "Confirmation link"],
  ["ลิงก์ยกเลิก", "Cancel link", "Cancellation link"],
  ["เลือกจากระบบ…", "System picker…", "System color picker…"],
  ["หมุนสี", "Hue rotate", "Hue rotation"],
  ["สลับแนวแบ่ง", "Flip split", "Toggle split orientation"],
];

describe("S9b wording", () => {
  test("the seven EN changes, Thai keys unchanged", () => {
    for (const [th, , to] of S9B_WORDING) {
      expect(phrase("en", th)).toBe(to);
      expect(phrase("th", th)).toBe(th);
    }
    // PM: the split button and its accessible name say the same thing.
    expect(phrase("en", "สลับแนวแบ่ง (Toggle split orientation)")).toBe(phrase("en", "สลับแนวแบ่ง"));
  });
});
