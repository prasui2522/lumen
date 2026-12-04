// S18: the S15 Style panel fixture document (copied from s15-style-browser.test.ts, so S18 tests don't import a test file).
import { EMPTY } from "@/lib/a25-kinds.test";
import { createNode, insertNode } from "@/lib/document-ops";
import type { PageDocument } from "@/schema";

export function s15Doc(): PageDocument {
  const mk = <T extends Parameters<typeof createNode>[0]>(type: T, id: string, extra: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
    const n = createNode(type);
    return { ...n, ...extra, id, style: { ...(n.style ?? {}), ...((extra.style as object) ?? {}) }, props: { ...n.props, ...props } as typeof n.props };
  };
  let d = EMPTY as PageDocument;
  d = insertNode(d, mk("section", "s1", { style: { padding: { t: 24, b: 24 }, backgroundColor: "#f5f5f5" }, styleBreakpoints: { phone: { padding: 8 } } }), d.root, 0)!;
  d = insertNode(d, mk("heading", "h1", { style: { fontSize: 40, color: "#112233", textAlign: "center" }, states: { hover: { color: "#ff0000" } } }, { content: "Hello heading", level: 2 }), "s1", 0)!;
  d = insertNode(d, mk("text", "t1", { style: { fontWeight: 700, lineHeight: 1.6 } }, { content: "Body text" }), "s1", 1)!;
  d = insertNode(d, mk("button", "b1", { style: { borderRadius: 12, backgroundColor: "#0055ff" } }, { label: "Go" }), "s1", 2)!;
  d = insertNode(d, mk("container", "c1", { style: { borderStyle: "dashed", borderWidth: 2, borderColor: "#333333", width: 240, opacity: 0.8, overflow: "hidden" } }), "s1", 3)!;
  d = insertNode(d, mk("image", "i1", { style: { borderRadius: 6 } }), "c1", 0)!;
  d = insertNode(d, mk("text", "t2", { locked: true }, { content: "Locked text" }), d.root, 1)!;
  return d;
}
