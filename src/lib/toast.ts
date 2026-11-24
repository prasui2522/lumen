import { toast as sonner } from "sonner";
import { peekLocale } from "@/lib/locale";
import { phrase } from "@/lib/phrases";

/**
 * App toasts (UI-REFRESH S7). Same three calls as before; durations live here
 * so every caller matches: success/info 4 s, error 7 s. The Toaster
 * (bottom-right, 3 visible, close button "ปิดการแจ้งเตือน") is mounted once
 * in App. Manual save success does NOT toast — the save button is the feedback.
 * S9: every message goes through phrase() in the current UI language, so a Thai literal follows the language
 * (strings with no EN entry, e.g. an IPC error text or an already-translated message, pass through unchanged).
 */
const OK_MS = 4000;
const ERROR_MS = 7000;

export const toast = {
  success(message: string) {
    sonner.success(phrase(peekLocale(), message), { duration: OK_MS });
  },
  info(message: string) {
    sonner.info(phrase(peekLocale(), message), { duration: OK_MS });
  },
  error(message: string) {
    sonner.error(phrase(peekLocale(), message), { duration: ERROR_MS });
  },
  /** S9b: neutral toast (no icon) with an optional second line; both follow the UI language like the others. */
  message(message: string, description?: string) {
    const locale = peekLocale();
    sonner.message(phrase(locale, message), {
      description: description === undefined ? undefined : phrase(locale, description),
      duration: OK_MS,
    });
  },
};
