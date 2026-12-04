import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FieldRow } from "@/components/editor/style/FieldRow";

// S12 (FOLLOWUPS 10): the unlinked spacing footer starts under the caption (no 96 px indent), so the four side
// captions ("Bottom") fit at the Style panel's 256 px minimum. Other footers keep the indent.
const html = (footerFlush?: boolean) =>
  renderToStaticMarkup(
    createElement(FieldRow, {
      id: "f",
      label: "ระยะขอบนอก",
      overridden: false,
      locked: false,
      footer: createElement("i", { id: "foot" }),
      footerFlush,
      children: "x",
    }),
  );
const footerWrap = (h: string) => /<div class="([^"]*)"><i id="foot">/.exec(h)?.[1];

describe("S12 FieldRow footer indent", () => {
  test("default footer keeps the caption indent", () => {
    expect(footerWrap(html())).toBe("pl-[96px] pr-8");
  });
  test("footerFlush drops only the left indent", () => {
    expect(footerWrap(html(true))).toBe("pl-3 pr-8"); // S18: + the caption text inset (dot + gap)
  });
});
