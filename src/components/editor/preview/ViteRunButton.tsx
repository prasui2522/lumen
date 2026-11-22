import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isDocumentEmpty } from "@/components/editor/node-view";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";
import {
  markHmrWritten,
  parseStartError,
  publishSidecar,
  showViteStop,
  sidecarStart,
  stopSidecarAndRefresh,
  useSidecarStatus,
} from "@/lib/preview-sidecar";
import { toastIpcError } from "@/lib/ipc-error-i18n";
import { phrase, usePhrase } from "@/lib/phrases";
import { peekLocale } from "@/lib/locale";
import { toast } from "@/lib/toast";
import { saveThenRun, viteRunNeedsSave } from "@/lib/vite-save-hint";

/**
 * PREVIEW-CODE-VIEW §2.1: รันด้วย Vite, and while running show กำลังรันด้วย Vite + [หยุด].
 * S6: a click on an unsaved (never saved, or with unsaved edits) project shows ต้องบันทึกโปรเจกต์ก่อนรัน at once,
 * with a บันทึกแล้วรัน action. No silent auto-save: only that action saves, and Vite starts only after the save
 * succeeded. A saved project starts exactly as before.
 */
export function ViteRunButton() {
  const st = useSidecarStatus();
  const announce = useEditorStore((s) => s.announce);
  const p = usePhrase();
  const needsSave = useProjectsStore((s) =>
    viteRunNeedsSave({
      savedEmpty: !s.savedDocument || isDocumentEmpty(s.savedDocument),
      openEmpty: !s.openDocument || isDocumentEmpty(s.openDocument),
      dirty: s.dirty,
    }),
  );
  const [notice, setNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const running = showViteStop(st);
  const showNotice = notice && !running;

  // Saved some other way (Ctrl+S, the บันทึก button): the notice is done; a later edit does not bring it back.
  useEffect(() => {
    if (!needsSave) {
      setNotice(false);
      setSaveFailed(false);
    }
  }, [needsSave]);

  useEffect(() => {
    if (showNotice) actionRef.current?.focus({ preventScroll: true });
  }, [showNotice]);

  const start = async () => {
    const { openId, openDocument } = useProjectsStore.getState();
    if (!openId || !openDocument) return;
    try {
      publishSidecar(await sidecarStart(openId, openDocument));
      markHmrWritten();
    } catch (e) {
      const next = parseStartError(e);
      announce(next.error ? toastIpcError(next.error) : phrase(peekLocale(), "สร้างตัวอย่างไม่ได้"));
      publishSidecar(next);
    }
  };

  const onStart = () => {
    if (needsSave) {
      setSaveFailed(false);
      setNotice(true);
      return;
    }
    setNotice(false);
    void start();
  };

  /** The only path that saves: the user clicked บันทึกแล้วรัน. */
  const onSaveAndRun = async () => {
    if (saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const started = await saveThenRun(
        () => {
          const { saveOpenProject, openName } = useProjectsStore.getState();
          return saveOpenProject({ name: openName ?? undefined });
        },
        async () => {
          announce(phrase(peekLocale(), "บันทึกแล้ว"));
          setNotice(false);
          await start();
        },
      );
      if (!started) {
        setSaveFailed(true);
        toast.error(phrase(peekLocale(), "บันทึกไม่สำเร็จ"));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-1">
      <Button
        type="button"
        size="xs"
        variant={running ? "secondary" : "outline"}
        disabled={running || saving}
        onClick={onStart}
        aria-label={p("รันด้วย Vite")}
        data-testid="vite-run"
      >
        {running ? p("กำลังรันด้วย Vite") : p("รันด้วย Vite")}
      </Button>
      {running ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => void stopSidecarAndRefresh()}
          aria-label={p("หยุด")}
          data-testid="vite-stop"
        >
          {p("หยุด")}
        </Button>
      ) : null}
      {showNotice ? (
        <span className="inline-flex items-center gap-1" data-testid="vite-run-save-notice">
          <span role="alert" className={saveFailed ? "text-[11px] text-destructive" : "text-[11px] text-muted-foreground"}>
            {saveFailed ? p("บันทึกไม่สำเร็จ") : p("ต้องบันทึกโปรเจกต์ก่อนรัน")}
          </span>
          <Button
            ref={actionRef}
            type="button"
            size="xs"
            variant="default"
            disabled={saving}
            onClick={() => void onSaveAndRun()}
            onKeyDown={(e) => {
              if (e.key === "Escape") setNotice(false);
            }}
            data-testid="vite-save-and-run"
          >
            {p("บันทึกแล้วรัน")}
          </Button>
        </span>
      ) : null}
    </span>
  );
}
