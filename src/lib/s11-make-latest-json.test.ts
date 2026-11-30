import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// S11: darwin entries in scripts/make-latest-json.mjs. Tauri names the macOS updater archive `<Product>.app.tar.gz`
// for both arches; release.yml renames it `<Product>_aarch64.app.tar.gz` / `<Product>_x64.app.tar.gz`.
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function run(files: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "s11-latest-"));
  dirs.push(dir);
  for (const f of files) {
    writeFileSync(join(dir, f), "x");
    writeFileSync(join(dir, `${f}.sig`), `sig:${f}\n`);
  }
  const out = join(dir, "latest.json");
  const p = Bun.spawnSync(
    ["bun", "scripts/make-latest-json.mjs", "--dir", dir, "--version", "0.1.1", "--repo", "o/r", "--out", out],
    { cwd: join(import.meta.dir, "../.."), stderr: "pipe", stdout: "pipe" },
  );
  const json = p.exitCode === 0 ? JSON.parse(readFileSync(out, "utf8")) : null;
  return { code: p.exitCode, json, stderr: p.stderr.toString() };
}

const url = (f: string) => `https://github.com/o/r/releases/download/v0.1.1/${f}`;

describe("S11 make-latest-json darwin entries", () => {
  test("all four platforms, darwin from the per-arch archives", () => {
    const r = run([
      "Lumen_0.1.1_amd64.AppImage",
      "Lumen_0.1.1_x64-setup.exe",
      "Lumen_0.1.1_x64_en-US.msi",
      "Lumen_aarch64.app.tar.gz",
      "Lumen_x64.app.tar.gz",
    ]);
    expect(r.code).toBe(0);
    expect(Object.keys(r.json.platforms).sort()).toEqual(["darwin-aarch64", "darwin-x86_64", "linux-x86_64", "windows-x86_64"]);
    expect(r.json.platforms["darwin-aarch64"]).toEqual({ signature: "sig:Lumen_aarch64.app.tar.gz", url: url("Lumen_aarch64.app.tar.gz") });
    expect(r.json.platforms["darwin-x86_64"]).toEqual({ signature: "sig:Lumen_x64.app.tar.gz", url: url("Lumen_x64.app.tar.gz") });
    expect(r.json.platforms["windows-x86_64"].url).toBe(url("Lumen_0.1.1_x64-setup.exe"));
    expect(r.stderr).not.toContain("missing platform");
  });

  test("an archive with no arch in its name is skipped with a warning, never guessed", () => {
    const r = run(["Lumen_0.1.1_amd64.AppImage", "Lumen.app.tar.gz"]);
    expect(r.code).toBe(0);
    expect(Object.keys(r.json.platforms)).toEqual(["linux-x86_64"]);
    expect(r.stderr).toContain("skip Lumen.app.tar.gz: no arch in name");
    expect(r.stderr).toContain("missing platform: windows-x86_64, darwin-aarch64, darwin-x86_64");
  });

  test("a non-.app tarball is not a darwin updater archive", () => {
    const r = run(["Lumen_0.1.1_amd64.AppImage", "lumen_aarch64.tar.gz", "src_x64.tar.gz"]);
    expect(Object.keys(r.json.platforms)).toEqual(["linux-x86_64"]);
  });

  test("x86_64 spelling is accepted for darwin-x86_64", () => {
    const r = run(["Lumen_x86_64.app.tar.gz"]);
    expect(r.json.platforms["darwin-x86_64"].url).toBe(url("Lumen_x86_64.app.tar.gz"));
  });
});
