// Entry of the S8 real-Chromium focus-ring tests (s8-focus-ring-browser.test.ts). Bundled by `bun build` inside the
// test and NOT part of the app (nothing imports it, so vite never sees it). It mounts the REAL LayersPanel (which
// holds the PagesPanel) on the sidebar background, plus one shadcn Button (an `outline-none` + `focus-visible:ring-*` control),
// with the document from `window.__DOC` and the open page from `window.__OPEN`. The test gives the page the app's
// real Tailwind CSS (compiled from src/index.css), so the computed styles are the app's.
import { createRoot } from "react-dom/client";
import { LayersPanel } from "@/components/editor/LayersPanel";
import { Button } from "@/components/ui/button";
import { AppTooltipProvider } from "@/components/ui/tooltip";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";
import type { PageDocument } from "@/schema";

declare global {
  interface Window {
    __DOC: PageDocument;
    __OPEN?: string;
    __SELECT?: string | null;
    __ready?: boolean;
  }
}

useProjectsStore.setState({ openId: "p-s8", openDocument: window.__DOC, savedDocument: window.__DOC, dirty: false });
useEditorStore.setState({ openPageId: window.__OPEN ?? null, selectedNodeId: window.__SELECT ?? null, editingNodeId: null });

createRoot(document.getElementById("root")!).render(
  <AppTooltipProvider>
    <div id="sidebar" className="flex w-64 flex-col bg-sidebar text-sidebar-foreground">
      <LayersPanel />
      <div className="p-2">
        <Button type="button" data-testid="s8-button">
          บันทึก
        </Button>
      </div>
    </div>
  </AppTooltipProvider>,
);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 100)));
