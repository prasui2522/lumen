import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePhrase } from "@/lib/phrases";
import { cn } from "@/lib/utils";

// S15: static icon element, created once (React skips an identical element on re-render).
const RESET_ICON = <RotateCcw className="size-3.5" />;

type Props = {
  id: string;
  label: string;
  overridden: boolean;
  /** Locked nodes hide reset. */
  locked: boolean;
  onReset?: () => void;
  /** Reset control name. Desktop stays `คืนค่าเริ่มต้น`; a breakpoint uses `ใช้ค่าหลัก`. */
  resetLabel?: string;
  children: ReactNode;
  /** Full-width content under the row (hints, unlinked sides, presets). */
  footer?: ReactNode;
  /**
   * The control is not a labelable element (segmented cluster, unlinked
   * sides): render the caption as a plain element with id `${id}-label`
   * instead of `<label for>`; the control references it via aria-labelledby.
   */
  group?: boolean;
  /** Caption on its own line, control full width below (wide clusters). */
  stacked?: boolean;
  /** S9b: a long caption wraps to two lines instead of truncating (e.g. "Backdrop blur"). */
  wrap?: boolean;
  /** S12 (FOLLOWUPS 10): the footer starts under the caption instead of under the control, for wide footers
   * (the four unlinked spacing sides) that would truncate their captions at the panel's minimum width.
   * S18: `pl-3` (12 px = the 6 px override dot + the 6 px gap) lines the footer up with the caption TEXT, not the dot. */
  footerFlush?: boolean;
  /**
   * S18 (S12 Low 3): stack the control under the caption when the Style pane is narrow (≤ 279 px, i.e. the 256 px
   * minimum), so a long value (Font select, Link target) is not truncated. Wider panes keep the one-line row.
   * Needs `@container` on the pane (`data-kbd-pane="style"`).
   */
  stackWhenNarrow?: boolean;
};

export const fieldLabelId = (id: string) => `${id}-label`;

/** `[•] label  [control]  [↺]` — spec §1 field row. */
export function FieldRow({
  id,
  label,
  overridden,
  locked,
  onReset,
  resetLabel = "คืนค่าเริ่มต้น",
  children,
  footer,
  group,
  stacked,
  wrap,
  footerFlush,
  stackWhenNarrow,
}: Props) {
  const p = usePhrase();
  const shownLabel = p(label);
  const shownReset = p(resetLabel);
  const captionCls = cn(
    "flex shrink-0 items-center gap-1.5 text-xs",
    stacked ? "min-w-0 flex-1" : "w-[88px]",
    // S18: narrow pane — the caption takes the first line (reset at its end), the control the next one
    !stacked && stackWhenNarrow && "@max-[279px]:min-h-6 @max-[279px]:w-auto @max-[279px]:min-w-0 @max-[279px]:flex-1",
    overridden ? "font-medium text-foreground" : "text-muted-foreground",
  );
  const caption = (
    <>
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          overridden ? "bg-primary" : "bg-transparent",
        )}
      />
      <span className={wrap ? "line-clamp-2 leading-tight break-words" : "truncate"}>{shownLabel}</span>
    </>
  );
  const captionEl = group ? (
    <span id={fieldLabelId(id)} className={captionCls}>
      {caption}
    </span>
  ) : (
    <label id={fieldLabelId(id)} htmlFor={id} className={captionCls}>
      {caption}
    </label>
  );
  const reset = (
    <div className="flex w-6 shrink-0 justify-center">
      {overridden && onReset && !locked ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`${shownReset}: ${shownLabel}`}
              onClick={onReset}
            >
              {RESET_ICON}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{shownReset}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );

  if (stacked) {
    return (
      <div className="space-y-1">
        <div className="flex min-h-6 items-center gap-2">
          {captionEl}
          {reset}
        </div>
        <div className="flex min-w-0 items-center gap-1">{children}</div>
        {footer ? <div>{footer}</div> : null}
      </div>
    );
  }

  // S18 stackWhenNarrow: same DOM in both layouts (only classes change), so the control keeps its state when the pane
  // is resized; at ≤ 279 px the control wraps to its own full-width line (order-last), the reset stays by the caption.
  return (
    <div className="space-y-1">
      <div className={cn("flex min-h-7 items-center gap-2", stackWhenNarrow && "flex-wrap @max-[279px]:gap-y-1")}>
        {captionEl}
        <div
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1",
            stackWhenNarrow && "@max-[279px]:order-last @max-[279px]:basis-full",
          )}
        >
          {children}
        </div>
        {reset}
      </div>
      {footer ? <div className={footerFlush ? "pl-3 pr-8" : "pl-[96px] pr-8"}>{footer}</div> : null}
    </div>
  );
}

export const mutedCls = (overridden: boolean) =>
  overridden ? "" : "text-muted-foreground";
