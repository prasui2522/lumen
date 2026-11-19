# App updater (GitHub Releases)

**Product:** Lumen · Channel: one `latest.json` on **GitHub Releases**. CDN may mirror the same files later. Cursor Origin is source hosting only — not the binary feed.

**Public feed status:** Repo https://github.com/prasui2522/lumen (GitHub redirects the earlier names `web-builder` and `vite-studio`). Release `v0.1.3` was published before this rename. Since S5 (2026-11-19) `tauri.conf.json` names the `lumen` endpoint directly. Apps built against an older repository name keep checking that URL until they install a newer build.

## Keys

Public key is in `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`.

Private key (do **not** commit):

```text
/home/webdev/agent-tools/p11/updater-keys/web-builder.key
```

Sign builds with:

```bash
export TAURI_SIGNING_PRIVATE_KEY_PATH=/home/webdev/agent-tools/p11/updater-keys/web-builder.key
# optional if the key has a password:
# export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=…
bun run tauri build
```

## Public repository

- **Remote:** https://github.com/prasui2522/lumen
- **First tag:** `v0.1.1` (triggers `.github/workflows/release.yml`)
- **Secret on the repo:** `TAURI_SIGNING_PRIVATE_KEY` (no password on the current key)

CI publishes binaries + `latest.json` on each tagged build. After the Release job finishes, installed apps check:

```text
https://github.com/prasui2522/lumen/releases/latest/download/latest.json
```

Until a Release has published `latest.json`, **About → Check for updates** reports an error for the missing feed. Only a build that still carries the old `OWNER/REPO` placeholder shows the "not configured" message.

### Repeat a release

```bash
# bump version in package.json + src-tauri/tauri.conf.json, commit, then:
git tag v0.1.2
git push origin main --tags
```

### Local / manual `latest.json`

```bash
bun scripts/make-latest-json.mjs \
  --dir path/to/bundle \
  --version 0.1.1 \
  --repo prasui2522/lumen \
  --out latest.json
```

## Endpoint

`src-tauri/tauri.conf.json` → `plugins.updater.endpoints` names the real feed, in local and CI builds alike:

```text
https://github.com/prasui2522/lumen/releases/latest/download/latest.json
```

The release workflow step "Point updater endpoint at this repository" (`sed s|OWNER/REPO|github.repository|`) is now a no-op: it would produce the same URL. It is kept in place; if the repository is ever renamed, update the endpoint in `tauri.conf.json`.

## `latest.json` shape

```json
{
  "version": "0.1.1",
  "notes": "Bug fixes",
  "pub_date": "2026-11-11T00:00:00Z",
  "platforms": {
    "linux-x86_64": {
      "signature": "<contents of .AppImage.sig>",
      "url": "https://github.com/prasui2522/lumen/releases/download/v0.1.1/Vite.Studio_0.1.1_amd64.AppImage"
    },
    "windows-x86_64": {
      "signature": "<contents of .nsis.zip.sig or .msi.sig>",
      "url": "https://github.com/prasui2522/lumen/releases/download/v0.1.1/Vite.Studio_0.1.1_x64-setup.exe"
    },
    "darwin-aarch64": {
      "signature": "<contents of .app.tar.gz.sig>",
      "url": "https://github.com/prasui2522/lumen/releases/download/v0.1.1/Vite.Studio_aarch64.app.tar.gz"
    },
    "darwin-x86_64": {
      "signature": "<contents of .app.tar.gz.sig>",
      "url": "https://github.com/prasui2522/lumen/releases/download/v0.1.1/Vite.Studio_x64.app.tar.gz"
    }
  }
}
```

Exact artifact names come from `tauri build` (`createUpdaterArtifacts: true`).

## In-app UI

**About → Check for updates** calls `check()`, then download + install + relaunch when the user confirms.

## Templates

`export-templates/vite-react` is embedded in the binary. Updating the app updates the template set used for new exports and the Vite sidecar. Site folders already on disk keep their copies; user overrides stay in `.wb-overrides.json`. Remote/CDN-only template pulls are not used.
