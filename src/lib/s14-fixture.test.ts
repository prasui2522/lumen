// S14 shared fixture + page for the Layers parity tests (bundled entry, real Tailwind CSS, EN UI).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { compile } from "@tailwindcss/node";
import type { PageDocument } from "@/schema";
import { createNode, insertNode } from "@/lib/document-ops";
import { EMPTY } from "@/lib/a25-kinds.test";

const SRC = join(import.meta.dir, "..");
export const S14_ENTRY = join(SRC, "components", "editor", "s14-layers-browser-entry.tsx");
export const S14_BODY = `<div style="display:flex;height:760px"><div id="layers" class="flex flex-col bg-sidebar text-sidebar-foreground" style="width:260px;height:760px"></div><div id="root" style="width:560px;height:760px;overflow:auto"></div></div>`;

/** Every class-like token in src/**\/*.tsx compiled with the app's index.css (same as the S8 test). */
export async function s14Css(): Promise<string> {
  const tokens = new Set<string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".tsx") || (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts"))) {
        for (const t of readFileSync(p, "utf8").split(/[\s"'`{}()<>,;]+/)) if (t && t.length < 120) tokens.add(t);
      }
    }
  };
  walk(SRC);
  const c = await compile(readFileSync(join(SRC, "index.css"), "utf8"), { base: SRC, onDependency: () => {} });
  return c.build([...tokens]) + `[aria-label="ผืนผ้าใบ"],[aria-label="Canvas"]{height:760px;overflow:auto;padding:24px}`;
}

/** page > [section s1 > (heading h1, text t1, button b1)], text t2 (locked). */
export function s14Doc(): PageDocument {
  const mk = <T extends Parameters<typeof createNode>[0]>(type: T, id: string, extra: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
    const n = createNode(type);
    return { ...n, ...extra, id, props: { ...n.props, ...props } as typeof n.props };
  };
  let d = EMPTY as PageDocument;
  d = insertNode(d, mk("section", "s1"), d.root, 0)!;
  d = insertNode(d, mk("heading", "h1", {}, { content: "Hello heading" }), "s1", 0)!;
  d = insertNode(d, mk("text", "t1", {}, { content: "Body text" }), "s1", 1)!;
  d = insertNode(d, mk("button", "b1", {}, { label: "Go" }), "s1", 2)!;
  d = insertNode(d, mk("text", "t2", { locked: true }, { content: "Locked text" }), d.root, 1)!;
  return d;
}
