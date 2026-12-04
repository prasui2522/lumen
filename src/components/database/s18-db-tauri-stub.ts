// S18 shot / test stub (NOT part of the app): a fake __TAURI_INTERNALS__ with a small DB model, installed before the
// stores load.
const col = (id: string, name: string, type: string) => ({ id, name, type, nullable: false });
const model = { version: 1, tables: [{ id: "t1", name: "posts", columns: [col("c1", "id", "uuid"), col("c2", "title", "text"), col("c3", "views", "integer")], primaryKey: ["c1"], uniques: [], foreignKeys: [] }] };
(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
  transformCallback: () => 0,
  unregisterCallback: () => {},
  metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
  invoke: async (cmd: string) => {
    if (cmd === "db_model_load") return model;
    if (cmd === "list_projects") return [];
    return null;
  },
};
export {};
