/**
 * S21 #3 (S9d leftover (c)): the editor warning for a full-range gradient.
 *
 * Mirror of src-tauri `compiler.rs` (`rgba_of`, `css_colour`, `over`, `surface_stops`, `a13_mark`, `a13_tones`).
 * The export is NOT changed: where no single ink can reach 4.5:1 on every stop of a gradient the Rust side still
 * picks its best ink (slate / white / black in the 0.185–0.216 band) and the link text on that gradient is under
 * AA somewhere. This module only says so, in the editor. One source of truth: the shared fixture
 * `src-tauri/src/fixtures/s21/gradient-ink.json` is run through the Rust predicate (`a13_ink_fails`) and this one,
 * and both must give the same answers.
 *
 * Rule (documented): a surface — the page root, or a node with children — whose own base-style `backgroundGradient`
 * has ≥ 2 usable stops, in an `a13` project, WARNS when `a13Mark(stops).ink` is not null (the tone's link blue is
 * under 4.5:1 on the worst stop) AND that ink's own worst contrast over all stops is still under 4.5. Stops that
 * cannot be read (a token, a translucent stop over an unknown colour) give no verdict. Breakpoint / state
 * overrides are not looked at (the export ignores them here: `a13_tones` reads `n.style` / the page root's
 * resolved base style, never `styleBreakpoints` or `states`). Breakpoint and state gradients are still written as
 * CSS (paint), but they do not change the ink mark or this warning. S24: when a surface has a usable background
 * gradient only in a breakpoint or state, the lazy editor shows `GRADIENT_BASE_ONLY_NOTE` so it is clear why the
 * warning stays off. The schema has no background-image style, so there
 * is no image case: `backgroundGradient` is the only full-range background.
 *
 * Lives in the lazy `effects-panels` chunk only (no initial-bundle bytes).
 */
import { getChildren, isA13Colors, resolvedStyle, type GradientValue, type PageDocument } from "@/schema";

export type Rgb = [number, number, number];
export type Rgba = { rgb: Rgb; a: number };
export type Ink = "slate" | "white" | "black";
/** `none` = no background of its own; `unknown` = it paints but cannot be classified. */
export type Surface = { kind: "none" } | { kind: "unknown" } | { kind: "stops"; stops: Rgb[] };

export const AA = 4.5;
const DARK_LINK: Rgb = [56, 189, 248];
const LIGHT_LINK: Rgb = [3, 105, 161];
const INKS: Record<Ink, Rgb> = { slate: [15, 23, 42], white: [255, 255, 255], black: [0, 0, 0] };

export function relLuminance(rgb: Rgb): number {
  const ch = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
}

export function contrast(a: Rgb, b: Rgb): number {
  const x = relLuminance(a);
  const y = relLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const NUM = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/;
const num = (s: string): number | null => (NUM.test(s) ? Number(s) : null);
const HEX = /^[0-9a-f]+$/;

/** Rust `css_colour`: null = not understood; `"clear"` = transparent. */
function cssColour(raw: string): Rgb | "clear" | null {
  const v = raw.trim().toLowerCase();
  if (v === "" || v === "transparent" || v === "none" || v.startsWith("var(")) return "clear";
  if (v === "white") return [255, 255, 255];
  if (v === "black") return [0, 0, 0];
  if (v.startsWith("#")) {
    const h = v.slice(1);
    if (!HEX.test(h)) return null;
    const d = [...h].map((c) => parseInt(c, 16));
    let rgb: Rgb;
    let a = 255;
    if (d.length === 3 || d.length === 4) {
      rgb = [d[0] * 17, d[1] * 17, d[2] * 17];
      if (d.length === 4) a = d[3] * 17;
    } else if (d.length === 6 || d.length === 8) {
      const p = (i: number) => d[i] * 16 + d[i + 1];
      rgb = [p(0), p(2), p(4)];
      if (d.length === 8) a = p(6);
    } else return null;
    return a === 0 ? "clear" : rgb;
  }
  const open = v.startsWith("rgba(") ? 5 : v.startsWith("rgb(") ? 4 : 0;
  if (!open || !v.endsWith(")")) return null;
  const parts = v
    .slice(open, -1)
    .split(/[,/\s]/)
    .filter((x) => x !== "")
    .map(num);
  if (parts.some((p) => p === null)) return null;
  const n = parts as number[];
  if (n.length === 3) return [n[0], n[1], n[2]];
  if (n.length === 4) return n[3] === 0 ? "clear" : [n[0], n[1], n[2]];
  return null;
}

/** Rust `rgba_of`: a colour with its alpha; null = cannot be read (a token is unknown, as in Rust). */
export function rgbaOf(raw: string): Rgba | null {
  const l = raw.trim().toLowerCase();
  if (l === "" || l.startsWith("var(")) return null;
  if (l === "transparent" || l === "none") return { rgb: [0, 0, 0], a: 0 };
  let a = 1;
  if (l.startsWith("#") && l.length - 1 === 4) {
    const d = parseInt(l.slice(4), 16);
    if (Number.isNaN(d)) return null;
    a = (d * 17) / 255;
  } else if (l.startsWith("#") && l.length - 1 === 8) {
    const d = parseInt(l.slice(7), 16);
    if (Number.isNaN(d) || !/^[0-9a-f]{2}$/.test(l.slice(7))) return null;
    a = d / 255;
  } else if (!l.startsWith("#") && (l.startsWith("rgba(") || l.includes("/"))) {
    const tail = l.replace(/\)+$/, "").split(/[,/]/).pop()!.trim();
    const p = tail.endsWith("%") ? num(tail.slice(0, -1).trim()) : num(tail);
    if (p === null) return null;
    a = tail.endsWith("%") ? p / 100 : p;
  }
  const c = cssColour(l);
  if (c === null) return null;
  return { rgb: c === "clear" ? [0, 0, 0] : c, a: Math.min(1, Math.max(0, a)) };
}

