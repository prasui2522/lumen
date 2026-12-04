// S20: move focus to the intended target before paint when an overlay closes or a route swaps,
// so <body> does not hold focus while Radix's setTimeout(0) restore (or a late canvas mount) runs.

const BRIDGE_ATTR = "data-focus-bridge";

export function focusBridge(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${BRIDGE_ATTR}]`);
}

export function isBodyFocus(el: Element | null = document.activeElement): boolean {
  return !el || el === document.body || el === document.documentElement;
}

function isBridge(el: Element | null): boolean {
  return el instanceof HTMLElement && el.hasAttribute(BRIDGE_ATTR);
}

/** Focus `target` if focus is on <body>, the bridge, or still inside `scope` (the closing overlay). */
export function focusIfLost(target: HTMLElement | null | undefined, scope?: HTMLElement | null): boolean {
  if (!target || !target.isConnected) return false;
  const active = document.activeElement;
  const lost = isBodyFocus(active) || isBridge(active) || (!!scope && scope.contains(active));
  if (!lost) return false;
  target.focus({ preventScroll: true });
  if (document.activeElement === target) holdFocusTarget(target);
  return document.activeElement === target;
}

/** Trigger that controls an overlay content node (Radix sets aria-controls / aria-labelledby). */
export function triggerForContent(content: HTMLElement | null): HTMLElement | null {
  if (!content) return null;
  // Prefer the control that opened it (aria-controls). aria-labelledby on a
  // dialog points at its title, which is inside the closing dialog.
  if (content.id) {
    const t = document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(content.id)}"]`);
    if (t && t !== content && !content.contains(t)) return t;
  }
  const labelled = content.getAttribute("aria-labelledby");
  if (labelled) {
    const t = document.getElementById(labelled);
    if (t instanceof HTMLElement && t !== content && !content.contains(t)) return t;
  }
  return null;
}

let pendingReturn: (() => HTMLElement | null) | null = null;

/** Next overlay close should return focus here (delete-table neighbour, etc.). Cleared after use. */
export function setPendingFocusReturn(fn: (() => HTMLElement | null) | null) {
  pendingReturn = fn;
}

export function takePendingFocusReturn(): HTMLElement | null {
  const fn = pendingReturn;
  pendingReturn = null;
  return fn ? fn() : null;
}

import { useLayoutEffect } from "react";

/**
 * Route pages: on unmount, if focus is inside this page or already on <body>,
 * park it on the shell bridge (still in the document). On mount, if focus is
 * on the bridge or <body>, move it to `getTarget()` when that exists.
 */
export function useRouteFocusHandoff(
  getTarget: () => HTMLElement | null,
  rootRef?: { current: HTMLElement | null },
) {
  useLayoutEffect(() => {
    const bridge = focusBridge();
    const active = document.activeElement;
    if (isBodyFocus(active) || (bridge && active === bridge)) {
      const t = getTarget();
      if (t?.isConnected) t.focus({ preventScroll: true });
    }
    return () => {
      const a = document.activeElement;
      const b = focusBridge();
      if (!b || a === b) return;
      const root = rootRef?.current ?? null;
      const leaving = isBodyFocus(a) || !root || (!!root && root.contains(a));
      if (leaving) b.focus({ preventScroll: true });
    };
  }, [getTarget, rootRef]);
}

/**
 * S20: a pointer press on a non-focusable spot (e.g. clicking outside a select,
 * whose body has pointer-events:none so the press lands on <html>) makes the
 * browser clear focus to <body> while the button is still held, after our
 * layout-effect restore already put focus on the trigger. Keep the restored
 * target "held" until the user releases the pointer or presses a key; if focus
 * is cleared to <body> with no relatedTarget in that window, put it back in the
 * same task, before paint.
 */
let heldTarget: HTMLElement | null = null;
let heldTimer = 0;
let holdInstalled = false;
/** A pointer is pressed in THIS document (a press inside an iframe is not seen here). */
let pointerDownHere = false;

function releaseHold() {
  heldTarget = null;
  if (heldTimer) {
    window.clearTimeout(heldTimer);
    heldTimer = 0;
  }
}

/** How long a restored target is protected against a pointer-down body blur. */
export const FOCUS_HOLD_MS = 1500;

/**
 * M1: never hold (or pull focus back) when focus is going to another frame or
 * window: a click into the Preview iframe or an embed, or Alt+Tab, also blurs
 * with no relatedTarget, and that is the user's choice. A press inside an
 * iframe is not seen by this document, so a body blur only counts while the
 * pointer is down HERE.
 */
function focusIsElsewhere(): boolean {
  if (!document.hasFocus()) return true;
  return document.activeElement?.tagName === "IFRAME";
}

