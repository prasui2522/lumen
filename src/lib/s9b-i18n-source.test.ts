/**
 * S9b guard (extends s9-i18n-source.test.ts), over every non-test .ts/.tsx under src:
 *   6. only lib/toast.ts (phrase() in the UI language) and the shadcn Toaster (ui/sonner.tsx) import "sonner";
 *      test bundle entries are allowlisted. A direct sonner toast skips phrase() (S9b item b1, FormDbActions).
 *   7. a toast call (toast.x / deps.toast.x / sonner.x) or `new Error(…)` never gets a Thai template literal (its
 *      dynamic text defeats the phrase lookup: use a `{slot}` key + replace), and a Thai string literal there has an
 *      English entry (S9b items b2 db-export, b3 export-project).
 */
import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { phrase } from "@/lib/phrases";

type Finding = { file: string; line: number; kind: string; text: string };
/** Test bundle entries (fixture copy, not app UI), as in s9-i18n-source.test.ts's ALLOWLIST. */
const ENTRY = /-entry\.tsx$/;

const SRC = join(import.meta.dir, "..");
const THAI = /[\u0E00-\u0E7F]/;
const SONNER_OK = new Set(["lib/toast.ts", "components/ui/sonner.tsx"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name) && !/\.(test|check)\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

export function scanToastsAndErrors(file: string, code: string): Finding[] {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Finding[] = [];
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && n.moduleSpecifier.text === "sonner" && !SONNER_OK.has(file)) {
      out.push({ file, line: at(n), kind: "direct sonner import", text: n.getText(sf) });
    }
    let args: readonly ts.Expression[] = [];
    let kind = "";
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /(^|\.)(toast|sonner)$/.test(n.expression.expression.getText(sf))) {
      args = n.arguments;
      kind = "toast";
    } else if (ts.isNewExpression(n) && n.expression.getText(sf) === "Error") {
      args = n.arguments ?? [];
      kind = "Error";
    }
    for (const a of args) {
      if (ts.isTemplateExpression(a) && THAI.test(a.getText(sf))) out.push({ file, line: at(a), kind: `${kind} Thai template`, text: a.getText(sf) });
      else if ((ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) && THAI.test(a.text) && phrase("en", a.text) === a.text)
        out.push({ file, line: at(a), kind: `${kind} Thai without EN`, text: a.text });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const fmt = (f: Finding) => `${f.file}:${f.line} ${f.kind}: ${f.text}`;

describe("S9b i18n source guard", () => {
  test("no direct sonner import; no Thai template / untranslated Thai in a toast or an Error", () => {
    const out: Finding[] = [];
    for (const full of walk(SRC)) {
      const rel = relative(SRC, full);
      if (ENTRY.test(rel)) continue;
      out.push(...scanToastsAndErrors(rel, readFileSync(full, "utf8")));
    }
    expect(out.map(fmt)).toEqual([]);
  });

  test("the scanner catches each form", () => {
    const code = [
      'import { toast } from "sonner";',
      "toast.message(`ข้ามหน้าที่แก้แล้ว ${n} รายการ`);",
      "deps.toast.error(`ส่งออกไม่ได้: ${m}`);",
      'throw new Error("ไม่มีคำแปลนี้แน่นอน");',
      'throw new Error(phrase(peekLocale(), "ไม่มีโปรเจกต์ที่เปิดอยู่"));',
      'toast.success("สร้างหน้าแล้ว");',
      'toast.message(p("ข้ามแล้ว {n} รายการ").replace("{n}", String(n)));',
    ].join("\n");
    expect(scanToastsAndErrors("fixture.tsx", code).map((f) => `${f.line} ${f.kind}`)).toEqual([
      "1 direct sonner import",
      "2 toast Thai template",
      "3 toast Thai template",
      "4 Error Thai without EN",
    ]);
    expect(scanToastsAndErrors("lib/toast.ts", 'import { toast as sonner } from "sonner";')).toEqual([]);
  });
});
