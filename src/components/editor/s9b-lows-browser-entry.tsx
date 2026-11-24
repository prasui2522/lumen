// Entry of the S9b real-Chromium test (s9b-lows-browser.test.ts). Bundled by `bun build` inside the test and NOT part of
// the app (nothing imports it). The UI language comes from `localStorage["wb.locale"]` through initLocale(). Mounts the
// REAL components behind Designer's S9 Lows: the shadcn DialogContent (default corner close name), OpacityField
// (slider thumb name), PagesPanel (page-options name of the default page) and FieldRow `wrap`.
import { createRoot } from "react-dom/client";
import { initLocale } from "@/lib/locale";
import { AppTooltipProvider } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { OpacityField } from "@/components/editor/style/OpacityField";
import { FieldRow } from "@/components/editor/style/FieldRow";
import { PagesPanel } from "@/components/editor/PagesPanel";
import { ensurePages } from "@/lib/project-pages";
import { useProjectsStore } from "@/stores/projects-store";
import type { PageDocument } from "@/schema";

declare global {
  interface Window {
    __DOC: PageDocument;
    __ready?: boolean;
  }
}

initLocale();
const doc = ensurePages(window.__DOC);
useProjectsStore.setState({ openId: "p-s9b", openDocument: doc, savedDocument: doc, dirty: false });

createRoot(document.getElementById("root")!).render(
  <AppTooltipProvider>
    <div id="s9b-pages" style={{ width: 220 }}>
      <PagesPanel />
    </div>
    <div id="s9b-opacity" style={{ width: 280 }}>
      <OpacityField id="s9b-op" nodeId="none" label="ความทึบ" value={0.5} onCommit={() => {}} />
    </div>
    <div id="s9b-wrap" style={{ width: 280 }}>
      <FieldRow id="s9b-bf" label="เบลอฉากหลัง" overridden={false} locked={false} wrap>
        <input id="s9b-bf" />
      </FieldRow>
      <FieldRow id="s9b-plain" label="เบลอฉากหลัง" overridden={false} locked={false}>
        <input id="s9b-plain" />
      </FieldRow>
    </div>
    <Dialog open>
      <DialogContent>
        <DialogTitle>s9b</DialogTitle>
      </DialogContent>
    </Dialog>
  </AppTooltipProvider>,
);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 300)));
