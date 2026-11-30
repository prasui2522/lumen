import { describe, expect, mock, test } from "bun:test";

// S11 (FOLLOWUPS 12): a document saved without `pages` gets its home page on load (ensurePages). The id used to be
// a fresh UUID each time, so two exports of the same unchanged project differed in site.json. It is now `home`,
// the id the Rust export already uses for a page-less document.
const exported: unknown[] = [];
const stored = {
  version: 1,
  meta: { title: "P" },
  root: "r",
  nodes: { r: { id: "r", type: "page", props: { type: "page", children: [] }, style: {} } },
};
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "open_project") {
      return { id: "p1", name: "P", createdAt: "t", updatedAt: "t", document: structuredClone(stored) };
    }
    if (cmd === "export_project") {
      exported.push(structuredClone(args!.document));
      return args!.destPath;
    }
    if (cmd === "list_projects") return [];
    return null;
  },
}));
const realDialog = await import("@tauri-apps/plugin-dialog");
mock.module("@tauri-apps/plugin-dialog", () => ({ ...realDialog, save: async () => "/x/P.zip" }));
(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame ??= (cb: () => void) => setTimeout(cb, 0);

const { useProjectsStore } = await import("../stores/projects-store");
const { exportOpenProject } = await import("./export-project");
const { ensurePages, HOME_PAGE_ID, makeProjectPage } = await import("./project-pages");

describe("S11 stable home page id", () => {
  test("two exports of the same page-less project send the same page id (and the same document)", async () => {
    exported.length = 0;
    const store = useProjectsStore.getState;
    for (let i = 0; i < 2; i++) {
      store().closeOpen();
      await store().openProject("p1");
      expect((await exportOpenProject()).status).toBe("done");
    }
    store().closeOpen();
    expect(exported).toHaveLength(2);
    const [a, b] = exported as { pages: { id: string }[] }[];
    expect(a!.pages[0]!.id).toBe("home");
    expect(b!.pages[0]!.id).toBe(a!.pages[0]!.id);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  test("ensurePages: home id is the constant; existing pages keep their ids", () => {
    const doc = structuredClone(stored) as never;
    expect(HOME_PAGE_ID).toBe("home");
    expect(ensurePages(doc).pages![0]!.id).toBe(ensurePages(doc).pages![0]!.id);
    expect(ensurePages(doc).pages![0]).toEqual({ id: "home", name: "หน้าแรก", path: "/", root: "r", nodes: stored.nodes } as never);
    const page = makeProjectPage("หน้าแรก", "/");
    const withPages = { ...(structuredClone(stored) as object), pages: [page] } as never;
    expect(ensurePages(withPages).pages![0]!.id).toBe(page.id);
    // New pages still get fresh ids.
    expect(makeProjectPage("A", "/a").id).not.toBe(makeProjectPage("A", "/a").id);
  });
});
