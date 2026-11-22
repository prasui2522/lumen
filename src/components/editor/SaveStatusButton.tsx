import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "@/lib/messages";

/**
 * The top bar's save control: บันทึก (dirty) · กำลังบันทึก… · บันทึกแล้ว. Moved out of EditorTopBar unchanged (S7.1)
 * so the real-Chromium Ctrl/Cmd+S test reads the very control the header shows.
 */
export function SaveStatusButton({ dirty, saving, onSave }: { dirty: boolean; saving?: boolean; onSave: () => void }) {
  const t = useT();
  // `saving` is the store-wide busy flag (also true while opening); only a
  // save of dirty edits shows the saving state.
  const isSaving = !!saving && dirty;
  return isSaving ? (
    <Button type="button" variant="default" size="sm" disabled aria-busy>
      <Spinner className="size-4" aria-hidden data-icon="inline-start" />
      {t("saving")}
    </Button>
  ) : dirty ? (
    <Button type="button" variant="default" size="sm" disabled={saving} onClick={onSave}>
      <span
        className="size-1.5 shrink-0 rounded-full bg-primary-foreground"
        aria-hidden
        data-icon="inline-start"
      />
      {t("save")}
    </Button>
  ) : (
    <Button type="button" variant="ghost" size="sm" disabled>
      <Check className="size-4" data-icon="inline-start" />
      {t("saved")}
    </Button>
  );
}
