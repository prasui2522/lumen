// Entry of the S18 lazyNamed real-Chromium test (NOT part of the app). One `lazyNamed` component whose module resolves
// or rejects on demand (window.__s18.resolve() / reject()); Suspense + an error boundary, like the app's route
// errorElement. The lazy component reports its MOUNTS and UNMOUNTS (effect), so a remount after the chunk loads shows;
// the loader counts its calls (window.__s18.loads).
import { Component, Suspense, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { lazyNamed } from "@/lib/lazy";

type S18 = {
  loads: number;
  mounts: number;
  unmounts: number;
  resolve: () => void;
  reject: () => void;
  rerender: () => void;
  /** Second lazy component: preloaded (and resolved) BEFORE it is mounted. */
  preload2: () => Promise<unknown>;
  mount2: () => void;
  fallback2Seen: boolean;
};
const w = window as unknown as { __s18: S18 };
let resolveLoad!: () => void;
let rejectLoad!: (e: unknown) => void;

function Inner() {
  const [n, setN] = useState(0);
  useEffect(() => {
    w.__s18.mounts++;
    return () => {
      w.__s18.unmounts++;
    };
  }, []);
  return (
    <button id="inner" onClick={() => setN(n + 1)}>
      inner {n}
    </button>
  );
}
const Lazy = lazyNamed<{ tag?: string }>(
  () =>
    new Promise((res, rej) => {
      w.__s18.loads++;
      resolveLoad = () => res(Inner);
      rejectLoad = rej;
    }),
);

function Second() {
  return <p id="second">second</p>;
}
const Lazy2 = lazyNamed<Record<string, never>>(() => Promise.resolve(Second));
function Fallback2() {
  w.__s18.fallback2Seen = true;
  return <p id="fallback2">loading 2</p>;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean; message: string }> {
  state = { failed: false, message: "" };
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, message: String((error as Error)?.message ?? error) };
  }
  render() {
    if (this.state.failed) return <p role="alert" id="boundary">error: {this.state.message}</p>;
    return this.props.children;
  }
}

function Host() {
  const [tick, setTick] = useState(0);
  const [two, setTwo] = useState(false);
  w.__s18.rerender = () => setTick((t) => t + 1);
  w.__s18.mount2 = () => setTwo(true);
  return (
    <div data-tick={tick}>
      <Boundary>
        <Suspense fallback={<p id="fallback">loading</p>}>
          <Lazy tag={`t${tick}`} />
        </Suspense>
        <Suspense fallback={<Fallback2 />}>{two ? <Lazy2 /> : null}</Suspense>
      </Boundary>
    </div>
  );
}

w.__s18 = { loads: 0, mounts: 0, unmounts: 0, resolve: () => resolveLoad(), reject: () => rejectLoad(new Error("chunk failed")), rerender: () => {}, preload2: () => Lazy2.preload(), mount2: () => {}, fallback2Seen: false };
createRoot(document.getElementById("root")!).render(<Host />);
