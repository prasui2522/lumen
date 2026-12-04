import { createElement, useState, type ComponentType } from "react";

/**
 * A lazily loaded named export, plus `preload()` so a chunk can be fetched
 * ahead of use (idle time) without rendering it.
 *
 * S18 (FOLLOWUPS item 9): ONE stable component type renders every state, so the
 * chunk loading never remounts the subtree (before, `lazyNamed` rendered a
 * React.lazy element first and the resolved component later; the first
 * re-render after the chunk loaded remounted it and lost its local state).
 *  - loaded: the real component, directly (no Suspense round-trip; React.lazy
 *    suspends on its first render even for a settled promise, and Suspense
 *    throttles the reveal ~300 ms, which made the first dialog open feel slow);
 *  - not loaded yet: throw the load promise, so the nearest Suspense shows its
 *    fallback until it resolves;
 *  - rejected: throw the error, so the nearest error boundary (the route's
 *    errorElement) shows its error state. The rejection is remembered, so a
 *    re-render after it throws the same error again without loading again (no
 *    throw / reload loop).
 */
export function lazyNamed<P extends object>(load: () => Promise<ComponentType<P>>) {
  let pending: Promise<{ default: ComponentType<P> }> | null = null;
  let resolved: ComponentType<P> | null = null;
  let failure: { error: unknown } | null = null;
  const preload = () =>
    (pending ??= load().then(
      (c) => {
        resolved = c;
        return { default: c };
      },
      (e: unknown) => {
        failure = { error: e };
        throw e;
      },
    ));
  function LazyNamed(props: P) {
    if (resolved) return createElement(resolved, props);
    if (failure) throw failure.error; // S18: remembered rejection -> error boundary, no reload
    throw preload();
  }
  return Object.assign(LazyNamed, { preload });
}

/** Run `fn` when the main thread is idle (WebKitGTK lacks requestIdleCallback). Returns a cancel fn. */
export function whenIdle(fn: () => void, timeout = 1500): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const id = w.requestIdleCallback(fn, { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, 300);
  return () => window.clearTimeout(id);
}

/**
 * True from the first time `on` is true, forever after. Lazy dialogs mount on
 * first open and then stay mounted, so their close animation and focus
 * restore behave exactly as when they were eager.
 */
export function useMountedOnce(on: boolean): boolean {
  const [mounted, setMounted] = useState(on);
  if (on && !mounted) setMounted(true);
  return mounted || on;
}
