import {
  memo,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlignJustify,
  AppWindow,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  CircleUser,
  Columns2,
  Gauge,
  GripHorizontal,
  IdCard,
  Inbox,
  Info,
  Keyboard,
  List,
  ListOrdered,
  Table2,
  Star,
  GalleryHorizontal,
  BarChart3,
  CalendarDays,
  MapPin,
  LoaderCircle,
  Menu,
  MessageCircle,
  MessageSquare,
  PanelBottom,
  PanelRight,
  PanelTop,
  Ratio,
  RectangleEllipsis,
  RectangleHorizontal,
  ScrollText,
  Slash,
  SlidersHorizontal,
  SquareDashed,
  SquareMenu,
  Tag,
  TextCursor,
  ToggleRight,
  TriangleAlert,
  Box,
  File,
  FormInput,
  Heading,
  Image,
  Link2,
  Lock,
  Minus,
  MousePointerClick,
  Square,
  TextCursorInput,
  ToggleLeft,
  SquareCheck,
  Type,
  UnfoldVertical,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { ElementPalette } from "@/components/editor/ElementPalette";
import { PagesPanel } from "@/components/editor/PagesPanel";
import { findParent, flattenLayers, toggleNodeLocked } from "@/lib/document-ops";
import { useDisplayLayerLabel } from "@/lib/layer-display";
import { useKindLabel } from "@/lib/kind-label";
import { usePhrase } from "@/lib/phrases";
import { useT } from "@/lib/messages";
import { getChildren, isLocked } from "@/schema";
import {
  canDeleteNode,
  canEditText,
  canInsertTemplate,
  canMoveNode,
  deleteNodeAction,
  editTextAction,
  insertTemplate,
  moveNodeAction,
} from "@/lib/node-actions";
import type { NodeType } from "@/schema";
import { focusInsertedLayer } from "@/lib/layer-focus";
import { useEditorStore } from "@/stores/editor-store";
import { useProjectsStore } from "@/stores/projects-store";

const ICONS: Record<NodeType, typeof File> = {
  page: File,
  section: Square,
  container: Box,
  heading: Heading,
  text: Type,
  image: Image,
  button: MousePointerClick,
  link: Link2,
  spacer: UnfoldVertical,
  input: TextCursorInput,
  switch: ToggleLeft,
  checkbox: SquareCheck,
  textarea: AlignJustify,
  kbd: Keyboard,
  avatar: CircleUser,
  progress: Gauge,
  slider: SlidersHorizontal,
  empty: Inbox,
  item: List,
  marker: MapPin,
  bubble: MessageSquare,
  message: MessageCircle,
  select: ChevronDown,
  radio: CircleDot,
  toggle: ToggleRight,
  toggleGroup: Columns2,
  tabs: PanelTop,
  inputGroup: TextCursor,
  inputOtp: RectangleEllipsis,
  accordion: ChevronsUpDown,
  collapsible: ChevronsDownUp,
  breadcrumb: Slash,
  pagination: ListOrdered,
  navigationMenu: Menu,
  menubar: SquareMenu,
  dropdownMenu: ChevronDown,
  dialog: AppWindow,
  alertDialog: TriangleAlert,
  sheet: PanelRight,
  drawer: PanelBottom,
  popover: MessageSquare,
  tooltip: Info,
  hoverCard: IdCard,
  // Phase 11 A2.1 stand-ins; the real tiles are A2.5.
  card: RectangleHorizontal,
  alert: TriangleAlert,
  badge: Tag,
  separator: Minus,
  skeleton: SquareDashed,
  spinner: LoaderCircle,
  aspectRatio: Ratio,
  scrollArea: ScrollText,
  buttonGroup: GripHorizontal,
  // Phase 11 A3.3
  field: FormInput,
  // Phase 11 A4.1
  list: ListOrdered,
  // Phase 11 A4.2
  table: Table2,
  // Phase 11 A4.5
  icon: Star,
  // Phase 11 A5.1
  carousel: GalleryHorizontal,
  chart: BarChart3,
  calendar: CalendarDays,
  command: Search,
  contextMenu: Menu,
  resizable: Columns2,
  toast: MessageSquare,
};

const INDENT = 12;
/** Depth guide: 1 px line per ancestor level, centred under the parent icon. */
const GUIDE = "repeating-linear-gradient(to right, var(--sidebar-border) 0 1px, transparent 1px 12px)";

/**
 * แก้ไขข้อความ is deferred until the menu has closed: the inline editor focuses
 * itself on mount, and the modal menu's focus trap would otherwise pull focus
 * back and drop it on <body> when it unmounts.
 */
let pendingEdit: string | null = null;

/** After any menu action, focus goes back into the layers scope (selected row). */
function refocusLayers(e: Event) {
  e.preventDefault();
  requestAnimationFrame(() => {
    if (pendingEdit) {
      const id = pendingEdit;
      pendingEdit = null;
      if (editTextAction(id)) return; // editor mounts and takes focus (same as Enter)
    }
    if (useEditorStore.getState().editingNodeId) return; // inline editor owns focus
    const sel = useEditorStore.getState().selectedNodeId;
    const row = sel
      ? document.querySelector<HTMLElement>(`[data-layer-row][data-layer-id="${CSS.escape(sel)}"]`)
      : null;
    (row ?? document.querySelector<HTMLElement>('[data-kbd-scope="layers"]'))?.focus({
      preventScroll: true,
    });
  });
}

/**
 * Rendered as a child of the shared ContextMenuContent, which mounts children only
 * while open — so the list pays nothing (no store subscription, no can* checks) when closed.
 */
function LayerMenuItems({ id }: { id: string }) {
  const doc = useProjectsStore((s) => s.openDocument);
  const updateOpenDocument = useProjectsStore((s) => s.updateOpenDocument);
  const p = usePhrase();
  if (!doc) return null;
  const node = doc.nodes[id];
  const locked = !!node && isLocked(node);
  // Locked page: children's lock is frozen too; the page row stays usable.
  const rootNode = doc.nodes[doc.root];
  const lockFrozen = id !== doc.root && !!rootNode && isLocked(rootNode);
  const scope = () => document.querySelector<HTMLElement>('[data-kbd-scope="layers"]');
  return (
    <>
      <ContextMenuItem disabled={!canEditText(doc, id)} onSelect={() => {
          pendingEdit = id;
        }}>
        {p("แก้ไขข้อความ")}
        <ContextMenuShortcut>Enter</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={lockFrozen}
        onSelect={() => {
          const next = toggleNodeLocked(doc, id);
          if (next) updateOpenDocument(next);
        }}
      >
        {locked ? p("ปลดล็อก") : p("ล็อก")}
      </ContextMenuItem>
      <ContextMenuItem disabled={!canMoveNode(doc, id, -1)} onSelect={() => moveNodeAction(id, -1)}>
        {p("เลื่อนขึ้น")}
      </ContextMenuItem>
      <ContextMenuItem disabled={!canMoveNode(doc, id, 1)} onSelect={() => moveNodeAction(id, 1)}>
        {p("เลื่อนลง")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        variant="destructive"
        disabled={!canDeleteNode(doc, id)}
        onSelect={() => deleteNodeAction(id, scope())}
      >
        {p("ลบ")}
        <ContextMenuShortcut>Delete</ContextMenuShortcut>
      </ContextMenuItem>
    </>
  );
}

type LayerRowProps = {
  id: string;
  type: NodeType;
  label: string;
  depth: number;
  locked: boolean;
  selected: boolean;
  /** Roving tabindex entry (the one Tab stop). */
  entry: boolean;
  /** The shared context menu is open for this row. */
  menuOpen: boolean;
};

/**
 * S14: one memoised row. Props are primitives only (no callbacks, no objects), so a row re-renders only when its
 * own node's label/type/depth/lock, its selection, entry or menu state changes — or the UI locale (hooks below).
 * Click / context menu / keys are delegated to the list. The markup is byte-identical to the pre-S14 row, which
 * got `select-none`, `data-state`, `data-slot` and `-webkit-touch-callout` from its own Radix ContextMenuTrigger.
 */
const LayerRow = memo(function LayerRow({ id, type, label, depth, locked, selected, entry, menuOpen }: LayerRowProps) {
  const showLabel = useDisplayLayerLabel();
  const kindOf = useKindLabel();
  const p = usePhrase();
  const Icon = ICONS[type] ?? Square;
  // FOLLOWUPS item 1 (S8): a locked row dims its CONTENT only. Opacity on the row itself also dimmed
  // its focus ring (~2.37:1); the ring and the selected bar stay at full strength.
  const dim = locked ? "opacity-60" : undefined;
  return (
    <button
      type="button"
      data-layer-row
      data-layer-id={id}
      role="option"
      aria-selected={selected}
      tabIndex={entry ? 0 : -1}
      data-locked={locked || undefined}
      className={
        "select-none " +
        cn(
          "relative flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none hover:bg-sidebar-accent/60 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring",
          selected &&
            "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_2px_0_0_var(--sidebar-primary)] hover:bg-sidebar-accent",
        )
      }
      title={kindOf(type)}
      data-state={menuOpen ? "open" : "closed"}
      data-slot="context-menu-trigger"
      style={{ WebkitTouchCallout: "none", paddingLeft: 8 + depth * INDENT }}
    >
      {depth > 0 ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0"
          style={{ left: 15, width: depth * INDENT, backgroundImage: GUIDE }}
        />
      ) : null}
      <Icon className={cn("size-3.5 shrink-0 text-muted-foreground", dim)} />
      <span className={cn("truncate", dim)}>{showLabel(label, type)}</span>
      {locked ? (
        <>
          <Lock aria-hidden className={cn("ml-auto size-3 shrink-0 text-muted-foreground", dim)} />
          <span className="sr-only">{p("(ล็อก)")}</span>
        </>
      ) : null}
    </button>
  );
});

/** Touch / pen long-press that opens the row menu (Radix's per-row trigger used 700 ms too). */
const LONG_PRESS_MS = 700;
/** Finger travel that turns a long-press into a scroll / drag (cancels it). */
const LONG_PRESS_SLOP_PX = 8;
/** A native long-press `contextmenu` arriving this soon after our long-press opened the menu is the same gesture. */
const LONG_PRESS_DEDUPE_MS = 1000;

/** The layer row element an event came from (delegation), or null for the list's empty area / Empty block. */
function rowOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>("[data-layer-row]") : null;
}

