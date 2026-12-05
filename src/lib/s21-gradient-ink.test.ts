// S21 #3 (S9d leftover (c)): the editor warning's predicate (src/lib/gradient-ink.ts) against the SAME fixture the Rust
// side runs (src-tauri/src/fixtures/s21/gradient-ink.json via compiler_s21_tests.rs `a13_ink_fails`), the document walk
// (surfaces only, a13 only, the colour behind composited like a13_tones), and the copy in both languages.
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { GradientValue, PageDocument } from "@/schema";
import {
  GRADIENT_INK_WARNING,
  a13Mark,
  contrast,
  gradientInkFails,
  inkFails,
  nodeGradientInkWarns,
  rgbaOf,
  type Rgb,
} from "@/lib/gradient-ink";
import { phrase } from "@/lib/phrases";

type Case = { name: string; bg?: string; stops: string[]; under: "white" | "unknown"; warn: boolean };
type DocCase = { name: string; doc: PageDocument; warn: string[] };
const FX = JSON.parse(
  readFileSync(join(import.meta.dir, "..", "..", "src-tauri", "src", "fixtures", "s21", "gradient-ink.json"), "utf8"),
) as { cases: Case[]; docs: DocCase[] };

const gradient = (stops: string[]): GradientValue => ({
  kind: "linear",
  stops: stops.map((color, i) => ({ color, at: i * 10 })),
});

describe("S21 #3: the predicate (same fixture as Rust)", () => {
  test("every fixture case gives the documented verdict", () => {
    expect(FX.cases.length).toBeGreaterThanOrEqual(12);
    for (const c of FX.cases) {
      const under: Rgb | null = c.under === "unknown" ? null : [255, 255, 255];
      expect(`${c.name}: ${gradientInkFails(c.bg, gradient(c.stops), under)}`).toBe(`${c.name}: ${c.warn}`);
    }
    expect(FX.cases.some((c) => c.warn)).toBe(true);
    expect(FX.cases.some((c) => !c.warn)).toBe(true);
  });

  test("a safe gradient gives no warning; a full-range one does; a solid colour is never a 'gradient' warning", () => {
    expect(gradientInkFails(undefined, gradient(["#ffffff", "#e2e8f0"]))).toBe(false);
    expect(gradientInkFails(undefined, gradient(["#000000", "#ffffff"]))).toBe(true);
    expect(gradientInkFails("#808080", undefined)).toBe(false);
    expect(gradientInkFails(undefined, undefined)).toBe(false);
  });

  test("the pieces agree with the Rust constants: contrast, the ink band, the colour reader", () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 10);
    // the 0.185–0.216 luminance band gets black
    expect(a13Mark([[128, 128, 128]]).ink).toBe("black");
    // white: the light link passes, so no ink at all
    expect(a13Mark([[255, 255, 255]]).ink).toBeNull();
    expect(inkFails([])).toBe(false);
    expect(rgbaOf("#ffffff80")?.a).toBeCloseTo(128 / 255, 10);
    expect(rgbaOf("#0008")?.a).toBeCloseTo((8 * 17) / 255, 10);
    expect(rgbaOf("transparent")).toEqual({ rgb: [0, 0, 0], a: 0 });
    expect(rgbaOf("var(--x)")).toBeNull();
    expect(rgbaOf("rgba(1, 2, 3, 0.5)")).toEqual({ rgb: [1, 2, 3], a: 0.5 });
    expect(rgbaOf("rgb(1 2 3 / 0.25)")).toEqual({ rgb: [1, 2, 3], a: 0.25 });
    expect(rgbaOf("rgb(1 2 3 / 25%)")).toBeNull(); // Rust `css_colour` cannot read a % channel either: same verdict
    expect(rgbaOf("#12")).toBeNull();
  });

  test("the documents of the fixture warn on exactly the documented nodes", () => {
    for (const d of FX.docs) {
      const got = Object.keys(d.doc.nodes).filter((id) => nodeGradientInkWarns(d.doc, id)).sort();
      expect(`${d.name}: ${got.join(",")}`).toBe(`${d.name}: ${[...d.warn].sort().join(",")}`);
    }
  });

  test("an unknown node, or a node outside the open page's tree, never warns (no throw)", () => {
    const d = FX.docs[0].doc;
    expect(nodeGradientInkWarns(d, "nope")).toBe(false);
    const orphan = { ...d, nodes: { ...d.nodes, o: { ...d.nodes.t, id: "o", style: { backgroundGradient: gradient(["#000000", "#ffffff"]) } } } };
    expect(nodeGradientInkWarns(orphan as PageDocument, "o")).toBe(false);
  });
});

describe("S21 #3: the copy", () => {
  test("Thai first, with an English phrase that says the same thing", () => {
    expect(/[\u0E00-\u0E7F]/.test(GRADIENT_INK_WARNING)).toBe(true);
    expect(phrase("th", GRADIENT_INK_WARNING)).toBe(GRADIENT_INK_WARNING);
    const en = phrase("en", GRADIENT_INK_WARNING);
    expect(en).not.toBe(GRADIENT_INK_WARNING);
    expect(/[\u0E00-\u0E7F]/.test(en)).toBe(false);
    expect(en).toContain("4.5:1");
    expect(en).toBe("Gradient range is wide: no single text colour reaches 4.5:1 on every stop, so links may be unclear. Narrow the range.");
    expect(en.toLowerCase()).toContain("gradient");
  });
});

describe("S21 #3: it stays in the lazy chunk", () => {
  test("only the lazy effects-panels module imports gradient-ink (no initial-bundle bytes)", () => {
    const SRC = join(import.meta.dir, "..");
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
