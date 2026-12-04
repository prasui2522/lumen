// S18.1 (Designer Low): the Link-target missing-page (and blocked-scheme) messages are Thai literals
// in `link-target.ts` and must go through `phrase()` so the Style panel shows English in EN.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HREF_MISSING_PAGE, HREF_SCHEME_ERROR } from "@/lib/link-target";
import { phrase } from "@/lib/phrases";

test("S18.1: missing-page and blocked-scheme href messages have English entries, and Thai stays the literal", () => {
  expect(HREF_MISSING_PAGE).toBe("ไม่มีหน้านี้ในโปรเจกต์");
  expect(phrase("th", HREF_MISSING_PAGE)).toBe("ไม่มีหน้านี้ในโปรเจกต์");
  expect(phrase("en", HREF_MISSING_PAGE)).toBe("This page is not in the project");
  expect(phrase("en", HREF_SCHEME_ERROR)).toBe("Only http, https, mailto, tel, or a page path is allowed");
  expect(phrase("th", HREF_SCHEME_ERROR)).toBe(HREF_SCHEME_ERROR);
});

test("S18.1: HrefField renders those messages through usePhrase (tr(message)), not the raw Thai literal", () => {
  const src = readFileSync(join(import.meta.dir, "..", "components/editor/style/HrefField.tsx"), "utf8");
  expect(src).toContain("{tr(message)}");
  expect(src).not.toMatch(/<p[^>]*>\s*\{message\}\s*<\/p>/);
});
