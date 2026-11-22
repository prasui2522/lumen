import { useEffect, useRef } from "react";
import { isOverlayBlockingSave } from "@/lib/modal";
import { commitProjectTitle } from "@/lib/project-title";
import { saveShortcutAction } from "@/lib/save-shortcut";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";

/**
 * Ctrl/Cmd+S → same path as the บันทึก button. Moved out of EditorPage unchanged (S7.1) so the real-Chromium test
 * runs the very handler the app uses. `paletteOpen` and `save` are read at key time (latest closure).
 * S7.1: blocked by any open overlay EXCEPT the one marked SAVE_SHORTCUT_OK_ATTR (the รันด้วย Vite save notice).
 */
export function useSaveShortcut(opts: { paletteOpen: () => boolean; save: () => void }) {
  const ref = useRef(opts);
  ref.current = opts;
  useEffect(() => {
    // Capture phase: the inline editor stops propagation of its keydowns.
    const onKey = (e: KeyboardEvent) => {
      const titleEl = () => {
        const a = document.activeElement;
        return a instanceof HTMLInputElement && a.hasAttribute("data-project-title") ? a : null;
      };
      const state = (titleDone = false) => ({
        blocked: ref.current.paletteOpen() || isOverlayBlockingSave(),
        editing: !!useEditorStore.getState().editingNodeId,
        titleFocused: !titleDone && !!titleEl(),
        dirty: useProjectsStore.getState().dirty,
        saving: useProjectsStore.getState().loading,
      });
      let action = saveShortcutAction(e, state());
      if (action === "pass") return;
      e.preventDefault(); // never the webview/browser save dialog
      if (action === "commit") {
        // Same commit as Esc: blur runs the editor's finish → commitEdit
        // (synchronous store write), then focus returns to the canvas.
        document.querySelector<HTMLElement>("[data-editing]")?.blur();
        document
          .querySelector<HTMLElement>('[data-kbd-scope="canvas"]')
          ?.focus({ preventScroll: true });
        if (useEditorStore.getState().editingNodeId) return; // commit did not land
        action = saveShortcutAction(e, state());
      }
      if (action === "commit-title") {
        // Same rule as the field's blur (trim, empty → default), without
        // blur's unconditional save; the dirty check below decides.
        const el = titleEl();
        if (el) {
          const next = commitProjectTitle(el.value);
          useProjectsStore.getState().commitOpenTitle(next);
          useEditorStore.getState().setDocumentTitle(next);
        }
        action = saveShortcutAction(e, state(true));
      }
      if (action === "save") ref.current.save();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
