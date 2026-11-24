// S9b / A13 (docs/A13-DEFAULT-COLOURS.md): AA button / link defaults for NEW projects only (`meta.defaultColors`).
// A saved project has no flag, so its defaults and every stored colour stay as they were (no migration).
import { describe, expect, test } from "bun:test";
import {
  A13_BUTTON_BG,
  A13_LINK,
  DEFAULT_STYLES,
  defaultStylesFor,
  resolvedStyle,
  type Node,
  type PageDocument,
  type PageMeta,
} from "@/schema";
import { isDefaultValue, setNodeStyle } from "./document-ops";

function doc(meta: PageMeta, button: Node["style"] = {}, link: Node["style"] = {}): PageDocument {
  return {
    version: 1,
    meta,
    root: "r",
    nodes: {
      r: { id: "r", type: "page", props: { type: "page", children: ["b", "l"] }, style: {} },
      b: { id: "b", type: "button", props: { type: "button", label: "ปุ่ม" }, style: button },
      l: { id: "l", type: "link", props: { type: "link", label: "ลิงก์", href: "#" }, style: link },
    },
  } as PageDocument;
}
const OLD: PageMeta = { title: "t", lang: "th" };
const NEW: PageMeta = { title: "t", lang: "th", defaultColors: "a13" };

describe("S9b A13 default colours", () => {
  test("a new (A13) project resolves the AA defaults; only button background and link colour change", () => {
    const d = doc(NEW);
    expect(resolvedStyle(d.nodes.b, d.meta).backgroundColor).toBe(A13_BUTTON_BG);
    expect(resolvedStyle(d.nodes.b, d.meta).color).toBe("#ffffff");
    expect(resolvedStyle(d.nodes.l, d.meta).color).toBe(A13_LINK);
    expect(A13_BUTTON_BG).toBe("#0369a1");
    const { backgroundColor: _b, ...restB } = defaultStylesFor("button", NEW);
    const { backgroundColor: _b0, ...restB0 } = DEFAULT_STYLES.button;
    expect(restB).toEqual(restB0);
    expect(defaultStylesFor("heading", NEW)).toEqual(DEFAULT_STYLES.heading);
  });

  test("a saved project (no flag) keeps the original defaults", () => {
    const d = doc(OLD);
    expect(resolvedStyle(d.nodes.b, d.meta).backgroundColor).toBe("#0ea5e9");
    expect(resolvedStyle(d.nodes.l, d.meta).color).toBe("#0284c7");
    expect(resolvedStyle(d.nodes.b).backgroundColor).toBe("#0ea5e9");
    expect(DEFAULT_STYLES.button.backgroundColor).toBe("#0ea5e9");
  });

  test("stored colours win and are never rewritten", () => {
    for (const meta of [OLD, NEW]) {
      const d = doc(meta, { backgroundColor: "#dc2626" }, { color: "#0284c7" });
      expect(resolvedStyle(d.nodes.b, d.meta).backgroundColor).toBe("#dc2626");
      expect(resolvedStyle(d.nodes.l, d.meta).color).toBe("#0284c7");
      expect(d.nodes.b.style).toEqual({ backgroundColor: "#dc2626" });
    }
  });

  test("picking the old default in an A13 project stores it (it is no longer the default), and vice versa", () => {
    const a = setNodeStyle(doc(NEW), "b", "backgroundColor", "#0ea5e9");
    expect(a?.nodes.b.style).toEqual({ backgroundColor: "#0ea5e9" });
    expect(setNodeStyle(doc(NEW), "b", "backgroundColor", A13_BUTTON_BG)).toBeNull();
    expect(setNodeStyle(doc(OLD), "b", "backgroundColor", "#0ea5e9")).toBeNull();
    const o = setNodeStyle(doc(OLD), "b", "backgroundColor", A13_BUTTON_BG);
    expect(o?.nodes.b.style).toEqual({ backgroundColor: A13_BUTTON_BG });
    expect(isDefaultValue(doc(NEW).nodes.l, "color", A13_LINK, NEW)).toBe(true);
    expect(isDefaultValue(doc(OLD).nodes.l, "color", A13_LINK, OLD)).toBe(false);
  });

  test("editing a saved project never adds the flag", () => {
    const d = setNodeStyle(doc(OLD), "b", "fontSize", 20);
    expect(d?.meta).toEqual(OLD);
    expect("defaultColors" in (d?.meta ?? {})).toBe(false);
  });
});
