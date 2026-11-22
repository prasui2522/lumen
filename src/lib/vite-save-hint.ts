/**
 * A3 item 10: what the Vite frame shows next to the saved state. Before the first save of a project with
 * content, Vite has nothing of it to serve (blank frame), so a Thai hint replaces the frame. With unsaved
 * edits the frame stays and a small badge says so.
 */
export type ViteSaveState = "unsaved" | "dirty" | "saved";

export const VITE_UNSAVED_TITLE = "บันทึกโปรเจกต์ก่อนเพื่อดูตัวอย่างด้วย Vite";
export const VITE_UNSAVED_SUB = "ตัวอย่าง Vite ใช้เวอร์ชันที่บันทึกไว้ — กดปุ่มบันทึกหรือ Ctrl+S";
export const VITE_DIRTY_BADGE = "มีการแก้ไขที่ยังไม่บันทึก";

/** S6: รันด้วย Vite asks for a save first while the project is unsaved (never saved, or unsaved edits). */
export function viteRunNeedsSave(a: { savedEmpty: boolean; openEmpty: boolean; dirty: boolean }): boolean {
  return viteSaveState(a) !== "saved";
}

/** S6 บันทึกแล้วรัน: save first; start only when the save succeeded. Resolves whether it started. */
export async function saveThenRun(save: () => Promise<boolean>, start: () => Promise<void>): Promise<boolean> {
  if (!(await save())) return false;
  await start();
  return true;
}

export function viteSaveState(a: { savedEmpty: boolean; openEmpty: boolean; dirty: boolean }): ViteSaveState {
  if (a.savedEmpty && !a.openEmpty) return "unsaved";
  return a.dirty ? "dirty" : "saved";
}
