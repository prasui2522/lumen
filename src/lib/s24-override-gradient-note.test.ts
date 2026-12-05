// S24: the lazy Effects → ไล่สี editor shows a muted note when a background gradient exists only as a
// breakpoint or state override. The export's A13 ink / 4.5:1 text-colour check reads the base gradient only,
// so the warning stays off; the note says why. Hidden for a usable base gradient and for no gradient.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  GRADIENT_BASE_ONLY_NOTE,
  nodeHasOverrideOnlyBackgroundGradient,
  nodeGradientInkWarns,
} from "@/lib/gradient-ink";
import { phrase } from "@/lib/phrases";
import type { GradientValue, PageDocument } from "@/schema";

const grad = (...cols: string[]): GradientValue => ({
  kind: "linear",
  angle: 90,
  stops: cols.map((color, i) => ({ color, at: Math.round((i * 100) / (Math.max(cols.length - 1, 1))) })),
});
const FULL = grad("#000000", "#ffffff");
const SAFE = grad("#ffffff", "#e2e8f0");
const ONE = grad("#000000"); // one stop: not usable

function doc(opts: {
  base?: GradientValue;
  tablet?: GradientValue;
  hover?: GradientValue;
  textTablet?: GradientValue;
}): PageDocument {
  return {
    version: 4,
    meta: { title: "s24", lang: "th", defaultColors: "a13" },
    root: "r",
    nodes: {
      r: { id: "r", type: "page", props: { type: "page", children: ["box"] }, style: {} },
      box: {
        id: "box",
        type: "container",
        props: { type: "container", children: ["t"] },
        style: { padding: 16, ...(opts.base ? { backgroundGradient: opts.base } : {}) },
        ...(opts.tablet || opts.textTablet
          ? { styleBreakpoints: { tablet: { ...(opts.tablet ? { backgroundGradient: opts.tablet } : {}), ...(opts.textTablet ? { textGradient: opts.textTablet } : {}) } } }
          : {}),
        ...(opts.hover ? { states: { hover: { backgroundGradient: opts.hover } } } : {}),
      },
      t: { id: "t", type: "text", props: { type: "text", content: "x" }, style: {} },
    },
  } as unknown as PageDocument;
}

describe("S24: nodeHasOverrideOnlyBackgroundGradient (export rule)", () => {
  test("shown: a usable gradient only in a breakpoint, or only in a state", () => {
    const bp = doc({ tablet: FULL });
    const st = doc({ hover: SAFE });
    expect(nodeHasOverrideOnlyBackgroundGradient(bp, "box")).toBe(true);
    expect(nodeHasOverrideOnlyBackgroundGradient(st, "box")).toBe(true);
    // the ink warning stays off: the check does not look at the override
    expect(nodeGradientInkWarns(bp, "box")).toBe(false);
    expect(nodeGradientInkWarns(st, "box")).toBe(false);
  });
  test("hidden: a usable base gradient (even when an override is also set)", () => {
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({ base: SAFE }), "box")).toBe(false);
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({ base: FULL, tablet: FULL }), "box")).toBe(false);
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({ base: SAFE, hover: FULL }), "box")).toBe(false);
  });
  test("hidden: no gradient, a one-stop (unusable) override, or a text-gradient-only override", () => {
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({}), "box")).toBe(false);
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({ tablet: ONE }), "box")).toBe(false);
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({ textTablet: FULL }), "box")).toBe(false);
    expect(nodeHasOverrideOnlyBackgroundGradient(doc({}), "missing")).toBe(false);
  });
});

describe("S24: exact TH / EN copy", () => {
  test("Thai-first, with the English phrase from the brief", () => {
    expect(/[\u0E00-\u0E7F]/.test(GRADIENT_BASE_ONLY_NOTE)).toBe(true);
    expect(GRADIENT_BASE_ONLY_NOTE).toBe("ไล่สีนี้ตั้งเฉพาะขนาดจอหรือสถานะ จึงไม่ถูกตรวจสีอักษร");
    expect(phrase("th", GRADIENT_BASE_ONLY_NOTE)).toBe(GRADIENT_BASE_ONLY_NOTE);
    const en = phrase("en", GRADIENT_BASE_ONLY_NOTE);
    expect(en).toBe("Set only for a breakpoint or state, so text colour isn't checked.");
    expect(/[\u0E00-\u0E7F]/.test(en)).toBe(false);
  });
});

describe("S24: lazy muted note in the gradient editor", () => {
  const SRC = join(import.meta.dir, "..");
  const fx = readFileSync(join(SRC, "components/editor/effects-panels.tsx"), "utf8");
  test("the note is muted, Thai-keyed, and rendered in the ไล่สี sub-group", () => {
    expect(fx).toContain("function GradientBaseOnlyNote");
    expect(fx).toContain('<GradientBaseOnlyNote nodeId={props.nodeId} />');
    expect(fx).toContain('data-ink-note="base-only"');
    expect(fx).toContain("text-muted-foreground");
    expect(fx).toContain("text-[11px]");
    expect(fx).toContain("{tr(GRADIENT_BASE_ONLY_NOTE)}");
    // not the amber warning style
    const body = /function GradientBaseOnlyNote\([\s\S]*?\n\}/.exec(fx)?.[0];
    expect(body).toBeDefined();
    expect(body!).not.toMatch(/amber/);
    expect(body!).toContain("if (!useOverrideOnlyGradient(nodeId)) return null;");
    expect(body!).toContain("text-muted-foreground");
  });
  test("the hook uses the predicate as-is (not inverted)", () => {
    expect(fx).toContain("nodeHasOverrideOnlyBackgroundGradient(s.openDocument, nodeId)");
    expect(fx).not.toMatch(/!nodeHasOverrideOnlyBackgroundGradient/);
  });
  test("only the lazy effects-panels module imports gradient-ink (no initial-bundle bytes)", () => {
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const f = join(dir, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (/\.tsx?$/.test(n) && !/\.test\./.test(n) && /@\/lib\/gradient-ink"/.test(readFileSync(f, "utf8"))) importers.push(relative(SRC, f));
      }
    };
    walk(SRC);
    expect(importers).toEqual(["components/editor/effects-panels.tsx"]);
  });
});
