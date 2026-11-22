// Entry of the S6 real-Chromium behavioural tests (s6-vite-run-browser.test.ts). It is bundled by `bun build` inside the
// test and is NOT part of the app (nothing imports it, so vite never sees it). It mounts the REAL ViteRunButton and
// ViteStatusBar with the project state from `window.__STATE` and the UI language from `window.__LOCALE`. The page's
// fake `window.__TAURI_INTERNALS__` (set by the test) records every invoke in `window.__calls`. S7: the real
// sonner Toaster is mounted too, so a toast is visible to the tests. S7.1: with `window.__HEADER` the page is an
// editor header instead: ViteRunButton next to the top bar's REAL save control (SaveStatusButton: บันทึก /
// บันทึกแล้ว), the REAL Ctrl/Cmd+S handler (useSaveShortcut, the one EditorPage uses) and one unrelated popover.
// (The whole EditorTopBar is not mounted: its lazy About menu imports a `?raw` file that `bun build` cannot bundle.)
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { SaveStatusButton } from "@/components/editor/SaveStatusButton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppTooltipProvider } from "@/components/ui/tooltip";
import { useSaveShortcut } from "@/lib/use-save-shortcut";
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
    __HEADER?: boolean;
    __ready?: boolean;
    __stores?: { projects: typeof useProjectsStore; editor: typeof useEditorStore };
  }
}

setLocale(window.__LOCALE ?? "th");
useProjectsStore.setState({ openId: "p-s6", openName: "s6", ...window.__STATE });
window.__stores = { projects: useProjectsStore, editor: useEditorStore };
// Like Preview's first status read on mount (PreviewStage): reflect whatever the backend reports.
/** Same as EditorPage's saveManual: save the open project, announce บันทึกแล้ว on success. */
const saveManual = () =>
  void useProjectsStore
    .getState()
    .saveOpenProject({ name: useProjectsStore.getState().openName ?? undefined })
    .then((ok) => ok && useEditorStore.getState().announce("บันทึกแล้ว"));

function Header() {
  const dirty = useProjectsStore((s) => s.dirty);
  const loading = useProjectsStore((s) => s.loading);
  useSaveShortcut({ paletteOpen: () => false, save: saveManual });
  return (
    <AppTooltipProvider>
      <header style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <ViteRunButton />
        <SaveStatusButton dirty={dirty} saving={loading} onSave={saveManual} />
      </header>
      <Popover>
        <PopoverTrigger data-testid="other-popover-trigger">อื่น ๆ</PopoverTrigger>
        <PopoverContent data-testid="other-popover">ป๊อปโอเวอร์อื่น</PopoverContent>
      </Popover>
      <ViteStatusBar />
      <Toaster />
    </AppTooltipProvider>
  );
}

void sidecarStatus().then((s) => {
  publishSidecar(s);
  createRoot(document.getElementById("root")!).render(
    window.__HEADER ? (
      <Header />
    ) : (
      <div>
        <div id="toolbar">
          <ViteRunButton />
        </div>
        <ViteStatusBar />
        <Toaster />
      </div>
    ),
  );
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 50)));
});
