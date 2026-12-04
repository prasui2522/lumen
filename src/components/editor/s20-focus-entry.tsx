// S20 focus-probe entry (NOT part of the app). Memory router over the real ProjectListPage and EditorPage.
import "./s20-focus-tauri-stub";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { initLocale } from "@/lib/locale";
import { ProjectListPage } from "@/pages/ProjectListPage";
import { EditorPage } from "@/pages/EditorPage";
import { AppTooltipProvider } from "@/components/ui/tooltip";

initLocale();

const router = createMemoryRouter(
  [
    { path: "/", element: <ProjectListPage /> },
    { path: "/editor/:projectId", element: <EditorPage /> },
  ],
  { initialEntries: ["/"] },
);

createRoot(document.getElementById("root")!).render(
  <AppTooltipProvider>
    <RouterProvider router={router} />
    <div
      data-focus-bridge=""
      tabIndex={-1}
      style={{ position: "fixed", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0, 0, 0, 0)", whiteSpace: "nowrap", border: 0 }}
    />
  </AppTooltipProvider>,
);

requestAnimationFrame(() =>
  requestAnimationFrame(() =>
    setTimeout(() => {
      (window as unknown as { __ready: boolean }).__ready = true;
    }, 400),
  ),
);
