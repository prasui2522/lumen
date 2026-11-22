// Entry of the S6 real-Chromium behavioural tests (s6-vite-run-browser.test.ts). It is bundled by `bun build` inside the
// test and is NOT part of the app (nothing imports it, so vite never sees it). It mounts the REAL ViteRunButton and
// ViteStatusBar with the project state from `window.__STATE` and the UI language from `window.__LOCALE`. The page's
// fake `window.__TAURI_INTERNALS__` (set by the test) records every invoke in `window.__calls`.
import { createRoot } from "react-dom/client";
import { ViteRunButton } from "@/components/editor/preview/ViteRunButton";
import { ViteStatusBar } from "@/components/editor/preview/vite-status-bar";
import { setLocale, type Locale } from "@/lib/locale";
import { publishSidecar, sidecarStatus } from "@/lib/preview-sidecar";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";
import type { PageDocument } from "@/schema";

declare global {
  interface Window {
    __STATE: { openDocument: PageDocument; savedDocument: PageDocument | null; dirty: boolean };
    __LOCALE?: Locale;
    __ready?: boolean;
    __stores?: { projects: typeof useProjectsStore; editor: typeof useEditorStore };
  }
}

setLocale(window.__LOCALE ?? "th");
useProjectsStore.setState({ openId: "p-s6", openName: "s6", ...window.__STATE });
window.__stores = { projects: useProjectsStore, editor: useEditorStore };
// Like Preview's first status read on mount (PreviewStage): reflect whatever the backend reports.
void sidecarStatus().then((s) => {
  publishSidecar(s);
  createRoot(document.getElementById("root")!).render(
    <div>
      <div id="toolbar">
        <ViteRunButton />
      </div>
      <ViteStatusBar />
    </div>,
  );
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 50)));
});
