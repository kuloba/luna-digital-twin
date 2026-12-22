import { AnimatePresence, motion } from "motion/react";
import { Check, GripVertical, Keyboard, Expand, Layers, Shrink, Minus, Plus, RotateCw, Scan, Route, ScanEye, Tag, Thermometer, Warehouse, Waypoints, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CucumberIcon, TomatoIcon } from "./fruit-icons";
import { cn } from "@/lib/format";
import { HEAT_INFO } from "@/sim/climate-field";
import { HEAT_RAMP_CSS, SENSOR_COUNT } from "@/sim/climate-field";
import { CUCUMBER_STAGES, RIPENESS_STAGES } from "@/sim/cv";
import { CV_LENSES, twin, useTwin, type CvLens, type HeatLayer } from "@/sim/store";
import { STRUCTURES, useStructures } from "@/sim/structures";
import { Kbd, MARK_LABEL, StatusMark, type Mark } from "./ui";
import { classicHud, useCompact } from "@/lib/hud";
import { useDockLook } from "@/lib/look";
import { cameraNav } from "@/lib/camera-nav";
import { useViewsMenu, ViewCube, ViewsButton, ViewsMenuLayer } from "./ViewCube";

/**
 * Left toolbar: an icon rail of map layers (climate heat map, crop vision,
 * labels, material flows, batch trace), plus the cards those layers open.
 * The heat map and crop vision cards share one layout, stack beside the rail
 * and can be dragged anywhere over the twin.
 */

const HEAT_RAMP = HEAT_RAMP_CSS;
const HEAT_KEYS: Exclude<HeatLayer, null>[] = ["vpd", "temp", "rh", "co2", "ppfd"];

const LENSES = CV_LENSES;

/** The metric the heat map comes back on when it is turned on again. */
let lastHeat: Exclude<HeatLayer, null> = "vpd";

type RailPop = "keys" | "overlays" | "structures" | null;

