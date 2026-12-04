// S20 focus-probe stub (NOT part of the app): fake __TAURI_INTERNALS__ for the project list, the editor and Database mode.
const col = (id: string, name: string, type: string) => ({ id, name, type, nullable: false });
const table = (id: string, name: string) => ({
  id,
  name,
  columns: [col(id + "-c1", "id", "uuid")],
  primaryKey: [id + "-c1"],
  uniques: [],
  foreignKeys: [],
});
const model = { version: 1, tables: [table("t1", "posts"), table("t2", "users")] };
const doc = {
  version: 1,
  meta: { title: "S20" },
  root: "r",
  nodes: {
    r: { id: "r", type: "page", props: { type: "page", children: ["b1"] }, style: {} },
    b1: { id: "b1", type: "button", props: { type: "button", label: "Go", href: "/" }, style: {} },
  },
  pages: [
    { id: "home", name: "หน้าแรก", path: "/", root: "r", nodes: {
      r: { id: "r", type: "page", props: { type: "page", children: ["b1"] }, style: {} },
      b1: { id: "b1", type: "button", props: { type: "button", label: "Go", href: "/" }, style: {} },
    } },
    { id: "about", name: "About", path: "/about", root: "r2", nodes: {
      r2: { id: "r2", type: "page", props: { type: "page", children: [] }, style: {} },
    } },
  ],
};
const projects = [
  { id: "p1", name: "Alpha", updatedAt: "2026-12-01T00:00:00Z" },
  { id: "p2", name: "Beta", updatedAt: "2026-12-02T00:00:00Z" },
  { id: "p3", name: "Gamma", updatedAt: "2026-12-03T00:00:00Z" },
];
// By default delete_project leaves the list as it is (flow 6: the card stays).
// window.__s20DeleteRemoves = true makes it really remove the project (flow 6b).
const w = window as unknown as { __s20DeleteRemoves?: boolean };
(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
  transformCallback: () => 0,
  unregisterCallback: () => {},
  metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
  invoke: async (cmd: string, args?: { id?: string }) => {
    if (cmd === "list_projects") return projects.slice();
    if (cmd === "open_project") {
      return { id: "p1", name: "Alpha", createdAt: "t", updatedAt: "t", document: doc };
    }
    if (cmd === "delete_project") {
      const i = projects.findIndex((p) => p.id === args?.id);
      if (w.__s20DeleteRemoves && i >= 0) projects.splice(i, 1);
      return null;
    }
    if (cmd === "db_model_load") return structuredClone(model);
    if (cmd === "db_model_save") return null;
    return null;
  },
};
export {};
