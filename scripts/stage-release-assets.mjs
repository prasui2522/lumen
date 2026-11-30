#!/usr/bin/env bun
/**
 * Copy the release files out of the downloaded CI bundle artifacts into one flat folder.
 *
 * Usage: bun scripts/stage-release-assets.mjs --from artifacts --to upd
 *
 * Kept (with their `.sig` when present): every installer that `bundle.targets: "all"` produces, plus the Tauri v2
 * updater archives (`bundle.createUpdaterArtifacts: true`):
 *   bundle/appimage/*.AppImage   bundle/deb/*.deb   bundle/rpm/*.rpm
 *   bundle/nsis/*-setup.exe      bundle/msi/*.msi
 *   bundle/dmg/*.dmg (not the temporary rw.*.dmg)   bundle/macos/*.app.tar.gz
 * and, should the config ever switch to "v1Compatible", its archives (*.nsis.zip, *.msi.zip, *.AppImage.tar.gz).
 * Only files directly inside those folders count, so build intermediates (the .app bundle, the AppDir, the deb
 * staging tree) are dropped. Two artifacts with the same name are fine when the bytes match (one copy); different
 * bytes under one name fail the run.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const from = arg("from");
const to = arg("to");
if (!from || !to) {
  console.error("Usage: bun scripts/stage-release-assets.mjs --from DIR --to DIR");
  process.exit(2);
}

const KEEP = [
  /(^|\/)bundle\/appimage\/[^/]+\.AppImage(\.tar\.gz)?(\.sig)?$/,
  /(^|\/)bundle\/deb\/[^/]+\.deb(\.sig)?$/,
  /(^|\/)bundle\/rpm\/[^/]+\.rpm(\.sig)?$/,
  /(^|\/)bundle\/nsis\/[^/]+-setup\.exe(\.sig)?$/,
  /(^|\/)bundle\/nsis\/[^/]+\.nsis\.zip(\.sig)?$/,
  /(^|\/)bundle\/msi\/[^/]+\.msi(\.zip)?(\.sig)?$/,
  /(^|\/)bundle\/dmg\/(?!rw\.)[^/]+\.dmg$/,
  /(^|\/)bundle\/macos\/[^/]+\.app\.tar\.gz(\.sig)?$/,
];

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

mkdirSync(to, { recursive: true });
const kept = [];
let dropped = 0;
let failed = false;
for (const file of [...walk(from)].sort()) {
  const rel = relative(from, file).split(sep).join("/");
  if (!KEEP.some((re) => re.test(rel))) {
    dropped++;
    continue;
  }
  const dest = join(to, basename(file));
  if (existsSync(dest)) {
    if (statSync(dest).size === statSync(file).size && readFileSync(dest).equals(readFileSync(file))) continue;
    console.error(`two different files named ${basename(file)} (${rel})`);
    failed = true;
    continue;
  }
  copyFileSync(file, dest);
  kept.push(basename(file));
}
if (failed) process.exit(1);
if (kept.length === 0) {
  console.error(`no release files under ${from}`);
  process.exit(1);
}
console.log(`staged ${kept.length} files, dropped ${dropped}:\n${kept.join("\n")}`);
