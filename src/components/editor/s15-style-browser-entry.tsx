// Entry of the S15 real-Chromium Style panel tests (s15-style-browser.test.ts). Bundled by `bun build` inside the
// test and NOT part of the app (nothing imports it, so vite never sees it). It mounts the REAL StylePanel in its own
// React root with the document from `window.__DOC`, exposes the stores as `window.__stores` (history undo / redo as `window.__history`), and reports
// `window.__ready`.
import { createRoot } from "react-dom/client";
import { StylePanel } from "@/components/editor/StylePanel";
import { AppTooltipProvider } from "@/components/ui/tooltip";
import { redo, undo } from "@/lib/history";
import { initLocale } from "@/lib/locale";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";
import type { PageDocument } from "@/schema";

declare global {
  interface Window {
    __DOC: PageDocument;
    __SELECT?: string | null;
    __ready?: boolean;
    __stores?: { projects: typeof useProjectsStore; editor: typeof useEditorStore };
    __history?: { undo: typeof undo; redo: typeof redo };
  }
}

initLocale(); // UI language from localStorage["wb.locale"], as main.tsx does
useProjectsStore.setState({ openId: "p-s15", openDocument: window.__DOC, savedDocument: window.__DOC, dirty: false });
useEditorStore.setState({ selectedNodeId: window.__SELECT ?? null, editingNodeId: null, forceDisplayState: null });
window.__stores = { projects: useProjectsStore, editor: useEditorStore };
window.__history = { undo, redo };

createRoot(document.getElementById("style")!).render(
  <AppTooltipProvider>
    <StylePanel />
  </AppTooltipProvider>,
);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 150)));