export function Toolbar() {
  const layers = useTwin((s) => s.layers);
  const setLayer = useTwin((s) => s.setLayer);
  const vision = useTwin((s) => s.cropVision);
  const setVision = useTwin((s) => s.setCropVision);
  const compact = useCompact();
  // In the dock looks the heat map and crop vision live in the dock's tools, not on the rail.
  const dockLook = useDockLook();
  // One popover at a time beside the rail: the structures, the shortcuts, or (Atlas) the overlays menu.
  const [pop, setPop] = useState<RailPop>(null);
  const keysOpen = pop === "keys";
  const hidden = useStructures((s) => s.hidden);
  /** How far down the rail the structures button sits, so its menu opens level with it. */
  const [menuY, setMenuY] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const views = useViewsMenu(ref, () => setPop(null));
  useEffect(() => {
    if (!pop) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setPop(null);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [pop]);
  const atlas = useTwin((st) => st.skin === "atlas");
  if (layers.heat) lastHeat = layers.heat;
  // Classic has no KPI cards, so the rail lines up with the right panel's top; the other skins keep it under the cards.
  const top = classicHud() ? "top-[72px]" : compact ? "top-[140px]" : "top-[176px]";
  if (atlas) return <AtlasRail views={views} wrap={ref} pop={pop} setPop={setPop} />;
  return (
    <div ref={ref} data-rail-wrap className={cn("pointer-events-none absolute left-4 z-[21] flex items-start", top)}>
      <div data-tour="toolbar" data-rail className="pointer-events-auto flex w-[46px] shrink-0 flex-col gap-0.5 p-1 panel">
        {/* The view cube heads the canvas controls: it turns with the camera; a face looks straight at that side. Views opens the camera menu. */}
        <ViewCube />
        <ViewsButton btn={views.btn} open={views.open} onToggle={views.toggle} />
        <RailDivider />
        {/* Atlas keeps the overlays in the mode pill at the foot of the canvas: the rail is only the camera. */}
        {dockLook || atlas ? null : (
          <>
        <ToolButton label="Climate heat map" hint="H" active={!!layers.heat} onClick={() => setLayer("heat", layers.heat ? null : lastHeat)}>
          <Thermometer className="size-4" />
        </ToolButton>
        <ToolButton label="Crop vision · glasshouse" hint="V" active={vision} onClick={() => setVision(!vision)}>
          <ScanEye className="size-4" />
        </ToolButton>
        <RailDivider />
          </>
        )}
        {atlas ? null : (
          <>
        <ToolButton label="Labels" hint="L" active={layers.labels} onClick={() => setLayer("labels", !layers.labels)}>
          <Tag className="size-4" />
        </ToolButton>
        <ToolButton label="Material flows" hint="F" active={layers.flows} onClick={() => setLayer("flows", !layers.flows)}>
          <Waypoints className="size-4" />
        </ToolButton>
        <ToolButton label="Batch trace" hint="T" active={layers.trace} onClick={() => setLayer("trace", !layers.trace)}>
          <Route className="size-4" />
        </ToolButton>
        <RailDivider />
          </>
        )}
        <ToolButton
          label="Structures"
          menu
          pressed={pop === "structures"}
          tipOff={pop === "structures"}
          onClick={(e) => {
            const wrap = ref.current?.getBoundingClientRect();
            if (wrap) setMenuY(e.currentTarget.getBoundingClientRect().top - wrap.top);
            views.close();
            setPop(pop === "structures" ? null : "structures");
          }}
        >
          <Warehouse className="size-4" />
          {hidden.house || hidden.towers ? <HiddenDot /> : null}
        </ToolButton>
        <ToolButton label="Shortcuts" pressed={keysOpen} tipOff={keysOpen} onClick={() => (views.close(), setPop(keysOpen ? null : "keys"))}>
          <Keyboard className="size-4" />
        </ToolButton>
      </div>
      <ViewsMenuLayer menu={views} />
      <AnimatePresence initial={false}>
        {keysOpen ? (
          <motion.div
            key="keys"
            data-keys-menu
            className="pointer-events-auto ml-2 w-[248px] shrink-0 p-2 panel"
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6, transition: { duration: 0.1 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <KeysMenu />
          </motion.div>
        ) : pop === "structures" ? (
          <motion.div
            key="structures"
            className="pointer-events-auto ml-2 w-[256px] shrink-0 p-1.5 panel"
            style={{ marginTop: menuY }}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6, transition: { duration: 0.1 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <StructuresMenu />
          </motion.div>
        ) : null}
      </AnimatePresence>
      <div data-layer-stack className="ml-2 flex shrink-0 flex-col gap-2">
        {vision && !dockLook ? <VisionCard /> : null}
        {layers.heat && !dockLook ? <HeatCard heat={layers.heat} /> : null}
      </div>
    </div>
  );
}

/**
 * Atlas: the reference's canvas controls. The view cube stands free with a small "Views" menu under it;
 * lower down, one pill holds everything that acts on the canvas: zoom, fit, turn, full screen, and an
 * Overlays menu (labels / flows / trace). Keyboard shortcuts sit apart, in the canvas's bottom right corner.
 * Layered over the Ask Luna card (z 22), which its menus open across.
 */
function AtlasRail({ views, wrap, pop, setPop }: { views: ReturnType<typeof useViewsMenu>; wrap: React.RefObject<HTMLDivElement | null>; pop: RailPop; setPop: (v: RailPop) => void }) {
  const layers = useTwin((s) => s.layers);
  const full = useTwin((s) => s.focusMode);
  const setFull = useTwin((s) => s.setFocusMode);
  const hidden = useStructures((s) => s.hidden);
  const toggle = (k: Exclude<RailPop, null>) => (views.close(), setPop(pop === k ? null : k));
  return (
    <div ref={wrap} data-rail-wrap data-atlas-rail className="pointer-events-none absolute z-[23] flex flex-col items-center">
      <div data-rail-head className="pointer-events-auto flex flex-col items-center gap-2">
        <ViewCube />
        <ViewsButton btn={views.btn} open={views.open} onToggle={views.toggle} />
      </div>
      <div data-tour="toolbar" data-rail className="pointer-events-auto my-auto flex w-[46px] flex-col gap-0.5 p-1 panel">
        <ToolButton label="Zoom in" hint="+" onClick={() => cameraNav.zoomStep?.(1)}>
          <Plus className="size-4" />
        </ToolButton>
        <ToolButton label="Zoom out" hint="−" onClick={() => cameraNav.zoomStep?.(-1)}>
          <Minus className="size-4" />
        </ToolButton>
        <ToolButton label="Fit to view" onClick={() => twin().flyToZone(twin().focus)}>
          <Scan className="size-4" />
        </ToolButton>
        <ToolButton label="Turn a quarter" hint="R" onClick={() => cameraNav.rotateStep?.(1)}>
          <RotateCw className="size-4" />
        </ToolButton>
        <ToolButton label={full ? "Exit full screen" : "Full screen"} hint="Z" active={full} onClick={() => setFull(!full)}>
          {full ? <Shrink className="size-4" /> : <Expand className="size-4" />}
        </ToolButton>
        <RailDivider />
        <div className="relative">
          <ToolButton label="Overlays" menu pressed={pop === "overlays"} tipOff={pop === "overlays"} onClick={() => toggle("overlays")}>
            <Layers className="size-4" />
            {/* Labels are on by default; the dot says something extra is drawn over the twin. */}
            {layers.flows || layers.trace ? <i aria-hidden className="absolute top-1.5 right-2 size-1.5 rounded-full bg-select" /> : null}
          </ToolButton>
          <RailPopover open={pop === "overlays"} className="w-[212px] p-1.5">
            <OverlaysMenu />
          </RailPopover>
        </div>
        <div className="relative">
          <ToolButton label="Structures" menu pressed={pop === "structures"} tipOff={pop === "structures"} onClick={() => toggle("structures")}>
            <Warehouse className="size-4" />
            {hidden.house || hidden.towers ? <HiddenDot /> : null}
          </ToolButton>
          <RailPopover open={pop === "structures"} className="w-[256px] p-1.5">
            <StructuresMenu />
          </RailPopover>
        </div>
      </div>
      <div data-atlas-keys className="pointer-events-auto relative shrink-0 p-1 panel">
        <ToolButton label="Keyboard shortcuts" menu pressed={pop === "keys"} tipOff={pop === "keys"} onClick={() => toggle("keys")}>
          <Keyboard className="size-4" />
        </ToolButton>
        <RailPopover open={pop === "keys"} keys className="w-[248px] p-2">
          <KeysMenu />
        </RailPopover>
      </div>
      <ViewsMenuLayer menu={views} />
    </div>
  );
}

/** A card opening to the left of an Atlas canvas button, its foot level with the button's. */
function RailPopover({ open, keys, className, children }: { open: boolean; keys?: boolean; className?: string; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          data-keys-menu={keys || undefined}
          className={cn("pointer-events-auto absolute right-full bottom-0 mr-3 panel", className)}
          initial={{ opacity: 0, x: 6 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 6, transition: { duration: 0.1 } }}
          transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

const OVERLAYS = [
  { key: "labels", label: "Labels", hint: "L", Icon: Tag },
  { key: "flows", label: "Material flows", hint: "F", Icon: Waypoints },
  { key: "trace", label: "Batch trace", hint: "T", Icon: Route },
] as const;

/** What's drawn over the twin. Any mix can be on, so the menu stays open while you pick. */
function OverlaysMenu() {
  const layers = useTwin((s) => s.layers);
  const setLayer = useTwin((s) => s.setLayer);
  return (
    <div role="menu" aria-label="Overlays" data-overlays-menu className="flex flex-col">
      <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Overlays</div>
      {OVERLAYS.map(({ key, label, hint, Icon }) => {
        const on = layers[key];
        return (
          <button
            key={key}
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            onClick={() => setLayer(key, !on)}
            className={cn("flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors hover:bg-panel-3 pointer-coarse:h-10", on ? "font-medium text-ink" : "text-ink-2")}
          >
            <Icon className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {on ? <Check className="size-3.5 shrink-0 text-select-ink" /> : null}
            <span className="w-3 shrink-0 text-right font-mono text-[10px] text-faint">{hint}</span>
          </button>
        );
      })}
    </div>
  );
}

/** On the structures button while something is hidden, so a bare twin never looks broken. */
function HiddenDot() {
  return <i aria-hidden className="absolute top-1.5 right-2 size-1.5 rounded-full bg-select" />;
}

/** What stands around the plants. A tick means it is shown; take it off to see the crop. */
function StructuresMenu() {
  const hidden = useStructures((s) => s.hidden);
  const toggle = useStructures((s) => s.toggle);
  const toggleAll = useStructures((s) => s.toggleAll);
  const any = hidden.house || hidden.towers;
  return (
    <div role="menu" aria-label="Structures" data-structures-menu className="flex flex-col">
      <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Show in the twin</div>
      {STRUCTURES.map(({ key, label, sub }) => {
        const on = !hidden[key];
        return (
          <button
            key={key}
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            onClick={() => toggle(key)}
            className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left transition-colors hover:bg-panel-3 pointer-coarse:min-h-11"
          >
            <span className="min-w-0 flex-1 leading-tight">
              <span className={cn("block truncate text-[12.5px]", on ? "font-medium text-ink" : "text-ink-2")}>{label}</span>
              <span className="mt-0.5 block truncate text-[11px] text-muted">{sub}</span>
            </span>
            {on ? <Check className="size-3.5 shrink-0 text-select-ink" /> : null}
          </button>
        );
      })}
      <div aria-hidden className="mx-2.5 my-1 h-px bg-line" />
      <button type="button" role="menuitem" onClick={toggleAll} className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:h-11">
        <span className="min-w-0 flex-1 truncate">{any ? "Show everything" : "Only the plants"}</span>
        <span className="w-3 shrink-0 text-right font-mono text-[10px] text-faint">B</span>
      </button>
    </div>
  );
}

function RailDivider() {
  return <span aria-hidden className="mx-2 my-1 h-px shrink-0 bg-line" />;
}

/**
 * A rail icon. Its name and shortcut show in a dark tooltip to its right after
 * a short hover. "active" is a layer that is on; "pressed" is an open popover; "menu" says the button opens one.
 */
function ToolButton({ label, hint, active, pressed, menu, tipOff, onClick, children }: { label: string; hint?: string; active?: boolean; pressed?: boolean; menu?: boolean; tipOff?: boolean; onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={hint ? `${label} (${hint})` : label}
      aria-pressed={menu ? undefined : active || pressed}
      aria-expanded={menu ? !!pressed : undefined}
      onClick={onClick}
      className={cn(
        "group/tool relative flex h-9 w-full shrink-0 items-center justify-center rounded-[7px] text-ink-2 transition-colors [@media(max-height:780px)]:h-8 pointer-coarse:h-11",
        active ? "bg-select-soft text-select-ink" : pressed ? "bg-panel-4 text-ink" : "hover:bg-panel-3 hover:text-ink",
      )}
    >
      {active ? <span aria-hidden className="absolute top-2 bottom-2 -left-1 w-[2px] rounded-full bg-select" /> : null}
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute top-1/2 left-full z-10 ml-3 flex -translate-y-1/2 items-center gap-2 rounded-[6px] bg-solid px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid opacity-0 shadow-[0_6px_16px_-4px_rgb(15_27_42/0.4)] transition-opacity duration-100",
          !tipOff && "group-hover/tool:opacity-100 group-hover/tool:delay-300 group-focus-visible/tool:opacity-100",
        )}
      >
        {label}
        {hint ? <span className="rounded-[4px] bg-white/15 px-1 font-mono text-[10px] leading-4 text-on-solid/80">{hint}</span> : null}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Layer cards: one layout for the heat map and crop vision            */
/* ------------------------------------------------------------------ */

type Pos = { x: number; y: number };
const posKey = (id: string) => `luna.layer-card.${id}`;
function readPos(id: string): Pos | null {
  try {
    const v = JSON.parse(localStorage.getItem(posKey(id)) ?? "null");
    return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null;
  } catch {
    return null;
  }
}
function writePos(id: string, p: Pos | null) {
  try {
    if (p) localStorage.setItem(posKey(id), JSON.stringify(p));
    else localStorage.removeItem(posKey(id));
  } catch {
    /* private mode */
  }
}
const clampPos = (p: Pos, w: number, h: number): Pos => ({
  x: Math.min(Math.max(8, p.x), window.innerWidth - w - 8),
  y: Math.min(Math.max(64, p.y), window.innerHeight - h - 64),
});

/**
 * Shared card for a map layer: an accent icon tile and title, a segmented
 * picker, the legend, a footnote. It sits in the stack beside the rail until
 * dragged by its header; then it stays where it was dropped (double-click the
 * header to send it back to the stack).
 */
function LayerCard({
  id,
  icon,
  tone,
  title,
  subtitle,
  options,
  value,
  onPick,
  onClose,
  closeLabel,
  footnote,
  children,
}: {
  id: string;
  icon: ReactNode;
  tone: "heat" | "vision";
  title: string;
  subtitle: string;
  options: { key: string; label: string }[];
  value: string;
  onPick: (k: string) => void;
  onClose: () => void;
  closeLabel: string;
  footnote: string;
  children: ReactNode;
}) {
  const [pos, setPos] = useState<Pos | null>(() => readPos(id));
  const [dragging, setDragging] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  // Keep a dropped card on screen when the window shrinks.
  useEffect(() => {
    if (!pos) return;
    const on = () => {
      const r = el.current?.getBoundingClientRect();
      if (r) setPos((p) => (p ? clampPos(p, r.width, r.height) : p));
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [pos]);
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const r = el.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    setDragging(true);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const r = el.current!.getBoundingClientRect();
    setPos(clampPos({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }, r.width, r.height));
  };
  const onUp = () => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    setPos((p) => (writePos(id, p), p));
  };
  const accent = tone === "heat" ? "bg-[#fdeee4] text-[#c2541c] [:root[data-theme=dark]_&]:bg-[#3a2418] [:root[data-theme=dark]_&]:text-[#f29a62]" : "bg-[#e6f4ea] text-[#23803f] [:root[data-theme=dark]_&]:bg-[#173022] [:root[data-theme=dark]_&]:text-[#6cc98a]";
  const stripe = tone === "heat" ? HEAT_RAMP : "linear-gradient(90deg,#5e9a3a,#b9b23a,#e0a23a,#ea7a46,#e5553a)";
  return (
    <div
      ref={el}
      data-layer-card={id}
      className={cn("pointer-events-auto w-[312px] overflow-hidden panel", pos ? "fixed z-[22]" : "relative", dragging && "shadow-[0_0_0_1px_rgb(15_27_42/0.1),0_18px_40px_-8px_rgb(15_27_42/0.35)]")}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
    >
      <div aria-hidden className="h-[3px]" style={{ background: stripe }} />
      <div
        className={cn("group/head flex touch-none items-center gap-2 py-2 pr-1.5 pl-3 select-none", dragging ? "cursor-grabbing" : "cursor-grab")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => (setPos(null), writePos(id, null))}
        title={pos ? "Drag to move · double-click to dock it back" : "Drag to move"}
      >
        <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-[5px]", accent)}>{icon}</span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[12px] font-semibold text-ink">{title}</div>
          <div className="text-[10.5px] leading-snug text-muted">{subtitle}</div>
        </div>
        <GripVertical aria-hidden className="size-3.5 shrink-0 text-faint opacity-0 transition-opacity group-hover/head:opacity-100" />
        <button type="button" onClick={onClose} aria-label={closeLabel} title={closeLabel} className="grid size-7 shrink-0 place-items-center rounded-[6px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
          <X className="size-4" />
        </button>
      </div>
      <div className="px-3 pb-3">
        <div className="flex rounded-[6px] bg-panel-3 p-0.5" role="radiogroup" aria-label={title}>
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={value === o.key}
              onClick={() => onPick(o.key)}
              className={cn("h-6 min-w-0 flex-1 truncate rounded-[5px] px-1 text-[11px] font-medium transition-colors", value === o.key ? "bg-panel text-ink shadow-[0_0_0_1px_rgb(15_27_42/0.08),0_1px_2px_rgb(15_27_42/0.08)]" : "text-muted hover:text-ink")}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="mt-2.5">{children}</div>
        <div className="mt-2.5 border-t border-line pt-2 text-[10px] leading-[1.4] text-faint">{footnote}</div>
      </div>
    </div>
  );
}

function HeatCard({ heat }: { heat: Exclude<HeatLayer, null> }) {
  const setLayer = useTwin((s) => s.setLayer);
  const info = HEAT_INFO[heat];
  return (
    <LayerCard
      id="heat"
      tone="heat"
      icon={<Thermometer className="size-3.5" />}
      title="Climate heat map"
      subtitle={`${info.label} in ${info.unit}, painted on the plants and floor of every space`}
      options={HEAT_KEYS.map((k) => ({ key: k, label: HEAT_INFO[k].label }))}
      value={heat}
      onPick={(k) => setLayer("heat", k as Exclude<HeatLayer, null>)}
      onClose={() => setLayer("heat", null)}
      closeLabel="Turn the heat map off (H)"
      footnote={`Blended from ${SENSOR_COUNT} climate sensors: canopy boxes hung in the glasshouse, aisle probes low and high in the grow rooms, chamber and cold room probes. Hover a sensor for its reading.`}
    >
      <div className="h-2 rounded-full" style={{ background: HEAT_RAMP }} />
      <div className="mt-1 flex justify-between text-[9.5px] text-faint">
        <span>Low</span>
        <span>On target</span>
        <span>High</span>
      </div>
    </LayerCard>
  );
}

function VisionCard() {
  const lens = useTwin((s) => s.cvLens);
  const setLens = useTwin((s) => s.setCvLens);
  const setVision = useTwin((s) => s.setCropVision);
  return (
    <LayerCard
      id="vision"
      tone="vision"
      icon={<ScanEye className="size-3.5" />}
      title="Crop vision · glasshouse"
      subtitle={LENSES.find((l) => l.key === lens)!.hint}
      options={LENSES.map((l) => ({ key: l.key, label: l.label }))}
      value={lens}
      onPick={(k) => setLens(k as CvLens)}
      onClose={() => setVision(false)}
      closeLabel="Close crop vision (V cycles lenses)"
      footnote="Rendered from plant state synced by the edge node: no photos are streamed."
    >
      <LensLegend lens={lens} />
    </LayerCard>
  );
}

type Crop = "TOMATO" | "CUCUMBER";

/**
 * The crop compartment the current selection belongs to (a compartment, one
 * of its rows, or its camera rail), so the legend can focus on that species.
 * Anything else selected, or nothing, leaves both scales at full strength.
 */
function useSelectedCrop(): { crop: Crop; compId: string } | undefined {
  return useTwin((s) => {
    const a = s.selectedId ? s.sim.assets[s.selectedId] : undefined;
    if (!a) return undefined;
    const compId = a.kind === "COMPARTMENT" ? a.id : a.kind === "ROW" || a.kind === "CAMERA" ? a.roomId : undefined;
    const crop = compId ? s.sim.cv[compId]?.crop : undefined;
    return crop === "TOMATO" || crop === "CUCUMBER" ? SELECTED[`${crop}:${compId}`] ??= { crop, compId: compId! } : undefined;
  });
}
/** Stable objects per crop/compartment so the zustand selector doesn't re-render every tick. */
const SELECTED: Record<string, { crop: Crop; compId: string }> = {};

function LensLegend({ lens }: { lens: CvLens }) {
  const sel = useSelectedCrop();
  return (
    <>
        {lens === "ripeness" ? (
          <div className="flex flex-col gap-2">
            <CropScale crop="TOMATO" focus={sel ? (sel.crop === "TOMATO" ? sel.compId : null) : undefined} />
            <CropScale crop="CUCUMBER" focus={sel ? (sel.crop === "CUCUMBER" ? sel.compId : null) : undefined} />
          </div>
        ) : lens === "yield" ? (
          <>
            <div className="h-2 rounded-full" style={{ background: "linear-gradient(90deg,#e8eef4,#1f8a4c)" }} />
            <div className="mt-1 flex justify-between font-mono text-[9.5px] text-faint">
              <span>0.5 kg/m²</span>
              <span>ready in 7 d</span>
              <span>1.7 kg/m²</span>
            </div>
          </>
        ) : lens === "pests" ? (
          <div className="flex gap-3 text-[10.5px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#e59b1a]" /> Whitefly / mildew
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#dc4a3d]" /> Botrytis
            </span>
          </div>
        ) : (
          <div className="flex gap-3 text-[10.5px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#5b8fd6]" /> Behind
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#3f9a56]" /> On target
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[#d9a43c]" /> Stretched
            </span>
          </div>
        )}
    </>
  );
}

/**
 * One crop's stage scale. Tomatoes and cucumbers get the same header, tiles and icon size.
 * `focus` is the selected compartment when the selection is this crop, `null` when the
 * selection is the other crop (the scale recedes), and undefined when nothing
 * species-specific is selected (full strength).
 */
function CropScale({ crop, focus }: { crop: Crop; focus?: string | null }) {
  const tomato = crop === "TOMATO";
  const stages = tomato ? RIPENESS_STAGES : CUCUMBER_STAGES;
  const Icon = tomato ? TomatoIcon : CucumberIcon;
  const comps = tomato ? ["G1", "G2"] : ["G3"];
  const recede = focus === null;
  return (
    <div
      aria-disabled={recede || undefined}
      className={cn("transition-[opacity,filter] duration-300 ease-out", recede && "opacity-35 grayscale-[0.85]")}
    >
      <div className="mb-1 flex items-baseline gap-1.5 px-0.5">
        <span className="text-[11px] font-medium text-ink">{tomato ? "Tomatoes" : "Cucumbers"}</span>
        <span className="font-mono text-[9.5px] text-faint">
          {comps.map((c, i) => (
            <span key={c}>
              {i ? " · " : ""}
              <span className={cn("transition-colors", focus === c && "font-semibold text-ink")}>{c}</span>
            </span>
          ))}
        </span>
        <span className="ml-auto text-[9.5px] text-faint">{tomato ? "green → red" : "set → pick size"}</span>
      </div>
      <div className="grid grid-cols-6 gap-1">
        {stages.map((s) => (
          <div key={s.label} className="flex min-w-0 flex-col items-center gap-0.5 rounded-[6px] bg-panel-2 px-0.5 pt-1.5 pb-1">
            <Icon color={s.color} size={22} />
            <span className="w-full truncate text-center text-[9.5px] text-muted" title={s.label}>
              {(s as { short?: string }).short ?? s.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function KeysMenu() {
  const rows: [string, string][] = [
    ["1 – 9", "Fly to a zone"],
    ["0", "Whole campus"],
    ["+  −", "Zoom in / out"],
    ["⌘ K  /", "Search anything"],
    ["L", "Toggle labels"],
    ["B", "Only the plants"],
    ["H", "Cycle heat map"],
    ["V", "Crop vision · next lens"],
    ["F", "Material flows"],
    ["R", "Rotate"],
    ["P", "2D plan / 3D view"],
    ["↑  ↓", "Side view: further in / back out"],
    ["←  →", "Side view: move across"],
    ["G", "Ghost around the selection"],
    ["I", "Isolate the selection"],
    ["X", "Hide the selection"],
    ["Z", "Full screen"],
    ["T", "Trace batch"],
    ["A", "Ask Luna"],
    ["E", "Today view"],
    ["D", "Light / dark"],
    ["⇧1–9", "Saved views"],
    ["Esc", "Close / deselect"],
  ];
  return (
    <div>
      <div className="px-1.5 pt-0.5 pb-1.5 text-[11px] font-semibold text-ink">Keyboard</div>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between px-1.5 py-1 text-[11.5px] text-muted">
          {v}
          <span className="flex gap-0.5">
            {k.split("  ").map((p) => (
              <Kbd key={p}>{p}</Kbd>
            ))}
          </span>
        </div>
      ))}
      <div className="mt-1 border-t border-line px-1.5 pt-2 pb-1 text-[11px] font-semibold text-ink">Status shapes</div>
      <div className="grid grid-cols-3 gap-x-2 gap-y-1.5 px-1.5 pb-1.5">
        {(["ok", "warn", "crit", "info", "idle", "offline"] as Mark[]).map((m) => (
          <span key={m} className="flex items-center gap-1.5 text-[11px] text-muted">
            <StatusMark mark={m} size={8} />
            {MARK_LABEL[m]}
          </span>
        ))}
      </div>
      <div className="mt-1 border-t border-line px-1.5 pt-1.5 text-[10.5px] leading-[1.45] text-faint">Drag to pan · right-drag to orbit · scroll to zoom</div>
    </div>
  );
}
