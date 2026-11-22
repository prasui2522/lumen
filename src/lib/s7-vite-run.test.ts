// PHASE-11 S7 unit tests (Designer pass p11s6): install / start labels, the status field shared with Rust, and the
// teal CTA focus-ring contrast computed from the real theme colours in index.css. Chromium behaviour is in
// s6-vite-run-browser.test.ts (S7 sections); the Rust install cancel is in sidecar_tests.rs (s7b_*).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phrase } from "./phrases";
import { SAVE_SHORTCUT_OK_ATTR, isOverlayBlockingSave, isOverlayOpen } from "./modal";
import { PHASE_LABEL, normalizeStatus, parseStartError, showViteStop, sidecarPhaseLabel, startingStatus } from "./preview-sidecar";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("S7 (1) install / start phases", () => {
  test("Thai-first labels with English", () => {
    expect(phrase("en", "กำลังติดตั้ง…")).toBe("Installing…");
    expect(phrase("en", "กำลังเริ่ม…")).toBe("Starting…");
    expect(phrase("en", "Esc เพื่อปิด")).toBe("Esc to close");
    expect(phrase("th", "กำลังติดตั้ง…")).toBe("กำลังติดตั้ง…");
  });

  test("the label follows the backend's installing flag; other phases keep PHASE_LABEL", () => {
    expect(sidecarPhaseLabel(normalizeStatus({ state: "starting", installing: true }))).toBe("กำลังติดตั้ง…");
    expect(sidecarPhaseLabel(normalizeStatus({ state: "starting", installing: false }))).toBe("กำลังเริ่ม…");
    expect(sidecarPhaseLabel(normalizeStatus({ state: "starting" }))).toBe("กำลังเริ่ม…");
    expect(sidecarPhaseLabel(normalizeStatus({ state: "running", port: 47301, installing: true }))).toBe(PHASE_LABEL.running);
    expect(sidecarPhaseLabel(normalizeStatus(null))).toBe("หยุดแล้ว");
    expect(normalizeStatus({ state: "running", installing: true }).installing).toBe(false);
    expect(parseStartError("PREVIEW_INSTALL_FAILED").installing).toBe(false);
  });

  test("Stop is available in both phases, including the click-time starting status", () => {
    expect(showViteStop(normalizeStatus({ state: "starting", installing: true }))).toBe(true);
    expect(showViteStop(normalizeStatus({ state: "starting", installing: false }))).toBe(true);
    expect(startingStatus().state).toBe("starting");
    expect(showViteStop(startingStatus())).toBe(true);
  });

  test("the Rust status carries the same camelCase field", () => {
    const rs = read("src-tauri/src/sidecar.rs");
    expect(rs).toContain("pub installing: bool,");
    expect(rs).toMatch(/#\[serde\(rename_all = "camelCase"\)\]\s*pub struct SidecarStatus/);
  });
});

// OKLCH → sRGB relative luminance (Björn Ottosson's matrices; CSS Color 4).
function lum(L: number, C: number, h: number): number {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const c = (x: number) => Math.min(1, Math.max(0, x));
  const r = c(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = c(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = c(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}
const ratio = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
const CSS = readFileSync(join(import.meta.dir, "..", "index.css"), "utf8");
function themeLum(block: string, v: string): number {
  const body = new RegExp(`(?:^|\\n)${block}\\s*\\{([^}]*)\\}`).exec(CSS)?.[1] ?? "";
  const m = new RegExp(`${v}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`).exec(body);
  if (!m) throw new Error(`${block} ${v}`);
  return lum(Number(m[1]), Number(m[2]), Number(m[3]));
}

describe("S7 (3) teal CTA focus ring ≥ 3:1 against the button and the background", () => {
  test("the rule is a two-tone popover band + foreground ring on :focus-visible", () => {
    const rule = /\.wb-cta-focus:focus-visible\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? "";
    expect(rule.replace(/\s+/g, " ")).toContain("box-shadow: 0 0 0 2px var(--popover), 0 0 0 4px var(--foreground);");
    expect(read("src/components/editor/preview/ViteRunButton.tsx")).toContain('className="wb-cta-focus"');
  });

  for (const block of [":root", "\\.dark"]) {
    test(`${block.replace("\\", "")}: band vs button ≥ 3, ring vs band/background ≥ 3 (and the old ring was not)`, () => {
      const pop = themeLum(block, "--popover");
      const fg = themeLum(block, "--foreground");
      const pri = themeLum(block, "--primary");
      const ring = themeLum(block, "--ring");
      expect(ratio(pop, pri)).toBeGreaterThanOrEqual(3); // inner band, adjacent to the teal button
      expect(ratio(fg, pop)).toBeGreaterThanOrEqual(3); // outer ring, adjacent to the popover background
      expect(ratio(ring, pri)).toBeLessThan(3); // why: the theme ring alone is ~1.1:1 on the button
    });
  }
});

// S7.1 (Designer M1): Ctrl/Cmd+S passes ONLY the marked save notice; every other overlay still blocks it.
describe("S7.1 save shortcut vs. the save notice", () => {
  type FakeEl = { attrs: string[]; inner?: string[] };
  const el = (f: FakeEl) => ({
    hasAttribute: (a: string) => f.attrs.includes(a),
    // Only an exact attribute query matches (so the tooltip query never does).
    querySelector: (sel: string) => ((f.inner ?? []).some((a) => sel === `[${a}]`) ? {} : null),
  });
  const root = (...els: FakeEl[]) =>
    ({ querySelectorAll: () => els.map(el) }) as unknown as Pick<ParentNode, "querySelectorAll">;
  const POPPER = "data-radix-popper-content-wrapper";
  const notice = [{ attrs: [POPPER], inner: [SAVE_SHORTCUT_OK_ATTR] }, { attrs: ["role", SAVE_SHORTCUT_OK_ATTR] }];
  const other = [{ attrs: [POPPER], inner: ["data-slot"] }, { attrs: ["role", "data-slot"] }];

  test("the save notice (wrapper + marked content) does not block the save shortcut", () => {
    expect(isOverlayBlockingSave(root(...notice))).toBe(false);
  });
  test("…but still counts for every other shortcut (isOverlayOpen unchanged)", () => {
    expect(isOverlayOpen(root(...notice))).toBe(true);
  });
  test("another popover, a dialog, or the notice plus a dialog still block it", () => {
    expect(isOverlayBlockingSave(root(...other))).toBe(true);
    expect(isOverlayBlockingSave(root({ attrs: ["role"] }))).toBe(true);
    expect(isOverlayBlockingSave(root(...notice, { attrs: ["role"] }))).toBe(true);
    expect(isOverlayBlockingSave(root())).toBe(false);
  });
  test("the marker sits on the notice only, and EditorPage uses the shared handler", () => {
    const btn = read("src/components/editor/preview/ViteRunButton.tsx");
    expect(SAVE_SHORTCUT_OK_ATTR).toBe("data-wb-save-shortcut-ok");
    expect(btn.split(`${SAVE_SHORTCUT_OK_ATTR}=""`).length - 1).toBe(1);
    const at = btn.indexOf(`${SAVE_SHORTCUT_OK_ATTR}=""`) - btn.indexOf('data-testid="vite-run-save-notice"');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(400); // on the notice's PopoverContent
    const page = read("src/pages/EditorPage.tsx");
    expect(page).toContain("useSaveShortcut(");
    expect(page).not.toContain("saveShortcutAction");
    expect(read("src/lib/use-save-shortcut.ts")).toContain("isOverlayBlockingSave()");
  });
});
