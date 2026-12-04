// Entry of the S18 Database header browser test / shots (NOT part of the app): the real DatabaseMode with a stubbed
// Tauri model (2 tables? one table "posts", PK = id).
import "@/components/database/s18-db-tauri-stub";
import { createRoot } from "react-dom/client";
import { DatabaseMode } from "@/components/database/DatabaseMode";
import { AppTooltipProvider } from "@/components/ui/tooltip";
import { initLocale } from "@/lib/locale";
import { useProjectsStore } from "@/stores/projects-store";

initLocale();
useProjectsStore.setState({ openId: "p-s18" });
createRoot(document.getElementById("root")!).render(
  <div style={{ display: "flex", height: "760px" }}>
    <AppTooltipProvider>
      <DatabaseMode />
    </AppTooltipProvider>
  </div>,
);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => ((window as unknown as { __ready: boolean }).__ready = true), 300)));
