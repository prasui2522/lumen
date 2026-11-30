import { afterEach, describe, expect, test } from "bun:test";
import { exportSql, type SqlExportDeps } from "./db-export";
import { addTable, EMPTY_DB_MODEL } from "./db-model";
import { setLocale } from "./locale";

// S11 (FOLLOWUPS 9): the `.sql` export toast translates the validator message too (phraseIssue), not only its
// prefix. Thai output is unchanged.
function deps() {
  const log: string[] = [];
  const d: SqlExportDeps = {
    save: async () => (log.push("save"), null),
    invoke: async () => null,
    toast: { success: (m) => log.push(`ok ${m}`), error: (m) => log.push(`err ${m}`) },
  };
  return { d, log };
}

const noPk = () => {
  const m = addTable(EMPTY_DB_MODEL).model;
  return { ...m, tables: [{ ...m.tables[0]!, primaryKey: [] }] };
};
const reserved = () => {
  const m = addTable(EMPTY_DB_MODEL).model;
  return { ...m, tables: [{ ...m.tables[0]!, name: "select" }] };
};

describe("S11 .sql validator messages follow the UI language", () => {
  afterEach(() => setLocale("th"));

  test("EN: table error and table-less error are English", async () => {
    setLocale("en");
    let { d, log } = deps();
    await exportSql(noPk(), "p", false, d);
    expect(log).toEqual(["err Could not export: table_1 — A primary key is required"]);
    ({ d, log } = deps());
    await exportSql(EMPTY_DB_MODEL, "p", false, d);
    expect(log).toEqual(["err Could not export: At least one table is required"]);
  });

  test("EN: a templated message (reserved word) keeps the name", async () => {
    setLocale("en");
    const { d, log } = deps();
    await exportSql(reserved(), "p", false, d);
    expect(log).toEqual(['err Could not export: select — "select" is a reserved word']);
  });

  test("TH: byte-identical to before", async () => {
    setLocale("th");
    let { d, log } = deps();
    await exportSql(noPk(), "p", false, d);
    expect(log).toEqual(["err ส่งออกไม่ได้: table_1 — ต้องมีคีย์หลัก"]);
    ({ d, log } = deps());
    await exportSql(reserved(), "p", false, d);
    expect(log).toEqual(['err ส่งออกไม่ได้: select — "select" เป็นคำสงวน']);
  });
});
