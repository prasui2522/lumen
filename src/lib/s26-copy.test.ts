// S26 (FOLLOWUPS 98.3 slices B + C): (B) English rows for the Thai strings that used to stay Thai in English
// (image-type reject, generated-file line, Windows node_modules link tails); (C) library.rs returns Thai, the English
// map keeps what library.rs used to return. Thai is the Rust source text, so TH output is the Rust string itself.
// Every regex is anchored ^...$ and has near-miss strings that must NOT be rewritten. Slots travel through untouched.
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phraseIpcError, toastIpcError } from "./ipc-error-i18n";
import { setLocale } from "./locale";

const ROOT = join(import.meta.dir, "..", "..");
const rust = (f: string) => readFileSync(join(ROOT, "src-tauri", "src", f), "utf8");
const en = (s: string) => phraseIpcError("en", s);
const th = (s: string) => phraseIpcError("th", s);

describe("S26-B: strings that used to stay Thai in English", () => {
  afterEach(() => setLocale("th"));

  test("image-type reject (assets.rs) and generated-file line (commands.rs)", () => {
    const IMG = "รองรับเฉพาะ jpeg, png, gif และ webp";
    const GEN = "ไฟล์นี้สร้างจากข้อมูลหน้า — แก้ที่ผืนผ้าหรือ site.json";
    expect(rust("assets.rs")).toContain(IMG);
    expect(rust("commands.rs")).toContain(GEN);
    expect(th(IMG)).toBe(IMG);
    expect(th(GEN)).toBe(GEN);
    expect(en(IMG)).toBe("Only JPEG, PNG, GIF and WebP images are supported");
    expect(en(GEN)).toBe("This file is generated from page data — edit it on the canvas or in site.json");
    setLocale("en");
    expect(toastIpcError(IMG)).toBe("Only JPEG, PNG, GIF and WebP images are supported");
  });

  // The strings link_first_ok builds (sidecar.rs), with the two OS errors its Rust test uses.
  const SYM_OS = "A required privilege is not held by the client. (os error 1314)";
  const JUN_OS = "Local NTFS volumes are required to complete the operation: x";
  const ADVICE = "เปิด Developer Mode ของ Windows หรือย้ายโปรเจกต์ไปไว้บนไดรฟ์ NTFS แล้วลองใหม่";
  const detail = (what: string, os: string) => `${what} (${os.trim().replace(": ", " - ")})`;
  const link = (errs: string[]) => `ลิงก์ node_modules ไม่สำเร็จ: ${errs.join(" และ ")} — ${ADVICE}`;
  const SYM = detail("สร้าง symlink ไม่ได้", SYM_OS);
  const JUN = detail("สร้าง junction ไม่ได้", JUN_OS);
  const ADVICE_EN = "turn on Windows Developer Mode, or move the project to an NTFS drive, then try again";

  test("the Rust source still builds these exact fragments", () => {
    const sc = rust("sidecar.rs");
    for (const frag of [
      "สร้าง symlink ไม่ได้",
      "สร้าง junction ไม่ได้",
      '{what} ({})", e.trim().replace(": ", " - ")',
      'errs.join(" และ ")',
      ADVICE,
      "ใช้ตำแหน่งนี้ทำ junction ไม่ได้ ({p})",
      "ชื่อโฟลเดอร์มีอักขระที่ใช้ทำ junction ไม่ได้ ({p})",
      "mklink /J จบด้วยรหัส {:?}",
      "mklink /J บอกว่าสำเร็จ แต่ไม่พบโฟลเดอร์ลิงก์",
    ]) {
      expect(sc).toContain(frag);
    }
    // and the Rust test that builds the two-failure message uses the same two OS errors
    const t = rust("sidecar_tests.rs");
    expect(t).toContain(SYM_OS);
    expect(t).toContain("Local NTFS volumes are required to complete the operation: x");
  });

  test("both attempts failed: the full message reads as one English sentence, OS text untouched", () => {
    const msg = link([SYM, JUN]);
    expect(th(msg)).toBe(msg);
    expect(en(msg)).toBe(
      `Could not link node_modules: Could not create a symlink (${SYM_OS}) and Could not create a junction (Local NTFS volumes are required to complete the operation - x) — ${ADVICE_EN}`,
    );
  });

  test("one attempt failed (the only one tried): the same rows apply", () => {
    expect(en(link([JUN]))).toBe(
      `Could not link node_modules: Could not create a junction (Local NTFS volumes are required to complete the operation - x) — ${ADVICE_EN}`,
    );
    expect(en(SYM)).toBe(`Could not create a symlink (${SYM_OS})`);
    expect(en(JUN)).toBe("Could not create a junction (Local NTFS volumes are required to complete the operation - x)");
  });

  test("junction refusals and mklink results, alone and inside a link failure", () => {
    const unc = "ใช้ตำแหน่งนี้ทำ junction ไม่ได้ (\\\\srv\\share\\nm)";
    const chars = "ชื่อโฟลเดอร์มีอักขระที่ใช้ทำ junction ไม่ได้ (C:\\a%b\\nm)";
    const code = "mklink /J จบด้วยรหัส Some(1)";
    const ok = "mklink /J บอกว่าสำเร็จ แต่ไม่พบโฟลเดอร์ลิงก์";
    expect(en(unc)).toBe("This location cannot be used for a junction (\\\\srv\\share\\nm)");
    expect(en(chars)).toBe("The folder name contains characters that cannot be used for a junction (C:\\a%b\\nm)");
    expect(en(code)).toBe("mklink /J exited with code Some(1)");
    expect(en(ok)).toBe("mklink /J reported success, but the link folder was not found");
    for (const s of [unc, chars, code, ok]) expect(th(s)).toBe(s);
    // inside the real wrapper (the junction detail is the slot of row 3)
    expect(en(link([SYM, detail("สร้าง junction ไม่ได้", unc)]))).toBe(
      `Could not link node_modules: Could not create a symlink (${SYM_OS}) and Could not create a junction (This location cannot be used for a junction (\\\\srv\\share\\nm)) — ${ADVICE_EN}`,
    );
    expect(en(link([detail("สร้าง junction ไม่ได้", ok)]))).toContain(
      "Could not create a junction (mklink /J reported success, but the link folder was not found)",
    );
  });

  // Near misses: each anchored regex must leave these exactly as they are.
  const NEAR: [string, string[]][] = [
    ["advice tail", [`— ${ADVICE}`, `${SYM} — ${ADVICE} x`, `${SYM} — ${ADVICE.replace("NTFS", "FAT")}`]],
    ["both failures", [`x ${SYM} และ ${JUN}`, `${SYM} และ ${JUN} x`]],
    ["symlink/junction", ["x สร้าง symlink ไม่ได้ (a)", "สร้าง symlink ไม่ได้ (a) x", "สร้าง hardlink ไม่ได้ (a)", "สร้าง symlink ไม่ได้ ()"]],
    ["folder-name junction", ["x ชื่อโฟลเดอร์มีอักขระที่ใช้ทำ junction ไม่ได้ (a)", "ชื่อโฟลเดอร์มีอักขระที่ใช้ทำ junction ไม่ได้ (a) x"]],
    ["location junction", ["x ใช้ตำแหน่งนี้ทำ junction ไม่ได้ (a)", "ใช้ตำแหน่งนี้ทำ junction ไม่ได้ (a) x", "ใช้ตำแหน่งนี้ทำ junction ไม่ได้"]],
    ["mklink code", ["x mklink /J จบด้วยรหัส 1", "mklink /J จบด้วยรหัส", "mklink /K จบด้วยรหัส 1"]],
  ];
  for (const [name, list] of NEAR) {
    test(`near-miss, ${name}: not rewritten`, () => {
      for (const s of list) expect(en(s)).toBe(s);
    });
  }
});

