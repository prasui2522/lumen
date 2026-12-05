// S22: source guards for FOLLOWUPS 99.1 (s2-tier1 preview-runtime gate stays fail-loud) and
// 93.1 (Vite-template carousel aria-label trims a padded layer name, matching compiler_f2_tests f211_b).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("S22 #2 (99.1): s2-tier1 preview-runtime gate is fail-loud with an explicit opt-out", () => {
  const src = read("src/lib/s2-tier1.test.ts");
  test("the gate throws unless WB_ALLOW_NO_PREVIEW_RUNTIME=1", () => {
    const gate = /test\("gate: public\/preview-runtime is built[^]*?\n\}\);/.exec(src)?.[0];
    expect(gate).toBeDefined();
    expect(gate!).toContain("if (HAS_RUNTIME) return;");
    expect(gate!).toMatch(/if \(ALLOW_NO_PREVIEW_RUNTIME\) \{\s*console\.warn\([^]*?\);\s*return;\s*\}\s*throw new Error\(`s2-tier1 gate: \$\{PREVIEW_RUNTIME_HELP\}`\);/);
    expect(src).toContain('const ALLOW_NO_PREVIEW_RUNTIME = process.env.WB_ALLOW_NO_PREVIEW_RUNTIME === "1";');
  });
  test("the parity block's skip branch registers no passing dummy test", () => {
    const body = /const skip = !CHROME \|\| !HAS_TPL_DEPS \|\| !HAS_RUNTIME;\s*if \(skip\) \{([^]*?)\n  \}/.exec(src)?.[1];
    expect(body).toBeDefined();
    expect(body!).not.toMatch(/\b(test|it)(\.skip)?\s*\(/);
    expect(body!.replace(/\/\/.*$/gm, "").trim()).toBe("return;");
    expect(src).not.toMatch(/test\(\s*["'`]SKIP/);
  });
});

describe("S22 #3 (93.1): Vite-template carousel aria-label trims the layer name", () => {
  test("same cases as the static f211_b test", () => {
    const rn = read("export-templates/vite-react/src/lib/render-node.tsx");
    const block = /case "carousel": \{([^]*?)\n    \}/.exec(rn)?.[1];
    expect(block).toBeDefined();
    const expr = /aria-label=\{([^}]+)\}/.exec(block!)?.[1];
    expect(expr).toBeDefined();
    const label = new Function("node", `return (${expr});`) as (n: { name?: string }) => string;
    expect(label({})).toBe("Carousel");
    expect(label({ name: "  แกลเลอรี  " })).toBe("แกลเลอรี");
    expect(label({ name: "   " })).toBe("Carousel");
    expect(label({ name: "ว่าง" })).toBe("ว่าง");
  });
});