/** Rust `over`: `c` painted over `under` (null = unknown). */
export function over(c: Rgba, under: Rgb | null): Rgb | null {
  if (c.a >= 1) return c.rgb;
  if (!under) return null;
  return [0, 1, 2].map((i) => c.rgb[i] * c.a + under[i] * (1 - c.a)) as Rgb;
}

/** Rust `css_color` (the structured-colour validator): hex 3/4/6/8, `transparent`, `currentColor`. */
function validStopColour(s: string | undefined): boolean {
  if (!s) return false;
  const t = s.trim().toLowerCase();
  if (t === "") return false;
  if (t === "transparent" || t === "currentcolor") return true;
  return /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(t);
}

function usableStops(g: GradientValue | undefined) {
  return (g?.stops ?? []).slice(0, 8).filter((s) => validStopColour(s.color));
}

/** Rust `surface_stops`. */
export function surfaceStops(bg: string | undefined, grad: GradientValue | undefined, under: Rgb | null): Surface {
  let own: Rgba | null = null;
  if (bg !== undefined) {
    const c = rgbaOf(bg);
    if (c === null) return { kind: "unknown" };
    if (c.a > 0) own = c;
  }
  const base = own ? over(own, under) : under;
  if (grad && usableStops(grad).length >= 2) {
    const out: Rgb[] = [];
    for (const s of usableStops(grad)) {
      const c = rgbaOf(s.color as string);
      const v = c ? over(c, base) : null;
      if (!v) return { kind: "unknown" };
      out.push(v);
    }
    return { kind: "stops", stops: out };
  }
  if (!own) return { kind: "none" };
  return base ? { kind: "stops", stops: [base] } : { kind: "unknown" };
}

/** Rust `a13_mark`: the tone, the ink (null = the tone's link already passes) and the deciding (worst) stop. */
export function a13Mark(stops: Rgb[]): { tone: "dark" | "light"; ink: Ink | null; worst: Rgb } {
  const worst = (link: Rgb) => {
    let m: [number, Rgb] = [Number.POSITIVE_INFINITY, [0, 0, 0]];
    for (const s of stops) {
      const c = contrast(link, s);
      if (c < m[0]) m = [c, s];
    }
    return m;
  };
  const wd = worst(DARK_LINK);
  const wl = worst(LIGHT_LINK);
  const dark = wd[0] > wl[0];
  const [c, s] = dark ? wd : wl;
  let ink: Ink | null;
  if (c >= AA) ink = null;
  else if (relLuminance(s) >= 0.185 && relLuminance(s) <= 0.216) ink = "black";
  else ink = minContrast(INKS.slate, stops) > minContrast(INKS.white, stops) ? "slate" : "white";
  return { tone: dark ? "dark" : "light", ink, worst: s };
}

