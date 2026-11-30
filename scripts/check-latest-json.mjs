#!/usr/bin/env bun
/**
 * Release gate for the updater feed: fail when latest.json names a file that is not published, or a platform has no
 * signature (the signatures live in latest.json, so the .sig files are not published).
 *
 * Usage: bun scripts/check-latest-json.mjs --latest dist-upd/latest.json --assets dist-upd --repo OWNER/REPO --tag vX.Y.Z
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const latest = arg("latest");
const assets = arg("assets");
const repo = arg("repo");
const tag = arg("tag");
if (!latest || !assets || !repo || !tag) {
  console.error("Usage: bun scripts/check-latest-json.mjs --latest FILE --assets DIR --repo OWNER/REPO --tag vX.Y.Z");
  process.exit(2);
}

const errors = [];
let body = null;
try {
  body = JSON.parse(readFileSync(latest, "utf8"));
} catch (e) {
  errors.push(`cannot read ${latest}: ${e.message}`);
}
const published = new Set(
  readdirSync(assets).filter((f) => statSync(join(assets, f)).isFile() && f !== basename(latest) && !f.endsWith(".sig")),
);
const prefix = `https://github.com/${repo}/releases/download/${tag}/`;
const platforms = body && body.platforms && typeof body.platforms === "object" ? body.platforms : {};
if (body && Object.keys(platforms).length === 0) errors.push("latest.json has no platforms");
for (const [platform, entry] of Object.entries(platforms)) {
  const signature = entry && entry.signature;
  if (typeof signature !== "string" || signature.trim() === "") errors.push(`${platform}: no signature`);
  const url = entry && entry.url;
  if (typeof url !== "string" || !url.startsWith(prefix)) {
    errors.push(`${platform}: url is not under ${prefix}: ${url}`);
    continue;
  }
  const name = decodeURIComponent(url.slice(prefix.length));
  if (name.includes("/") || !published.has(name)) errors.push(`${platform}: ${name} is not a published asset`);
}
if (errors.length > 0) {
  for (const e of errors) console.error(`latest.json check: ${e}`);
  process.exit(1);
}
console.log(`latest.json check ok: ${Object.keys(platforms).join(", ")} → ${published.size} published assets`);
