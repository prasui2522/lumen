// PHASE-11 S6 unit tests: strings, the save-before-run rule, the save-then-run order, and the Stop rule.
// Behaviour in a real Chromium is in s6-vite-run-browser.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phrase } from "./phrases";
import { saveThenRun, viteRunNeedsSave } from "./vite-save-hint";
import { PHASE_LABEL, peekSidecar, publishSidecar, showViteStop, stopSidecarAndRefresh, type SidecarStatus } from "./preview-sidecar";

const ROOT = join(import.meta.dir, "..", "..");
const st = (o: Partial<SidecarStatus>): SidecarStatus => ({ state: "stopped", port: null, pssMb: null, error: null, errorCode: null, session: null, installing: false, ...o });

describe("S6 (a) save before run", () => {
  test("Thai-first strings with English", () => {
    expect(phrase("th", "ต้องบันทึกโปรเจกต์ก่อนรัน")).toBe("ต้องบันทึกโปรเจกต์ก่อนรัน");
    expect(phrase("en", "ต้องบันทึกโปรเจกต์ก่อนรัน")).toBe("Save the project before running");
    expect(phrase("th", "บันทึกแล้วรัน")).toBe("บันทึกแล้วรัน");
    expect(phrase("en", "บันทึกแล้วรัน")).toBe("Save and run");
  });

  test("a save is needed when never saved (with content) or dirty; not for a saved or empty project", () => {
    expect(viteRunNeedsSave({ savedEmpty: true, openEmpty: false, dirty: false })).toBe(true);
    expect(viteRunNeedsSave({ savedEmpty: false, openEmpty: false, dirty: true })).toBe(true);
    expect(viteRunNeedsSave({ savedEmpty: false, openEmpty: false, dirty: false })).toBe(false);
    expect(viteRunNeedsSave({ savedEmpty: true, openEmpty: true, dirty: false })).toBe(false);
  });

  test("saveThenRun: start only after a successful save", async () => {
    const log: string[] = [];
    const ok = await saveThenRun(
      async () => (log.push("save"), true),
      async () => void log.push("start"),
    );
    expect(ok).toBe(true);
    expect(log).toEqual(["save", "start"]);
    log.length = 0;
    const no = await saveThenRun(
      async () => (log.push("save"), false),
      async () => void log.push("start"),
    );
    expect(no).toBe(false);
    expect(log).toEqual(["save"]);
  });

  test("the run click never saves; saveOpenProject is only reached from บันทึกแล้วรัน", () => {
    const s = readFileSync(join(ROOT, "src/components/editor/preview/ViteRunButton.tsx"), "utf8");
    const onStart = s.slice(s.indexOf("const onStart = "), s.indexOf("const onSaveAndRun"));
    expect(onStart).not.toContain("saveOpenProject");
    expect(onStart).not.toContain("saveThenRun");
    expect(s.split("saveOpenProject").length - 1).toBe(2); // destructure + call, both inside onSaveAndRun
    const act = s.slice(s.indexOf("const onSaveAndRun"), s.indexOf("return ("));
    expect(act).toContain("saveOpenProject(");
  });
});

describe("S6 (b) Stop rule", () => {
  test("Stop only while starting, or running on a port", () => {
    expect(showViteStop(st({ state: "starting" }))).toBe(true);
    expect(showViteStop(st({ state: "running", port: 47301 }))).toBe(true);
    expect(showViteStop(st({ state: "running", port: null }))).toBe(false);
    expect(showViteStop(st({ state: "stopped" }))).toBe(false);
    expect(showViteStop(st({ state: "error" }))).toBe(false);
  });

  test("the stopped state reads หยุดแล้ว / Stopped, never the Stop button's word", () => {
    expect(PHASE_LABEL.stopped).toBe("หยุดแล้ว");
    expect(phrase("en", PHASE_LABEL.stopped)).toBe("Stopped");
    expect(phrase("en", PHASE_LABEL.stopped)).not.toBe(phrase("en", "หยุด"));
    expect(phrase("en", "หยุด")).toBe("Stop");
  });

  test("Stop re-reads the status even when the stop call fails (no Tauri here → stop rejects)", async () => {
    publishSidecar(st({ state: "running", port: 47301 }));
    await stopSidecarAndRefresh();
    expect(peekSidecar().state).toBe("stopped");
    expect(showViteStop(peekSidecar())).toBe(false);
  });
});
