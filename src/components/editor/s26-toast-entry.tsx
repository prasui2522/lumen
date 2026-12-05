// Entry of the S26 real-Chromium toast test (s26-toast-shots.test.ts). Bundled by `bun build` inside the test and NOT
// part of the app. The test hands in the Rust/IPC message as window.__MSG and the language through
// localStorage["wb.locale"]; the entry shows it exactly the way the app's error sites do: toast.error(toastIpcError(msg)).
import { createRoot } from "react-dom/client";
import { initLocale } from "@/lib/locale";
import { toast } from "@/lib/toast";
import { toastIpcError } from "@/lib/ipc-error-i18n";
import { Toaster } from "@/components/ui/sonner";

declare global {
  interface Window {
    __MSG: string;
    __ready?: boolean;
  }
}

initLocale();
createRoot(document.getElementById("root")!).render(<Toaster />);
setTimeout(() => toast.error(toastIpcError(window.__MSG)), 50);
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => (window.__ready = true), 500)));