export function minContrast(ink: Rgb, stops: Rgb[]): number {
  return stops.reduce((m, s) => Math.min(m, contrast(ink, s)), Number.POSITIVE_INFINITY);
}

/** The warning predicate for one surface's stops: the export's chosen ink still misses 4.5:1 on some stop. */
export function inkFails(stops: Rgb[]): boolean {
  if (stops.length === 0) return false;
  const { ink } = a13Mark(stops);
  return ink !== null && minContrast(INKS[ink], stops) < AA;
}

/** Fixture / test entry: `under` white as in `compile()`. */
export function gradientInkFails(bg: string | undefined, grad: GradientValue | undefined, under: Rgb | null = [255, 255, 255]): boolean {
  if (!grad || usableStops(grad).length < 2) return false;
  const s = surfaceStops(bg, grad, under);
  return s.kind === "stops" && inkFails(s.stops);
}

/**
 * Whether node `id` of an `a13` project is a surface whose gradient background gets no passing ink. Walks the
 * surfaces above it like Rust `a13_tones` (their worst stop is the `under` of the next one).
 */
export function nodeGradientInkWarns(doc: PageDocument, id: string): boolean {
  if (!isA13Colors(doc.meta)) return false;
  const target = doc.nodes[id];
  if (!target || usableStops(target.style?.backgroundGradient).length < 2) return false;
  const path: string[] = [];
  const seen = new Set<string>();
  const find = (cur: string): boolean => {
    const n = doc.nodes[cur];
    if (!n || seen.has(cur)) return false;
    seen.add(cur);
    path.push(cur);
    if (cur === id) return true;
    for (const c of getChildren(n)) if (find(c)) return true;
    path.pop();
    return false;
  };
  if (!find(doc.root)) return false;
  let under: Rgb | null = [255, 255, 255];
  for (const cur of path) {
    const n = doc.nodes[cur];
    const isRoot = cur === doc.root;
    if (!isRoot && getChildren(n).length === 0) continue; // not a surface
    const st = isRoot ? resolvedStyle(n, doc.meta) : (n.style ?? {});
    const s = surfaceStops(st.backgroundColor, st.backgroundGradient, under);
    if (s.kind === "none") continue;
    if (s.kind === "unknown") {
      under = null;
      continue;
    }
    if (cur === id) return inkFails(s.stops);
    under = a13Mark(s.stops).worst;
  }
  return false;
}


/**
 * S24: true when node `id` has no usable base `backgroundGradient` (the export's A13 ink / 4.5:1 check reads only
 * that: `style.backgroundGradient`, same early-return as `nodeGradientInkWarns`) and has a usable one in a
 * breakpoint (`styleBreakpoints`) or a state (`states`). Usable = at least two stops the checker can read.
 * A text-gradient-only override is not this case: the ink check does not look at `textGradient`.
 */
export function nodeHasOverrideOnlyBackgroundGradient(doc: PageDocument, id: string): boolean {
  const n = doc.nodes[id];
  if (!n) return false;
  if (usableStops(n.style?.backgroundGradient).length >= 2) return false;
  for (const bp of Object.values(n.styleBreakpoints ?? {})) {
    if (usableStops(bp?.backgroundGradient).length >= 2) return true;
  }
  for (const st of Object.values(n.states ?? {})) {
    if (usableStops(st?.backgroundGradient).length >= 2) return true;
  }
  return false;
}

/** The warning copy, Thai-first. It is also the key of the English phrase in `phrases.ts` (a test keeps them in step). */
export const GRADIENT_INK_WARNING = "ไล่สีนี้กว้างเกินไป ไม่มีสีอักษรใดอ่านชัด (4.5:1) ได้ทุกจุด ลิงก์อาจอ่านยาก ลองลดช่วงสีให้แคบลง";

/** S21.1: the one-line pointer under the Colour → background field while the warning is active (key of its EN phrase). */
export const GRADIENT_INK_HINT = "ไล่สีกว้างเกินไป ดูที่เอฟเฟกต์ → ไล่สี";

/** S24: muted one-line note in the lazy gradient editor when the background gradient exists only as a breakpoint
 * or state override. The export's 4.5:1 text-colour check uses the base gradient only (see above). Thai-first;
 * also the key of the English phrase in `phrases.ts`. */
export const GRADIENT_BASE_ONLY_NOTE = "ไล่สีนี้ตั้งเฉพาะขนาดจอหรือสถานะ จึงไม่ถูกตรวจสีอักษร";
