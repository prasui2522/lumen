/**
 * S1 (audit H1): the exported site must type-check. Its `bun run build` is `tsc -b && vite build`, so a type error
 * in the Vite template breaks every exported site, while the app's own build never checks the template.
 * Gate: `tsc --noEmit` on the template's app and node configs with the template's own TypeScript.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const TPL = join(import.meta.dir, "..", "..", "export-templates", "vite-react");
const TSC = join(TPL, "node_modules", ".bin", "tsc");

describe("S1: the export template type-checks (tsc --noEmit)", () => {
  test("template dependencies are installed (bun install in export-templates/vite-react)", () => {
    expect(existsSync(TSC)).toBe(true);
  });
  for (const cfg of ["tsconfig.app.json", "tsconfig.node.json"]) {
    test(`${cfg}: 0 errors`, () => {
      const r = spawnSync(TSC, ["--noEmit", "-p", cfg], { cwd: TPL, encoding: "utf8", timeout: 120000 });
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
      expect({ status: r.status, out }).toEqual({ status: 0, out: "" });
    }, 130000);
  }
  test("DbQueryRequest helpers use a distributive Omit (plain Omit drops the per-kind fields)", async () => {
    const src = await Bun.file(join(TPL, "src", "lib", "wb-db-client.ts")).text();
    expect(src).toContain("export type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;");
    expect(src).not.toMatch(/(?<!Dist)Omit<DbQueryRequest\b/);
  });
});
