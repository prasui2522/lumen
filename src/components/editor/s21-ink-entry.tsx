// Entry of the S21 #3 real-Chromium test (NOT part of the app; nothing imports it). The A2.5 entry (real LayersPanel,
// DesignCanvas and StylePanel over `window.__DOC`) plus `initLocale()`, so `localStorage["wb.locale"]` (set by the test
// before the page loads) picks EN / TH like the app's main does.
import { initLocale } from "@/lib/locale";
import "@/components/editor/a25-browser-entry";

initLocale();
