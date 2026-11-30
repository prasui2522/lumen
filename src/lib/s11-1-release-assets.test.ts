import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// S11.1: release assets (every installer of `bundle.targets: "all"`, intermediates dropped) and the latest.json gate
// (every platform URL is a published file; every platform has a signature), wired into release.yml.
const ROOT = join(import.meta.dir, "../..");
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "s11-1-"));
  dirs.push(d);
  return d;
};
const put = (root: string, rel: string, body = rel) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), body);
};
const bun = (args: string[]) => {
  const p = Bun.spawnSync(["bun", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
};
const REPO = "o/r";
const TAG = "v0.1.4";

/** A CI download: one folder per job (actions/download-artifact), each with `<target>/release/bundle/...`. */
function artifacts(): string {
  const a = tmp();
  const L = "bundles-ubuntu-22.04/x86_64-unknown-linux-gnu/release/bundle";
  const W = "bundles-windows-latest/x86_64-pc-windows-msvc/release/bundle";
  const MA = "bundles-macos-latest/aarch64-apple-darwin/release/bundle";
  const MX = "bundles-macos-15/x86_64-apple-darwin/release/bundle";
  for (const rel of [
    `${L}/appimage/Lumen_0.1.4_amd64.AppImage`, `${L}/appimage/Lumen_0.1.4_amd64.AppImage.sig`,
    `${L}/appimage/Lumen.AppDir/usr/bin/lumen`, `${L}/appimage/Lumen.AppDir/x.AppImage`,
    `${L}/deb/Lumen_0.1.4_amd64.deb`, `${L}/deb/Lumen_0.1.4_amd64/data/inner.deb`,
    `${L}/rpm/Lumen-0.1.4-1.x86_64.rpm`,
    `${W}/nsis/Lumen_0.1.4_x64-setup.exe`, `${W}/nsis/Lumen_0.1.4_x64-setup.exe.sig`,
    `${W}/msi/Lumen_0.1.4_x64_en-US.msi`, `${W}/msi/Lumen_0.1.4_x64_en-US.msi.sig`, `${W}/nsis/x64/makensis.exe`,
    `${MA}/dmg/Lumen_0.1.4_aarch64.dmg`, `${MA}/dmg/rw.123.Lumen_0.1.4_aarch64.dmg`, `${MA}/dmg/bundle_dmg.sh`,
    `${MA}/macos/Lumen_aarch64.app.tar.gz`, `${MA}/macos/Lumen_aarch64.app.tar.gz.sig`, `${MA}/macos/Lumen.app/Contents/MacOS/lumen`,
    `${MX}/dmg/Lumen_0.1.4_x64.dmg`,
    `${MX}/macos/Lumen_x64.app.tar.gz`, `${MX}/macos/Lumen_x64.app.tar.gz.sig`, `${MX}/macos/Lumen.app/Contents/Info.plist`,
  ]) put(a, rel, rel.endsWith(".sig") ? `sig:${rel}` : rel);
  return a;
}
const PUBLISHED = [
  "Lumen-0.1.4-1.x86_64.rpm", "Lumen_0.1.4_aarch64.dmg", "Lumen_0.1.4_amd64.AppImage", "Lumen_0.1.4_amd64.deb",
  "Lumen_0.1.4_x64-setup.exe", "Lumen_0.1.4_x64.dmg", "Lumen_0.1.4_x64_en-US.msi", "Lumen_aarch64.app.tar.gz",
  "Lumen_x64.app.tar.gz", "latest.json",
];

/** The latest-json job: stage → make-latest-json → publish everything but .sig → check. */
function release() {
  const a = artifacts();
  const upd = tmp();
  const dist = tmp();
  const s = bun(["scripts/stage-release-assets.mjs", "--from", a, "--to", upd]);
  expect(s.code).toBe(0);
  const m = bun(["scripts/make-latest-json.mjs", "--dir", upd, "--version", "0.1.4", "--tag", TAG, "--repo", REPO, "--out", join(dist, "latest.json")]);
  expect(m.code).toBe(0);
  for (const f of readdirSync(upd)) if (!f.endsWith(".sig")) copyFileSync(join(upd, f), join(dist, f));
  return { upd, dist };
}
const check = (dist: string) =>
  bun(["scripts/check-latest-json.mjs", "--latest", join(dist, "latest.json"), "--assets", dist, "--repo", REPO, "--tag", TAG]);

describe("S11.1 release assets", () => {
  test("stage keeps every installer + updater archive (+ .sig), drops intermediates", () => {
    const { upd, dist } = release();
    expect(readdirSync(dist).sort()).toEqual(PUBLISHED);
    expect(readdirSync(upd).filter((f) => f.endsWith(".sig")).sort()).toEqual([
      "Lumen_0.1.4_amd64.AppImage.sig", "Lumen_0.1.4_x64-setup.exe.sig", "Lumen_0.1.4_x64_en-US.msi.sig",
      "Lumen_aarch64.app.tar.gz.sig", "Lumen_x64.app.tar.gz.sig",
    ]);
  });

  test("same name: identical bytes kept once, different bytes fail", () => {
    const a = tmp();
    put(a, "j1/t/release/bundle/deb/L.deb", "same");
    put(a, "j2/t/release/bundle/deb/L.deb", "same");
    expect(bun(["scripts/stage-release-assets.mjs", "--from", a, "--to", tmp()]).code).toBe(0);
    put(a, "j3/t/release/bundle/dmg/L.dmg", "one");
    put(a, "j4/t/release/bundle/dmg/L.dmg", "two");
    const r = bun(["scripts/stage-release-assets.mjs", "--from", a, "--to", tmp()]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("two different files named L.dmg");
  });

  test("v1Compatible archives would be kept too", () => {
    const a = tmp();
    for (const f of ["nsis/L_x64-setup.nsis.zip", "nsis/L_x64-setup.nsis.zip.sig", "msi/L.msi.zip", "appimage/L.AppImage.tar.gz", "appimage/L.AppImage.tar.gz.sig"])
      put(a, `j/t/release/bundle/${f}`);
    const to = tmp();
    expect(bun(["scripts/stage-release-assets.mjs", "--from", a, "--to", to]).code).toBe(0);
    expect(readdirSync(to).length).toBe(5);
  });
});

describe("S11.1 latest.json gate", () => {
  test("pass: every platform URL is a published file and every platform is signed", () => {
    const { dist } = release();
    const r = check(dist);
    expect(r.code).toBe(0);
    expect(r.out).toContain("linux-x86_64, windows-x86_64, darwin-aarch64, darwin-x86_64");
  });

  test("fail: a platform URL points at a file that is not published", () => {
    const { dist } = release();
    rmSync(join(dist, "Lumen_x64.app.tar.gz"));
    const r = check(dist);
    expect(r.code).toBe(1);
    expect(r.err).toContain("darwin-x86_64: Lumen_x64.app.tar.gz is not a published asset");
  });

  test("fail: a URL for another repo / tag, or a .sig, is not a published asset", () => {
    const { dist } = release();
    const p = join(dist, "latest.json");
    const j = JSON.parse(readFileSync(p, "utf8"));
    j.platforms["linux-x86_64"].url = j.platforms["linux-x86_64"].url.replace(TAG, "v0.1.3");
    j.platforms["windows-x86_64"].url += ".sig";
    writeFileSync(p, JSON.stringify(j));
    writeFileSync(join(dist, "Lumen_0.1.4_x64-setup.exe.sig"), "stray"); // a .sig is never a valid platform file
    const r = check(dist);
    expect(r.code).toBe(1);
    expect(r.err).toContain("linux-x86_64: url is not under");
    expect(r.err).toContain("windows-x86_64: Lumen_0.1.4_x64-setup.exe.sig is not a published asset");
  });

  test("fail: a platform without a signature (empty, blank or missing)", () => {
    const { dist } = release();
    const p = join(dist, "latest.json");
    const j = JSON.parse(readFileSync(p, "utf8"));
    j.platforms["darwin-aarch64"].signature = "";
    j.platforms["linux-x86_64"].signature = "  \n";
    delete j.platforms["windows-x86_64"].signature;
    writeFileSync(p, JSON.stringify(j));
    const r = check(dist);
    expect(r.code).toBe(1);
    for (const k of ["darwin-aarch64", "linux-x86_64", "windows-x86_64"]) expect(r.err).toContain(`${k}: no signature`);
    expect(r.err).not.toContain("darwin-x86_64");
  });

  test("fail: no platforms / unreadable latest.json", () => {
    const d = tmp();
    writeFileSync(join(d, "latest.json"), JSON.stringify({ version: "0.1.4", platforms: {} }));
    expect(check(d).err).toContain("no platforms");
    writeFileSync(join(d, "latest.json"), "{");
    expect(check(d).code).toBe(1);
  });
});

describe("S11.1 config + workflow wiring", () => {
  test("Tauri v2 updater artifacts (createUpdaterArtifacts: true, targets all): the globs above are the right ones", () => {
    const conf = JSON.parse(readFileSync(join(ROOT, "src-tauri/tauri.conf.json"), "utf8"));
    expect(conf.bundle.createUpdaterArtifacts).toBe(true);
    expect(conf.bundle.targets).toBe("all");
  });

  test("release.yml: stage → make-latest-json → publish list → check, all before the GitHub Release step", () => {
    const wf = Bun.YAML.parse(readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8")) as any;
    const steps: any[] = wf.jobs["latest-json"].steps;
    const runIdx = steps.findIndex((s) => typeof s.run === "string" && s.run.includes("scripts/check-latest-json.mjs"));
    const pubIdx = steps.findIndex((s) => String(s.uses ?? "").startsWith("softprops/action-gh-release"));
    expect(runIdx).toBeGreaterThanOrEqual(0);
    expect(runIdx).toBeLessThan(pubIdx);
    const run: string = steps[runIdx].run;
    expect(steps[runIdx].shell).toBe("bash"); // GitHub runs it with -eo pipefail: a failing command fails the job
    const order = ["scripts/stage-release-assets.mjs", "scripts/make-latest-json.mjs", "! -name '*.sig'", "scripts/check-latest-json.mjs"].map((s) => run.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(run).not.toMatch(/\|\|\s*true/);
    expect(steps[pubIdx].with.files).toBe("dist-upd/*");
  });

  test("release.yml mac step: tarball (+ .sig) and an arch-less .dmg get the arch; rw.*.dmg and named ones untouched", () => {
    const wf = Bun.YAML.parse(readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8")) as any;
    const mac = wf.jobs.release.steps.find((s: any) => s.name === "Name the macOS updater archive per arch");
    expect(mac.if).toBe("runner.os == 'macOS'");
    for (const [target, arch] of [["aarch64-apple-darwin", "aarch64"], ["x86_64-apple-darwin", "x64"]] as const) {
      const w = tmp();
      const b = `src-tauri/target/${target}/release/bundle`;
      for (const f of ["macos/Lumen.app.tar.gz", "macos/Lumen.app.tar.gz.sig", "dmg/Lumen_0.1.4.dmg", "dmg/rw.1.Lumen_0.1.4.dmg", `dmg/Other_0.1.4_${arch}.dmg`])
        put(w, `${b}/${f}`);
      const script = String(mac.run).replaceAll("${{ matrix.rust_target }}", target);
      const r = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], { cwd: w, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).toBe(0);
      expect(readdirSync(join(w, b, "macos")).sort()).toEqual([`Lumen_${arch}.app.tar.gz`, `Lumen_${arch}.app.tar.gz.sig`]);
      expect(readdirSync(join(w, b, "dmg")).sort()).toEqual([`Lumen_0.1.4_${arch}.dmg`, `Other_0.1.4_${arch}.dmg`, "rw.1.Lumen_0.1.4.dmg"].sort());
    }
  });
});
