// Entry of the S14 real-Chromium Layers parity tests (s14-layers-browser.test.ts). Bundled by `bun build` inside the
// test and NOT part of the app (nothing imports it, so vite never sees it). It mounts the REAL LayersPanel and
// DesignCanvas with the document from `window.__DOC`, exposes the stores as `window.__stores`, and reports
// `window.__ready`.
import { createRoot } from "react-dom/client";
import { DesignCanvas } from "@/components/editor/DesignCanvas";
import { LayersPanel } from "@/components/editor/LayersPanel";
import { AppTooltipProvider } from "@/components/ui/tooltip";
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
  }
}

initLocale(); // UI language from localStorage["wb.locale"], as main.tsx does
useProjectsStore.setState({ openId: "p-s14", openDocument: window.__DOC, savedDocument: window.__DOC, dirty: false });
useEditorStore.setState({ selectedNodeId: window.__SELECT ?? null, editingNodeId: null });
window.__stores = { projects: useProjectsStore, editor: useEditorStore };

createRoot(document.getElementById("layers")!).render(
  <AppTooltipProvider>
    <LayersPanel />
  </AppTooltipProvider>,
);
createRoot(document.getElementById("root")!).render(<DesignCanvas />);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 100)));