export function holdFocusTarget(target: HTMLElement) {
  if (focusIsElsewhere()) return releaseHold();
  heldTarget = target;
  if (heldTimer) window.clearTimeout(heldTimer);
  // Safety net: never hold longer than a long press.
  heldTimer = window.setTimeout(releaseHold, FOCUS_HOLD_MS);
}

function installFocusHold() {
  if (holdInstalled || typeof document === "undefined") return;
  holdInstalled = true;
  document.addEventListener(
    "focusout",
    (e) => {
      const held = heldTarget;
      if (!held) return;
      if (e.target !== held) return;
      if (e.relatedTarget) {
        // Moving to another element: user's choice.
        releaseHold();
        return;
      }
      if (!held.isConnected || !pointerDownHere || focusIsElsewhere()) {
        releaseHold();
        return;
      }
      queueMicrotask(() => {
        if (heldTarget !== held || !held.isConnected) return;
        if (focusIsElsewhere()) return releaseHold();
        if (isBodyFocus(document.activeElement)) held.focus({ preventScroll: true });
      });
      // Same task, synchronously, in case the microtask is after paint (it is not).
      if (isBodyFocus(document.activeElement)) held.focus({ preventScroll: true });
    },
    true,
  );
  // Window capture: runs before Radix's outside-press handler closes the list.
  window.addEventListener("pointerdown", () => (pointerDownHere = true), true);
  const endPointer = () => {
    pointerDownHere = false;
    // Release after the click sequence finished.
    window.setTimeout(releaseHold, 0);
  };
  document.addEventListener("pointerup", endPointer, true);
  // Window blur (Alt+Tab, focus into another frame). Only the window's own
  // blur: element blurs do not bubble, but a capture listener would see them.
  window.addEventListener("blur", (e) => {
    if (e.target !== window) return;
    pointerDownHere = false;
    releaseHold();
  });
  document.addEventListener("mouseup", endPointer, true);
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab") releaseHold();
    },
    true,
  );
}

/**
 * Recent focus history (connected elements, oldest first). Used to find the
 * control that opened an overlay when it has no aria-controls (Radix dialogs
 * opened from a menu item that is gone by the time the dialog closes).
 */
const focusHistory: HTMLElement[] = [];
let historyInstalled = false;
function installHistory() {
  if (historyInstalled || typeof document === "undefined") return;
  historyInstalled = true;
  document.addEventListener(
    "focusin",
    (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || t === document.body) return;
      if (t.hasAttribute("data-focus-bridge")) return;
      const i = focusHistory.indexOf(t);
      if (i >= 0) focusHistory.splice(i, 1);
      focusHistory.push(t);
      if (focusHistory.length > 12) focusHistory.shift();
    },
    true,
  );
}
installHistory();
installFocusHold();

const OVERLAY_SEL =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-slot="popover-content"],[cmdk-root]';

/** Most recent focused element still connected and not inside any overlay. */
export function lastFocusOutsideOverlays(exclude?: HTMLElement | null): HTMLElement | null {
  for (let i = focusHistory.length - 1; i >= 0; i--) {
    const el = focusHistory[i];
    if (!el.isConnected) continue;
    if (exclude && (exclude === el || exclude.contains(el))) continue;
    if (el.closest(OVERLAY_SEL)) continue;
    if (el.closest("[inert],[aria-hidden=true]")) continue;
    return el;
  }
  return null;
}

/**
 * S20 flow 6: confirming "delete project" sets the dialog buttons `disabled`
 * while the delete runs. Disabling the focused button drops focus to <body>
 * while the dialog is still open (~30 ms until it closes). When a focused
 * element inside an open dialog becomes disabled, park focus on the dialog
 * content (tabIndex -1) in the mutation microtask, before paint.
 */
let disabledWatchInstalled = false;
function installDisabledWatch() {
  if (disabledWatchInstalled || typeof document === "undefined") return;
  disabledWatchInstalled = true;
  let lastFocused: HTMLElement | null = null;
  document.addEventListener(
    "focusin",
    (e) => {
      if (e.target instanceof HTMLElement && e.target !== document.body) lastFocused = e.target;
    },
    true,
  );
  new MutationObserver((muts) => {
    if (!isBodyFocus(document.activeElement)) return;
    for (const m of muts) {
      const t = m.target;
      if (!(t instanceof HTMLElement) || m.attributeName !== "disabled") continue;
      if (t !== lastFocused || !t.hasAttribute("disabled")) continue;
      const dlg = t.closest<HTMLElement>('[role="dialog"],[role="alertdialog"]');
      if (!dlg || dlg.getAttribute("data-state") === "closed") continue;
      dlg.focus({ preventScroll: true });
      return;
    }
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ["disabled"] });
}
installDisabledWatch();