/** The 18 library.rs messages: [Rust template as written in library.rs, real example, English library.rs used to return]. */
const LIB: [string, string, string][] = [
  ["สถานะของพรีเซ็ต (states) ต้องเป็นอ็อบเจกต์", "สถานะของพรีเซ็ต (states) ต้องเป็นอ็อบเจกต์", "preset.states must be an object"],
  ["พรีเซ็ตมีสถานะที่ไม่รู้จัก: {name}", "พรีเซ็ตมีสถานะที่ไม่รู้จัก: wiggle", "preset.states.wiggle: unknown state"],
  ["สถานะ {name} ของพรีเซ็ตต้องเป็นอ็อบเจกต์", "สถานะ hover ของพรีเซ็ตต้องเป็นอ็อบเจกต์", "preset.states.hover must be an object"],
  [
    "สถานะ {name} ใช้คีย์ {key} ไม่ได้ (คีย์เลย์เอาต์หรือคีย์ที่ไม่อนุญาต)",
    "สถานะ active ใช้คีย์ width ไม่ได้ (คีย์เลย์เอาต์หรือคีย์ที่ไม่อนุญาต)",
    "preset.states.active.width: layout/disallowed key in states (width)",
  ],
  ["ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน {LIBRARY_JSON_MAX_BYTES} ไบต์", "ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน 16384 ไบต์", "preset json exceeds 16384 bytes"],
  ["อ่าน JSON ของพรีเซ็ตไม่ได้: {e}", "อ่าน JSON ของพรีเซ็ตไม่ได้: EOF while parsing an object at line 1 column 1", "preset json: EOF while parsing an object at line 1 column 1"],
  ["รูปแบบพรีเซ็ตไม่ถูกต้อง: {e}", "รูปแบบพรีเซ็ตไม่ถูกต้อง: unknown variant `wizard`", "preset shape: unknown variant `wizard`"],
  ["เวอร์ชันรูปแบบพรีเซ็ต (formatVersion) ต้องเป็น 1", "เวอร์ชันรูปแบบพรีเซ็ต (formatVersion) ต้องเป็น 1", "preset.formatVersion must be 1"],
  ["รหัสพรีเซ็ต (id) ไม่ถูกต้อง", "รหัสพรีเซ็ต (id) ไม่ถูกต้อง", "preset.id invalid"],
  ["ชื่อพรีเซ็ต (name) ไม่ถูกต้อง", "ชื่อพรีเซ็ต (name) ไม่ถูกต้อง", "preset.name invalid"],
  ["หมวดของพรีเซ็ต (category) ไม่ถูกต้อง", "หมวดของพรีเซ็ต (category) ไม่ถูกต้อง", "preset.category invalid"],
  ["ยังไม่ได้ระบุชนิดองค์ประกอบที่พรีเซ็ตใช้ได้ (appliesTo)", "ยังไม่ได้ระบุชนิดองค์ประกอบที่พรีเซ็ตใช้ได้ (appliesTo)", "preset.appliesTo empty"],
  ["ที่มาของพรีเซ็ต (source.kind) ไม่ถูกต้อง", "ที่มาของพรีเซ็ต (source.kind) ไม่ถูกต้อง", "preset.source.kind invalid"],
  ["ไม่รองรับคลังประเภท {kind}", "ไม่รองรับคลังประเภท wallpaper", "unsupported library kind: wallpaper"],
  ["รหัสไม่ถูกต้อง", "รหัสไม่ถูกต้อง", "id invalid"],
  ["ชื่อไม่ถูกต้อง", "ชื่อไม่ถูกต้อง", "name invalid"],
  ["รหัสต้องตรงกับรหัสในพรีเซ็ต", "รหัสต้องตรงกับรหัสในพรีเซ็ต", "id must match preset.id"],
  [
    "คลังเต็ม (สูงสุด {LIBRARY_MAX_ROWS} รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่",
    "คลังเต็ม (สูงสุด 200 รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่",
    "library full (max 200 rows), remove unused items and try again",
  ],
];

