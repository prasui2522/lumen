import * as React from "react";
import { focusBridge, focusIfLost, isBodyFocus, takePendingFocusReturn, triggerForContent, lastFocusOutsideOverlays } from "@/lib/focus-return";

/**
 * S20: inside overlay content. When the content's data-state becomes "closed"
 * (Presence keeps the node until the exit animation ends) or when it unmounts,
 * move focus to the opener in a layout effect / mutation microtask, before paint.
 * Skips if focus already went to some other connected element.
 */
export function FocusReturnOnClose({
  getTarget,
}: {
  /** Custom target (e.g. neighbour row after delete). Falls back to the overlay trigger. */
  getTarget?: (content: HTMLElement | null) => HTMLElement | null;
}) {
  const mark = React.useRef<HTMLSpanElement>(null);
  const opener = React.useRef<HTMLElement | null>(null);

  React.useLayoutEffect(() => {
    const content = mark.current?.parentElement ?? null;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !isBodyFocus(active) && content && !content.contains(active)) {
      opener.current = active;
    } else {
      opener.current = triggerForContent(content);
    }

    const restore = () => {
      const scope = mark.current?.parentElement ?? content;
      const custom = getTarget?.(scope) ?? takePendingFocusReturn();
      const candidates = [custom, opener.current, triggerForContent(scope), lastFocusOutsideOverlays(scope), focusBridge()];
      const scopeNow = mark.current?.parentElement ?? null;
      for (const c of candidates) {
        if (!c || !c.isConnected) continue;
        if (scopeNow && scopeNow.contains(c) && scopeNow.getAttribute("data-state") === "closed") continue;
        if (focusIfLost(c, scope)) break;
        if (!isBodyFocus(document.activeElement) && document.activeElement !== focusBridge()) break;
      }
    };

    const obs = new MutationObserver(() => {
      const scope = mark.current?.parentElement;
      if (scope?.getAttribute("data-state") === "closed") restore();
    });
    if (content) obs.observe(content, { attributes: true, attributeFilter: ["data-state"] });

    return () => {
      obs.disconnect();
      restore();
    };
  }, [getTarget]);

  return <span ref={mark} hidden />;
}
