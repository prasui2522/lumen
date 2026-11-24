/**
 * S9 guard: no new literal Thai chrome in app .tsx.
 *
 * Thai-first copy stays the source of truth, but it must reach the screen through phrase()/usePhrase() (or the keyed
 * messages in messages.ts), so the English UI is English. This scans every non-test .tsx under src with the
 * TypeScript AST (multi-line JSX text included) and fails on:
 *   1. JSX text that contains Thai;
 *   2. a Thai string/template literal as a JSX child expression ({"…"});
 *   3. a Thai string/template literal in an accessible-name or hint attribute (aria-label, title, placeholder, …),
 *      or in an object property named like one (`closeButtonAriaLabel: "…"`);
 * and checks that every Thai literal handed to tr()/p()/phrase(), or to a prop that translates it (label, text),
 * has an English entry.
 * S9 PM rulings: also over every non-test .ts/.tsx,
 *   4. no tr()/p()/phrase() of "ปิด": the phrase table gives it the switch-state English "Off", so a Close control
 *      must use the keyed message (useT("close") / text(locale, "close")); an Off state should use its own wording;
 *   5. a native save-dialog `title` (save({ title })) goes through phrase() with a key that has an English entry.
 */
import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { phrase } from "@/lib/phrases";

const SRC = join(import.meta.dir, "..");
const THAI = /[\u0E00-\u0E7F]/;

/** Files skipped entirely, each with its reason. Keep this short. */
export const ALLOWLIST: Record<string, string> = {
  "components/editor/s6-vite-browser-entry.tsx": "test bundle entry for s6 browser tests (fixture copy, not app UI)",
  "components/editor/s8-focus-browser-entry.tsx": "test bundle entry for s8 browser tests (fixture copy, not app UI)",
  "components/editor/a25-error-entry.tsx": "test bundle entry for a25 error-page tests (fixture copy, not app UI)",
  "components/editor/s9b-lows-browser-entry.tsx": "test bundle entry for s9b browser tests (fixture copy, not app UI)",
};

/** Attributes whose value is read out or shown as chrome: a literal here must go through tr(). */
const NAME_ATTRS = new Set([
  "aria-label",
  "aria-description",
  "aria-roledescription",
  "aria-valuetext",
  "ariaLabel",
  "title",
  "placeholder",
  "alt",
  "closeLabel",
  "containerAriaLabel",
]);
/** Props whose component translates the value itself (FieldRow, PropNote, …): a literal is fine, but needs EN. */
const TRANSLATED_PROPS = new Set(["label", "text"]);
const TR_CALLS = new Set(["tr", "p", "phrase"]);
/** Object properties that end up as an accessible name (e.g. sonner's `toastOptions.closeButtonAriaLabel`). */
const NAME_PROP = /aria-?label$/i;

export type Finding = { file: string; line: number; kind: string; text: string };