/** S27: these messages are toasted on their own, so the English map starts with a capital. */
const up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

describe("S26-C: TH-first library.rs messages", () => {
  test("18 rows; each Thai template is in library.rs and the old English is gone from it", () => {
    expect(LIB.length).toBe(18);
    const src = rust("library.rs");
    for (const [tpl, , old] of LIB) {
      expect(src).toContain(tpl);
      const oldTpl = old.replace(/wiggle|hover|active|width|wallpaper|16384|200/g, (m) => ({ wiggle: "{name}", hover: "{name}", active: "{name}", width: "{key}", wallpaper: "{kind}", 16384: "{LIBRARY_JSON_MAX_BYTES}", 200: "{LIBRARY_MAX_ROWS}" })[m]!);
      if (!/[{]/.test(oldTpl) && !oldTpl.includes("unknown variant") && !oldTpl.includes("EOF")) expect(src).not.toContain(`"${old}"`);
    }
    for (const gone of ["preset.id invalid", "preset.name invalid", "id invalid", "name invalid", "library full", "id must match preset.id", "preset.states must be an object", "preset.formatVersion must be 1"]) {
      expect(src).not.toContain(`"${gone}`);
    }
  });

  for (const [tpl, thText, enText] of LIB) {
    test(`${tpl}: TH byte-identical, EN is what library.rs used to return`, () => {
      expect(th(thText)).toBe(thText);
      expect(en(thText)).toBe(up(enText));
    });
  }

  test("slot values are carried through untouched in TH and in EN", () => {
    const slots: [(v: string) => string, (v: string) => string, string[]][] = [
      [(v) => `พรีเซ็ตมีสถานะที่ไม่รู้จัก: ${v}`, (v) => `preset.states.${v}: unknown state`, ["wiggle", "a: b", "สถานะ x", "x (y)"]],
      [(v) => `สถานะ ${v} ของพรีเซ็ตต้องเป็นอ็อบเจกต์`, (v) => `preset.states.${v} must be an object`, ["hover", "a: b", "x (y)"]],
      [(v) => `ไม่รองรับคลังประเภท ${v}`, (v) => `unsupported library kind: ${v}`, ["wallpaper", "a: b", "สี"]],
      [(v) => `ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน ${v} ไบต์`, (v) => `preset json exceeds ${v} bytes`, ["16384", "1", "99999"]],
      [(v) => `คลังเต็ม (สูงสุด ${v} รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่`, (v) => `library full (max ${v} rows), remove unused items and try again`, ["200", "7"]],
      [(v) => `อ่าน JSON ของพรีเซ็ตไม่ได้: ${v}`, (v) => `preset json: ${v}`, ['invalid type: string "x", expected u32 at line 1 column 5', "a: b: c"]],
      [(v) => `รูปแบบพรีเซ็ตไม่ถูกต้อง: ${v}`, (v) => `preset shape: ${v}`, ["unknown variant `wizard`, expected one of `a`, `b`", "missing field `id`"]],
    ];
    for (const [mk, mkEn, values] of slots) {
      for (const v of values) {
        expect(th(mk(v))).toBe(mk(v));
        expect(en(mk(v))).toBe(up(mkEn(v)));
      }
    }
    // the state name and the key travel together in row 4
    const row4 = (name: string, key: string) => `สถานะ ${name} ใช้คีย์ ${key} ไม่ได้ (คีย์เลย์เอาต์หรือคีย์ที่ไม่อนุญาต)`;
    expect(en(row4("focusVisible", "padding"))).toBe("Preset.states.focusVisible.padding: layout/disallowed key in states (padding)");
    expect(th(row4("focusVisible", "padding"))).toBe(row4("focusVisible", "padding"));
  });

  // Near misses for every anchored regex of this slice: leave the string exactly as it is.
  test("near-miss strings are not rewritten (anchors hold)", () => {
    const near = [
      "x พรีเซ็ตมีสถานะที่ไม่รู้จัก: wiggle",
      "พรีเซ็ตมีสถานะที่ไม่รู้จัก:",
      "สถานะ hover ของพรีเซ็ตต้องเป็นอ็อบเจกต์ x",
      "x สถานะ hover ของพรีเซ็ตต้องเป็นอ็อบเจกต์",
      "สถานะ  ของพรีเซ็ตต้องเป็นอ็อบเจกต์ x",
      "สถานะ active ใช้คีย์ width ไม่ได้",
      "สถานะ active ใช้คีย์ width ไม่ได้ (คีย์เลย์เอาต์หรือคีย์ที่ไม่อนุญาต) x",
      "ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน abc ไบต์",
      "ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน 16384 ไบต์ x",
      "x ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน 16384 ไบต์",
      "x อ่าน JSON ของพรีเซ็ตไม่ได้: EOF",
      "อ่าน JSON ของพรีเซ็ตไม่ได้",
      "x รูปแบบพรีเซ็ตไม่ถูกต้อง: missing field `id`",
      "รูปแบบพรีเซ็ตไม่ถูกต้อง",
      "x ไม่รองรับคลังประเภท wallpaper",
      "ไม่รองรับคลังประเภท",
      "คลังเต็ม (สูงสุด abc รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่",
      "คลังเต็ม (สูงสุด 200 รายการ)",
      "คลังเต็ม (สูงสุด 200 รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่ x",
      "x คลังเต็ม (สูงสุด 200 รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่",
    ];
    for (const s of near) expect(en(s)).toBe(s);
  });

  test("exact rows are exact: padded or extended strings stay as they are", () => {
    for (const [, thText] of LIB.filter(([t]) => !/[{]/.test(t))) {
      expect(en(`x ${thText}`)).toBe(`x ${thText}`);
      expect(en(`${thText} x`)).toBe(`${thText} x`);
    }
  });
});

describe("S26 copy style", () => {
  test("new English follows the UI: 'Could not' / 'cannot', no contractions", () => {
    const samples = [
      en("สร้าง symlink ไม่ได้ (a)"),
      en("ชื่อโฟลเดอร์มีอักขระที่ใช้ทำ junction ไม่ได้ (p)"),
      en("ใช้ตำแหน่งนี้ทำ junction ไม่ได้ (p)"),
      en("รองรับเฉพาะ jpeg, png, gif และ webp"),
    ];
    for (const s of samples) expect(s).not.toMatch(/n't|n’t/);
    expect(samples[0]).toStartWith("Could not");
    expect(samples[1]).toContain("cannot");
    expect(samples[2]).toContain("cannot");
  });
});
