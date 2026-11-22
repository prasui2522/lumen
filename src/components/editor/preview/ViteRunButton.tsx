import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { isDocumentEmpty } from "@/components/editor/node-view";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";
import {
  markHmrWritten,
  parseStartError,
  publishSidecar,
  showViteStop,
  sidecarPhaseLabel,
  sidecarStart,
  startingStatus,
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
 * S7: the notice is a callout under the button (normal text, Thai line height, Esc hint); while starting the
 * button shows a spinner with กำลังติดตั้ง… (cold install) then กำลังเริ่ม…, and [หยุด] cancels either phase.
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
  const active = showViteStop(st);
  const starting = st.state === "starting";
  const showNotice = notice && !active;

  // Saved some other way (Ctrl+S, the บันทึก button): the notice is done; a later edit does not bring it back.
  useEffect(() => {
    if (!needsSave) {
      setNotice(false);
      setSaveFailed(false);
    }
  }, [needsSave]);

  const start = async () => {
    const { openId, openDocument } = useProjectsStore.getState();
    if (!openId || !openDocument) return;
    // S7: spinner + [หยุด] right away; the status poll then shows กำลังติดตั้ง… while a cold install runs.
    publishSidecar(startingStatus());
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

  const runLabel = starting ? p(sidecarPhaseLabel(st)) : active ? p("กำลังรันด้วย Vite") : p("รันด้วย Vite");

  return (
    <span className="inline-flex items-center gap-1">
      <Popover
        open={showNotice}
        onOpenChange={(open) => {
          if (!open) setNotice(false);
        }}
      >
        <PopoverAnchor asChild>
          <Button
            type="button"
            size="xs"
            variant={active ? "secondary" : "outline"}
            disabled={active || saving}
            onClick={onStart}
            aria-label={p("รันด้วย Vite")}
            aria-busy={starting || undefined}
            data-testid="vite-run"
          >
            {starting ? <Spinner aria-hidden="true" role="presentation" data-testid="vite-run-spinner" /> : null}
            <span data-testid="vite-run-label">{runLabel}</span>
          </Button>
        </PopoverAnchor>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={6}
          className="w-auto max-w-80 gap-2 p-3"
          data-testid="vite-run-save-notice"
          // S7.1: Ctrl/Cmd+S saves while this notice is open (it asks for a save); any other overlay still
          // blocks it. Marker = SAVE_SHORTCUT_OK_ATTR in lib/modal (s7-vite-run.test pins the two together).
          data-wb-save-shortcut-ok=""
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            actionRef.current?.focus({ preventScroll: true });
          }}
        >
          <p
            role="alert"
            data-testid="vite-run-save-message"
            className={saveFailed ? "text-sm leading-relaxed text-destructive" : "text-sm leading-relaxed text-popover-foreground"}
          >
            {saveFailed ? p("บันทึกไม่สำเร็จ") : p("ต้องบันทึกโปรเจกต์ก่อนรัน")}
          </p>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs leading-relaxed text-muted-foreground" data-testid="vite-run-esc-hint">
              {p("Esc เพื่อปิด")}
            </span>
            <Button
              ref={actionRef}
              type="button"
              size="sm"
              variant="default"
              className="wb-cta-focus"
              disabled={saving}
              onClick={() => void onSaveAndRun()}
              data-testid="vite-save-and-run"
            >
              {p("บันทึกแล้วรัน")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {active ? (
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
    </span>
  );
}