function walk(dir: string, out: string[] = [], ext = /\.tsx$/): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out, ext);
    else if (ext.test(name) && !/\.(test|check)\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

/** Rules 4 and 5 (any .ts/.tsx): an ambiguous "ปิด" translation, and a save-dialog title that skips phrase(). */
export function scanCloseAndDialogs(file: string, code: string): Finding[] {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Finding[] = [];
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && TR_CALLS.has(n.expression.text)) {
      for (const a of n.arguments) if (keyLiterals(a).includes("ปิด")) out.push({ file, line: at(n), kind: "ambiguous ปิด (Off vs Close)", text: n.getText(sf) });
    }
    if (ts.isCallExpression(n) && n.expression.getText(sf).match(/(^|\.)save$/) && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
      for (const prop of n.arguments[0].properties) {
        if (!ts.isPropertyAssignment(prop) || prop.name.getText(sf) !== "title") continue;
        const init = prop.initializer;
        const ok =
          ts.isCallExpression(init) &&
          ts.isIdentifier(init.expression) &&
          init.expression.text === "phrase" &&
          init.arguments.length === 2 &&
          keyLiterals(init.arguments[1]).every((k) => phrase("en", k) !== k) &&
          keyLiterals(init.arguments[1]).length > 0;
        if (!ok) out.push({ file, line: at(prop), kind: "save-dialog title without phrase()", text: prop.getText(sf) });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Literal strings an expression can evaluate to (string/template literal parts, both arms of ?: and ||/??). */
function literalParts(n: ts.Node): string[] {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
  if (ts.isTemplateExpression(n)) return [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
  if (ts.isParenthesizedExpression(n) || ts.isJsxExpression(n)) return n.expression ? literalParts(n.expression) : [];
  if (ts.isConditionalExpression(n)) return [...literalParts(n.whenTrue), ...literalParts(n.whenFalse)];
  if (ts.isBinaryExpression(n) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken].includes(n.operatorToken.kind))
    return [...literalParts(n.left), ...literalParts(n.right)];
  return [];
}
/** Whole-string literals only (what a translate call or translated prop receives as its key). */
function keyLiterals(n: ts.Node): string[] {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
  if (ts.isParenthesizedExpression(n) || ts.isJsxExpression(n)) return n.expression ? keyLiterals(n.expression) : [];
  if (ts.isConditionalExpression(n)) return [...keyLiterals(n.whenTrue), ...keyLiterals(n.whenFalse)];
  return [];
}

export function scanSource(file: string, code: string): { literal: Finding[]; missingEn: Finding[] } {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const literal: Finding[] = [];
  const missingEn: Finding[] = [];
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const needEn = (n: ts.Node, kind: string, s: string) => {
    if (THAI.test(s) && phrase("en", s) === s) missingEn.push({ file, line: at(n), kind, text: s });
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n) && THAI.test(n.text)) {
      literal.push({ file, line: at(n), kind: "jsx-text", text: n.text.replace(/\s+/g, " ").trim() });
    } else if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      for (const s of literalParts(n.expression)) if (THAI.test(s)) literal.push({ file, line: at(n), kind: "jsx-child-literal", text: s });
    } else if (ts.isJsxAttribute(n) && n.initializer) {
      const name = n.name.getText(sf);
      if (NAME_ATTRS.has(name)) {
        for (const s of literalParts(n.initializer)) if (THAI.test(s)) literal.push({ file, line: at(n), kind: `attr ${name}`, text: s });
      } else if (TRANSLATED_PROPS.has(name)) {
        for (const s of keyLiterals(n.initializer)) needEn(n, `prop ${name}`, s);
      }
    } else if (ts.isPropertyAssignment(n) && NAME_PROP.test(n.name.getText(sf).replace(/["']/g, ""))) {
      for (const s of literalParts(n.initializer)) if (THAI.test(s)) literal.push({ file, line: at(n), kind: `prop ${n.name.getText(sf)}`, text: s });
    } else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && TR_CALLS.has(n.expression.text)) {
      for (const a of n.arguments) for (const s of keyLiterals(a)) needEn(n, `${n.expression.text}()`, s);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { literal, missingEn };
}

function scanAll() {
  const literal: Finding[] = [];
  const missingEn: Finding[] = [];
  for (const full of walk(SRC)) {
    const rel = relative(SRC, full);
    if (rel in ALLOWLIST) continue;
    const r = scanSource(rel, readFileSync(full, "utf8"));
    literal.push(...r.literal);
    missingEn.push(...r.missingEn);
  }
  return { literal, missingEn };
}

const fmt = (f: Finding) => `${f.file}:${f.line} ${f.kind}: ${f.text}`;

function scanAllTs(): Finding[] {
  const out: Finding[] = [];
  for (const full of walk(SRC, [], /\.tsx?$/)) {
    const rel = relative(SRC, full);
    if (rel in ALLOWLIST) continue;
    out.push(...scanCloseAndDialogs(rel, readFileSync(full, "utf8")));
  }
  return out;
}

describe("S9 i18n source guard", () => {
  const { literal, missingEn } = scanAll();

  test("no literal Thai JSX text, JSX child literal or name attribute in app .tsx", () => {
    expect(literal.map(fmt)).toEqual([]);
  });

  test("every Thai key passed to tr()/p()/phrase() or a translating prop has an English entry", () => {
    expect(missingEn.map(fmt)).toEqual([]);
  });

  test('no tr()/p()/phrase() of "ปิด" (Close controls use useT("close")); save-dialog titles go through phrase()', () => {
    expect(scanAllTs().map(fmt)).toEqual([]);
  });

  test("the close/dialog scanner catches both forms", () => {
    const code = [
      'btn(phrase(locale, "ปิด"), close);',
      'const a = <b aria-label={`${p("ปิด")} x`}>{tr("ปิด")}</b>;',
      'save({ title: "ส่งออกเว็บไซต์", defaultPath: "x" });',
      'deps.save({ title: phrase(peekLocale(), "ไม่มีคำแปลนี้แน่นอน") });',
      'save({ title: phrase(peekLocale(), "ส่งออกเว็บไซต์") });',
      'const ok = tMsg("close");',
    ].join("\n");
    const r = scanCloseAndDialogs("fixture.tsx", code);
    expect(r.map((f) => `${f.line} ${f.kind}`)).toEqual([
      "1 ambiguous ปิด (Off vs Close)",
      "2 ambiguous ปิด (Off vs Close)",
      "2 ambiguous ปิด (Off vs Close)",
      "3 save-dialog title without phrase()",
      "4 save-dialog title without phrase()",
    ]);
  });

  test("allowlist entries exist and each has a reason", () => {
    for (const [rel, why] of Object.entries(ALLOWLIST)) {
      expect(statSync(join(SRC, rel)).isFile()).toBe(true);
      expect(why.length).toBeGreaterThan(10);
    }
  });

  test("the scanner catches each form (multi-line text, template aria-label, title, child literal, missing EN)", () => {
    const code = [
      "export const A = ({ label }: { label: string }) => (",
      "  <div aria-label={`${label}: โปร่งใส`} title=\"ปิด\">",
      "    ข้อความ",
      "    หลายบรรทัด {label}",
      "    {\"วางที่นี่\"}",
      "    <input placeholder={label ? \"ค้นหา\" : \"x\"} />",
      "    <F label=\"ไม่มีคำแปลนี้แน่นอน\" />",
      "    {tr(\"ไม่มีคำแปลนี้เช่นกัน\")}",
      "    {tr(\"บันทึก\")}",
      "    <T opts={{ closeButtonAriaLabel: \"ปิดการแจ้งเตือน\" }} />",
      "  </div>",
      ");",
    ].join("\n");
    const r = scanSource("fixture.tsx", code);
    expect(r.literal.map((f) => f.kind).sort()).toEqual(
      ["attr aria-label", "attr placeholder", "attr title", "jsx-child-literal", "jsx-text", "prop closeButtonAriaLabel"].sort(),
    );
    expect(r.literal.find((f) => f.kind === "jsx-text")?.text).toBe("ข้อความ หลายบรรทัด");
    expect(r.missingEn.map((f) => f.text)).toEqual(["ไม่มีคำแปลนี้แน่นอน", "ไม่มีคำแปลนี้เช่นกัน"]);
  });
});
