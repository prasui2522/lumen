import { describe, expect, test } from "bun:test";
import { phraseIssue, phraseProblemLine } from "./db-issue-i18n";

describe("phraseIssue", () => {
  test("keeps Thai", () => {
    expect(phraseIssue("th", "ต้องมีคีย์หลัก")).toBe("ต้องมีคีย์หลัก");
  });
  test("translates static and patterned messages", () => {
    expect(phraseIssue("en", "ต้องมีคีย์หลัก")).toBe("A primary key is required");
    expect(phraseIssue("en", "users เป็นคำสงวน")).toBe('"users" is a reserved word');
    expect(phraseIssue("en", "ชื่อคอลัมน์ซ้ำ: email")).toBe("Duplicate column name: email");
    expect(phraseIssue("en", "ตารางได้ไม่เกิน 50 ตาราง")).toBe("At most 50 tables");
    expect(phraseIssue("en", "คอลัมน์ได้ไม่เกิน 100 คอลัมน์")).toBe("At most 100 columns");
  });
});

describe("S11.1 reserved word quoted (EN + the one Thai string)", () => {
  test("phraseIssue quotes the identifier; other Thai messages stay byte-identical", () => {
    expect(phraseIssue("th", "users เป็นคำสงวน")).toBe('"users" เป็นคำสงวน');
    expect(phraseIssue("th", "pg_x เป็นชื่อของระบบ")).toBe("pg_x เป็นชื่อของระบบ");
    expect(phraseIssue("th", "ห้ามขึ้นต้นด้วย pg_ หรือ sqlite_")).toBe("ห้ามขึ้นต้นด้วย pg_ หรือ sqlite_");
  });
  test("phraseProblemLine quotes it inside composed lines too", () => {
    expect(phraseProblemLine("th", "คอลัมน์ select: select เป็นคำสงวน")).toBe('คอลัมน์ select: "select" เป็นคำสงวน');
    expect(phraseProblemLine("th", "ชื่อตาราง: order เป็นคำสงวน")).toBe('ชื่อตาราง: "order" เป็นคำสงวน');
    expect(phraseProblemLine("en", "คอลัมน์ select: select เป็นคำสงวน")).toBe('Column select: "select" is a reserved word');
    expect(phraseProblemLine("th", "คอลัมน์ price: ค่าเริ่มต้นไม่ตรงกับชนิด")).toBe("คอลัมน์ price: ค่าเริ่มต้นไม่ตรงกับชนิด");
  });
});

describe("phraseProblemLine", () => {
  test("translates composed column lines", () => {
    expect(phraseProblemLine("en", "คอลัมน์ price: ค่าเริ่มต้นไม่ตรงกับชนิด")).toBe(
      "Column price: Default does not match the type",
    );
    expect(phraseProblemLine("en", "ชื่อตาราง: ต้องมีชื่อ")).toBe("Table name: A name is required");
  });
});
