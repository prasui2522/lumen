// S18 (S12 Low 2c): FieldRow class contract, no browser. `stackWhenNarrow` emits the ≤ 279 px container-query
// classes (the 256 px minimum stacks; 288 px does not). Same DOM in both layouts.
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FieldRow } from "@/components/editor/style/FieldRow";

const html = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(FieldRow, {
      id: "f",
      label: "แบบอักษร",
      overridden: false,
      locked: false,
      children: "x",
      ...extra,
    }),
  );

test("S18 2c: stackWhenNarrow emits the 279 px stack classes (same DOM, classes only)", () => {
  const h = html({ stackWhenNarrow: true });
  expect(h).toContain("@max-[279px]:order-last");
  expect(h).toContain("@max-[279px]:basis-full");
  expect(h).toContain("@max-[279px]:w-auto");
  expect(h).toContain("flex-wrap");
  expect(h).not.toContain("@max-[200px]");
});

test("S18 2c: without stackWhenNarrow the narrow-pane queries are absent", () => {
  expect(html()).not.toContain("@max-[279px]");
  expect(html()).not.toContain("flex-wrap");
});

import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "..");

test("S18 2c: the Style pane is a container, and only Font and Link target opt in to stackWhenNarrow", () => {
  const pane = readFileSync(join(SRC, "components/editor/StylePanel.tsx"), "utf8");
  expect(pane).toContain("@container flex h-full w-full min-w-0 flex-col bg-sidebar");
  expect(pane).toContain('stackWhenNarrow={field.control === "font"}');
  const href = readFileSync(join(SRC, "components/editor/style/HrefField.tsx"), "utf8");
  expect(href).toMatch(/stackWhenNarrow\s*\n\s*footer=/);
});