export function LayersPanel() {
  const openDocument = useProjectsStore((s) => s.openDocument);
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId);
  const focusLayerId = useEditorStore((s) => s.focusLayerId);
  const setSelectedNodeId = useEditorStore((s) => s.setSelectedNodeId);
  const t = useT();
  const p = usePhrase();
  // S14: ONE context menu for the whole list (was one Radix ContextMenu per row). `menuId` = the row it was
  // opened for (kept after close so the closing animation still shows that row's items).
  const [menuId, setMenuId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLSpanElement>(null);

  const rows = openDocument ? flattenLayers(openDocument) : [];
  // A saved page always has the page row, so an empty `rows` list never happens.
  const root = openDocument?.nodes[openDocument.root];
  const pageHasChildren = !!root && getChildren(root).length > 0;
  const listRef = useRef<HTMLDivElement>(null);
  // Roving tabindex (§7 #12, PM-approved): ONE Tab stop — the selected row,
  // or the first row when nothing (visible) is selected.
  const entryId = rows.some((r) => r.id === selectedNodeId) ? selectedNodeId : (rows[0]?.id ?? null);

  const rowEl = (id: string) =>
    listRef.current?.querySelector<HTMLElement>(`[data-layer-row][data-layer-id="${CSS.escape(id)}"]`) ??
    null;

  // Template insert: focus the new row even when focus was outside the list
  // (palette menu, command palette, empty-page แนะนำ). Selection is already set.
  useEffect(() => {
    if (!focusLayerId) return;
    return focusInsertedLayer(focusLayerId);
  }, [focusLayerId]);

  // Focus follows selection while focus is on a layer row (window-level Esc,
  // context-menu actions, undo…). Never steals focus from elsewhere.
  useEffect(() => {
    const a = document.activeElement;
    if (!selectedNodeId || !(a instanceof HTMLElement) || a.dataset.layerRow === undefined) return;
    if (!listRef.current?.contains(a) || a.dataset.layerId === selectedNodeId) return;
    rowEl(selectedNodeId)?.focus({ preventScroll: false });
  }, [selectedNodeId]);

  /**
   * Row navigation (focus + selection move together): ↑/↓ = previous/next row
   * in tree order, Home/End = first/last, ← = parent (the tree has no
   * collapse). preventDefault makes DesignCanvas's window handler skip these
   * keys (it ignores defaultPrevented events), so the canvas's own ↑/↓
   * sibling navigation is unchanged when focus is on the canvas.
   */
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // Menu key / Shift+F10 on a row → open at the row (not every platform fires contextmenu).
    const menuRow = rowOf(e.target);
    if (menuRow && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
      e.preventDefault();
      openAtRow(menuRow);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const t = e.target as HTMLElement;
    if (t.dataset.layerRow === undefined || !openDocument) return;
    const i = rows.findIndex((r) => r.id === t.dataset.layerId);
    if (i < 0) return;
    let next: string | null | undefined;
    if (e.key === "ArrowUp") next = rows[i - 1]?.id;
    else if (e.key === "ArrowDown") next = rows[i + 1]?.id;
    else if (e.key === "Home") next = rows[0]?.id;
    else if (e.key === "End") next = rows[rows.length - 1]?.id;
    else if (e.key === "ArrowLeft") next = findParent(openDocument, rows[i].id)?.parentId;
    else return;
    e.preventDefault();
    if (!next) return; // edge: stay put
    setSelectedNodeId(next);
    rowEl(next)?.focus();
  };

  const openAtRow = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: r.left + 24,
        clientY: r.bottom - 2,
      }),
    );
  };

  const onListClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const id = rowOf(e.target)?.dataset.layerId;
    if (id) setSelectedNodeId(id);
  };

  /**
   * Open the shared menu for `row`: select it first, then send the shared (hidden) trigger a contextmenu event at
   * (x, y) — or at the row when that point is outside it ((0,0) from some keyboards). Radix anchors the menu at the
   * point of the contextmenu event its trigger receives.
   */
  const openMenuFor = (row: HTMLElement, x: number, y: number) => {
    const id = row.dataset.layerId;
    if (!id) return;
    setSelectedNodeId(id); // right-click selects first
    const r = row.getBoundingClientRect();
    const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    setMenuId(id);
    menuTriggerRef.current?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: inside ? x : r.left + 24,
        clientY: inside ? y : r.bottom - 2,
      }),
    );
  };

  // S14.1: ONE delegated touch / pen long-press for the list (was Radix's timer on every row's trigger).
  const longPress = useRef<{ timer: number; x: number; y: number } | null>(null);
  /** When our long-press last opened the menu (dedupes the platform's own long-press contextmenu). */
  const longPressOpenedAt = useRef(0);
  const cancelLongPress = () => {
    if (longPress.current) window.clearTimeout(longPress.current.timer);
    longPress.current = null;
  };
  useEffect(() => cancelLongPress, []);

  const onListPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    cancelLongPress();
    if (e.pointerType === "mouse") return; // mouse uses right-click
    const row = rowOf(e.target);
    if (!row) return;
    const { clientX: x, clientY: y } = e;
    longPress.current = {
      x,
      y,
      timer: window.setTimeout(() => {
        longPress.current = null;
        if (!row.isConnected) return;
        longPressOpenedAt.current = Date.now();
        openMenuFor(row, x, y);
      }, LONG_PRESS_MS),
    };
  };
  const onListPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const lp = longPress.current;
    if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > LONG_PRESS_SLOP_PX) cancelLongPress();
  };

  /**
   * Right-click, a re-dispatched Menu key / Shift+F10, or the platform's own long-press contextmenu on a row opens
   * the shared menu for it. A pending long-press is dropped (the native event wins), and a native long-press event
   * right after ours opened the menu is swallowed, so one gesture never opens it twice. The empty area is left alone
   * (native default, as before S14).
   */
  const onListContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const row = rowOf(e.target);
    if (!row?.dataset.layerId) return;
    e.preventDefault(); // no native menu (Radix's per-row trigger did the same)
    const pending = longPress.current !== null;
    cancelLongPress();
    if (!pending && Date.now() - longPressOpenedAt.current < LONG_PRESS_DEDUPE_MS) return;
    openMenuFor(row, e.clientX, e.clientY);
  };

  return (
    <aside className="flex h-full w-full min-h-0 min-w-0 flex-col bg-sidebar text-sidebar-foreground">
      <ElementPalette />
      <PagesPanel />
      <div className="flex h-10 shrink-0 items-center px-3">
        <span className="text-[11px] font-medium text-muted-foreground">{t("layers")}</span>
      </div>
      <div
        ref={listRef}
        data-kbd-scope="layers"
        tabIndex={-1}
        onKeyDown={onListKeyDown}
        onClick={onListClick}
        onContextMenu={onListContextMenu}
        onPointerDown={onListPointerDown}
        onPointerMove={onListPointerMove}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onScroll={cancelLongPress}
        role="listbox"
        aria-label={t("layers")}
        className="scrollbar-thin min-h-32 flex-1 overflow-auto px-2 pb-2 outline-none"
      >
        {rows.map((row) => (
          <LayerRow
            key={row.id}
            id={row.id}
            type={row.type}
            label={row.label}
            depth={row.depth}
            locked={row.locked}
            selected={selectedNodeId === row.id}
            entry={row.id === entryId}
            menuOpen={menuOpen && menuId === row.id}
          />
        ))}
        {!pageHasChildren ? (
          <Empty className="gap-2 p-3">
            <EmptyHeader>
              <EmptyTitle className="text-xs font-normal text-muted-foreground">
                {p("ไม่มีเลเยอร์")}
              </EmptyTitle>
            </EmptyHeader>
            {canInsertTemplate(openDocument) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => insertTemplate("hero")}
              >
                {p("แนะนำ")}
              </Button>
            ) : null}
          </Empty>
        ) : null}
      </div>
      <ContextMenu onOpenChange={setMenuOpen}>
        {/* Shared, hidden trigger: only receives the contextmenu events dispatched by openMenuFor. */}
        <ContextMenuTrigger ref={menuTriggerRef} hidden aria-hidden />
        <ContextMenuContent className="min-w-44" onCloseAutoFocus={refocusLayers}>
          {menuId ? <LayerMenuItems id={menuId} /> : null}
        </ContextMenuContent>
      </ContextMenu>
    </aside>
  );
}
