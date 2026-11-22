// Entry of the S9 real-Chromium i18n test (s9-i18n-browser.test.ts). Bundled by `bun build` inside the test and NOT
// part of the app (nothing imports it, so vite never sees it). The UI language comes from `localStorage["wb.locale"]`
// (set by the test before load) through the app's own initLocale(). It mounts REAL components converted in S9:
// the editor error page (a memory router whose route throws), UnsavedChangesDialog, SplitDivider, BorderExtras,
// the box-spacing rows, and the app Toaster with one toast sent through src/lib/toast.ts.
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { initLocale } from "@/lib/locale";
import { toast } from "@/lib/toast";
import { Toaster } from "@/components/ui/sonner";
import { AppTooltipProvider } from "@/components/ui/tooltip";
import { UnsavedChangesDialog } from "@/components/editor/UnsavedChangesDialog";
import { SplitDivider } from "@/components/editor/SplitDivider";
import { BorderExtras } from "@/components/editor/style/BorderExtras";
import { useBoxSpacing } from "@/components/editor/style/BoxSpacingField";
import { editorErrorElement } from "@/pages/editor-error-element";
import { useProjectsStore } from "@/stores/projects-store";
import type { PageDocument } from "@/schema";

declare global {
  interface Window {
    __DOC: PageDocument;
    __ready?: boolean;
  }
}

initLocale();
useProjectsStore.setState({ openId: "p-s9", openDocument: window.__DOC, savedDocument: window.__DOC, dirty: false });

function Boom(): never {
  throw new Error("s9 boom");
}
const router = createMemoryRouter(
  [{ path: "/editor/:projectId", element: <Boom />, errorElement: editorErrorElement }],
  { initialEntries: ["/editor/p-s9"] },
);

function Spacing() {
  const { control, footer } = useBoxSpacing({
    id: "s9-pad",
    label: "ระยะใน",
    value: { t: 1, r: 2, b: 3, l: 4 },
    min: 0,
    max: 400,
    onCommit: () => {},
  });
  return (
    <div id="s9-spacing">
      {control}
      {footer}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <AppTooltipProvider>
    <div id="s9-error">
      <RouterProvider router={router} />
    </div>
    <div id="s9-split" style={{ display: "flex", height: 40 }}>
      <SplitDivider />
    </div>
    <div id="s9-border" style={{ width: 280 }}>
      <BorderExtras
        nodeId="none"
        sides={{ t: { width: 1 } }}
        corners={{ tl: 4 }}
        locked={false}
      />
    </div>
    <Spacing />
    <UnsavedChangesDialog open saving={false} intent="close" onSave={() => {}} onDiscard={() => {}} onCancel={() => {}} />
    <Toaster />
  </AppTooltipProvider>,
);
setTimeout(() => toast.error("บันทึกไม่สำเร็จ — ยังไม่ได้ออกจากหน้านี้"), 50);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 400)));
