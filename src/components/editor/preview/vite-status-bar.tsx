/**
 * S6 A4 / S9: Vite sidecar status bar + crash/install banner (lazy chunk `vite-status-bar`).
 * PSS is polled only while starting/running — no timer when stopped.
 */
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";
import {
  SIDECAR_PSS_POLL_MS,
  markHmrWritten,
  parseStartError,
  publishSidecar,
  shouldPollPss,
  showViteStop,
  sidecarPhaseLabel,
  sidecarOpenLog,
  sidecarStart,
  sidecarStatus,
  stopSidecarAndRefresh,
  useSidecarStatus,
} from "@/lib/preview-sidecar";
import { phraseIpcError } from "@/lib/ipc-error-i18n";
import { useLocale } from "@/lib/locale";
import { usePhrase } from "@/lib/phrases";

export function ViteStatusBar() {
  const st = useSidecarStatus();
  const announce = useEditorStore((s) => s.announce);
  const p = usePhrase();
  const locale = useLocale();
  const label = sidecarPhaseLabel(st);
  const lastLabel = useRef(label);

  useEffect(() => {
    if (!shouldPollPss(st.state)) return;
    const id = window.setInterval(() => {
      void sidecarStatus().then(publishSidecar);
    }, SIDECAR_PSS_POLL_MS);
    return () => window.clearInterval(id);
  }, [st.state]);

  // S7: keyed on the label, so กำลังติดตั้ง… → กำลังเริ่ม… is announced too.
  useEffect(() => {
    if (lastLabel.current === label) return;
    lastLabel.current = label;
    // S9: crash/install uses role=alert on the banner — announce other states only.
    if (st.state === "error") return;
    announce(p(label));
  }, [label, st.state, announce, p]);

  const stop = () => {
    void stopSidecarAndRefresh();
  };

  const pss =
    typeof st.pssMb === "number" && Number.isFinite(st.pssMb)
      ? `${st.pssMb.toFixed(1)} MB`
      : null;

  return (
    <div
      className="flex h-7 shrink-0 items-center gap-2 border-t border-border bg-muted/40 px-2 text-[11px] text-muted-foreground"
      data-vite-status-bar
    >
      {st.state === "starting" ? <Spinner className="size-3" aria-hidden="true" role="presentation" data-testid="vite-bar-spinner" /> : null}
      <span aria-live="polite" aria-atomic="true" data-testid="vite-bar-label">
        {p(label)}
      </span>
      <span aria-live="off">{pss}</span>
      {st.state === "error" && st.error ? (
        <span className="truncate text-destructive">{phraseIpcError(locale, st.error)}</span>
      ) : null}
      {showViteStop(st) ? (
        <Button type="button" size="xs" variant="ghost" onClick={stop} data-testid="vite-bar-stop">
          {p("หยุด")}
        </Button>
      ) : null}
    </div>
  );
}

/** S7/S9 Thai banner: install errors and vite crash. */
export function ViteErrorBanner() {
  const st = useSidecarStatus();
  const p = usePhrase();
  const locale = useLocale();
  if (st.state !== "error") return null;
  const code = st.errorCode;
  const crash = !code || code === "PREVIEW_CRASH";
  const retry = crash ? p("เริ่มใหม่") : p("ลองอีกครั้ง");
  const showLog = code === "PREVIEW_INSTALL_FAILED";
  const showRetry = code !== "PREVIEW_DISK_FULL";

  const onRetry = async () => {
    const { openId, openDocument } = useProjectsStore.getState();
    if (!openId || !openDocument) return;
    try {
      publishSidecar(await sidecarStart(openId, openDocument));
      markHmrWritten();
    } catch (e) {
      publishSidecar(parseStartError(e));
    }
  };

  return (
    <div
      role="alert"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      <span className="min-w-0 truncate">
        {st.error ? phraseIpcError(locale, st.error) : p("ตัวอย่างหยุดทำงาน")}
      </span>
      <span className="flex shrink-0 gap-1">
        {showLog ? (
          <Button type="button" size="xs" variant="ghost" onClick={() => void sidecarOpenLog()}>
            {p("ดูบันทึก")}
          </Button>
        ) : null}
        {showRetry ? (
          <Button type="button" size="xs" variant="outline" onClick={() => void onRetry()}>
            {retry}
          </Button>
        ) : null}
      </span>
    </div>
  );
}
