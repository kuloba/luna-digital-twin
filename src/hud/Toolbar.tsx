import { AnimatePresence, motion } from "motion/react";
import { Focus, Keyboard, Layers, Maximize2, Minus, Plus, Route, Scan, ScanEye, Tag, Thermometer, Waypoints, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { HEAT_INFO } from "@/scene/Overlays";
import { CUCUMBER_STAGES, RIPENESS_STAGES } from "@/sim/cv";
import { useTwin, type CvLens, type HeatLayer } from "@/sim/store";
import { Kbd, MARK_LABEL, StatusMark, type Mark } from "./ui";
import { cameraNav } from "@/scene/navigation";
import { fitView } from "./ZoomControls";

/**
 * Left toolbar: map layers (labels, climate heat map, material flows, batch
 * trace) and the crop-vision lens for the glasshouse, plus their legends.
 */

const HEAT_RAMP = "linear-gradient(90deg,#3b82c4,#4fb3a9,#5fbf6a,#b7cf4a,#e8b23a,#e2683a,#d43d33)";

const LENSES: { key: CvLens; label: string; hint: string }[] = [
  { key: "ripeness", label: "Ripeness", hint: "Every truss coloured by what the camera saw" },
  { key: "yield", label: "Yield", hint: "kg/m² ready to pick in the next 7 days" },
  { key: "pests", label: "Pests", hint: "Hotspots flagged by PestScout" },
  { key: "growth", label: "Growth", hint: "Head height vs. the 3.15 m target" },
];

export function Toolbar() {
  const layers = useTwin((s) => s.layers);
  const setLayer = useTwin((s) => s.setLayer);
  const flyToZone = useTwin((s) => s.flyToZone);
  const setFocusMode = useTwin((s) => s.setFocusMode);
  const [open, setOpen] = useState<"heat" | "lens" | "keys" | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  // Esc closes an open popover before anything else reacts to it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  const toggle = (k: NonNullable<typeof open>) => setOpen(open === k ? null : k);
  /*
   * One row, left to right: the icon rail, its open popover, then the map
   * legends. The rail never changes width; every tool names itself in a
   * tooltip, and only one popover is open at a time.
   */
  return (
    <div ref={ref} className="pointer-events-none absolute top-[140px] left-4 z-[21] flex items-start">
      <div data-tour="toolbar" data-rail className="pointer-events-auto flex w-[46px] shrink-0 flex-col gap-0.5 p-1 panel">
        <ToolButton label="Heat map" hint="H" active={!!layers.heat} pressed={open === "heat"} tipOff={open === "heat"} onClick={() => toggle("heat")}>
          <Thermometer className="size-4" />
        </ToolButton>
        <ToolButton label="Crop vision" hint="V" pressed={open === "lens"} tipOff={open === "lens"} onClick={() => toggle("lens")}>
          <ScanEye className="size-4" />
        </ToolButton>
        <RailDivider />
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
        <ToolButton label="Zoom in" hint="+" onClick={() => cameraNav.zoomStep?.(1)}>
          <Plus className="size-4" />
        </ToolButton>
        <ToolButton label="Zoom out" hint="−" onClick={() => cameraNav.zoomStep?.(-1)}>
          <Minus className="size-4" />
        </ToolButton>
        <ToolButton label="Fit view" onClick={fitView}>
          <Scan className="size-4" />
        </ToolButton>
        <ToolButton label="Whole campus" hint="0" onClick={() => flyToZone("SITE")}>
          <Maximize2 className="size-4" />
        </ToolButton>
        <RailDivider />
        <ToolButton label="Focus mode" hint="Z" onClick={() => (setOpen(null), setFocusMode(true))}>
          <Focus className="size-4" />
        </ToolButton>
        <ToolButton label="Shortcuts" pressed={open === "keys"} tipOff={open === "keys"} onClick={() => toggle("keys")}>
          <Keyboard className="size-4" />
        </ToolButton>
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key={open}
            data-rail-menu
            className="pointer-events-auto ml-2 w-[248px] shrink-0 p-2 panel"
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6, transition: { duration: 0.1 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {open === "heat" ? <HeatMenu /> : open === "lens" ? <LensMenu /> : <KeysMenu />}
          </motion.div>
        ) : null}
      </AnimatePresence>
      <Legends heatOpen={open === "heat"} />
    </div>
  );
}

function RailDivider() {
  return <span aria-hidden className="mx-2 my-1 h-px shrink-0 bg-line" />;
}

/**
 * A rail icon. Its name and shortcut show in a dark tooltip to its right after
 * a short hover, never as a label that pushes the canvas around. "active" is a
 * layer that is on; "pressed" is the tool whose popover is open.
 */
function ToolButton({ label, hint, active, pressed, tipOff, onClick, children }: { label: string; hint?: string; active?: boolean; pressed?: boolean; tipOff?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={hint ? `${label} (${hint})` : label}
      aria-pressed={active || pressed}
      onClick={onClick}
      className={cn(
        "group/tool relative flex h-9 w-full shrink-0 items-center justify-center rounded-[10px] text-ink-2 transition-colors [@media(max-height:780px)]:h-8 pointer-coarse:h-11",
        active ? "bg-select-soft text-select-ink" : pressed ? "bg-panel-4 text-ink" : "hover:bg-panel-3 hover:text-ink",
      )}
    >
      {active ? <span aria-hidden className="absolute top-2 bottom-2 -left-1 w-[2px] rounded-full bg-select" /> : null}
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute top-1/2 left-full z-10 ml-3 flex -translate-y-1/2 items-center gap-2 rounded-[8px] bg-solid px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid opacity-0 shadow-[0_6px_16px_-4px_rgb(15_27_42/0.4)] transition-opacity duration-100",
          !tipOff && "group-hover/tool:opacity-100 group-hover/tool:delay-300 group-focus-visible/tool:opacity-100",
        )}
      >
        {label}
        {hint ? <span className="rounded-[4px] bg-white/15 px-1 font-mono text-[10px] leading-4 text-on-solid/80">{hint}</span> : null}
      </span>
    </button>
  );
}

function HeatMenu() {
  const heat = useTwin((s) => s.layers.heat);
  const setLayer = useTwin((s) => s.setLayer);
  const opts: Exclude<HeatLayer, null>[] = ["vpd", "temp", "rh", "co2", "ppfd"];
  return (
    <div>
      <div className="px-1.5 pt-0.5 pb-1.5 text-[11px] font-semibold text-ink">Climate heat map</div>
      <div className="grid grid-cols-3 gap-1">
        {opts.map((k) => (
          <button key={k} type="button" onClick={() => setLayer("heat", heat === k ? null : k)} className={cn("h-7 rounded-[8px] text-[11.5px] font-medium ring-1 ring-inset", heat === k ? "bg-solid text-on-solid ring-solid" : "bg-panel-2 text-ink-2 ring-line hover:ring-line-2")}>
            {HEAT_INFO[k].label}
          </button>
        ))}
        <button type="button" onClick={() => setLayer("heat", null)} className={cn("h-7 rounded-[8px] text-[11.5px] font-medium ring-1 ring-inset", !heat ? "bg-solid text-on-solid ring-solid" : "bg-panel-2 text-ink-2 ring-line hover:ring-line-2")}>
          Off
        </button>
      </div>
      {heat ? <HeatRamp heat={heat} className="mt-3 px-1.5" /> : null}
      <p className="mt-2 px-1.5 text-[10.5px] leading-[1.45] text-muted">Interpolated from 1,284 sensors across rooms, compartments and cold storage.</p>
    </div>
  );
}

function LensMenu() {
  const lens = useTwin((s) => s.cvLens);
  const setLens = useTwin((s) => s.setCvLens);
  const flyToZone = useTwin((s) => s.flyToZone);
  const focus = useTwin((s) => s.focus);
  return (
    <div>
      <div className="flex items-center px-1.5 pt-0.5 pb-1.5">
        <span className="text-[11px] font-semibold text-ink">Crop vision lens</span>
        {focus !== "GH" ? (
          <button type="button" onClick={() => flyToZone("GH")} className="ml-auto text-[11px] font-medium text-luna-ink hover:underline">
            Go to glasshouse →
          </button>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        {LENSES.map((l) => (
          <button key={l.key} type="button" onClick={() => setLens(l.key)} className={cn("flex flex-col rounded-[9px] px-2 py-1.5 text-left", lens === l.key ? "bg-luna-soft ring-1 ring-luna-line ring-inset" : "hover:bg-panel-3")}>
            <span className="text-[12px] font-medium text-ink">{l.label}</span>
            <span className="text-[10.5px] leading-tight text-muted">{l.hint}</span>
          </button>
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
    ["H", "Cycle heat map"],
    ["V", "Cycle crop lens"],
    ["F", "Material flows"],
    ["Z", "Focus mode"],
    ["T", "Trace batch"],
    ["A", "Ask Luna"],
    ["E", "Today view"],
    ["D", "Dark theme"],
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

function HeatRamp({ heat, className }: { heat: Exclude<HeatLayer, null>; className?: string }) {
  const [lo, hi] = HEAT_INFO[heat].range;
  const d = heat === "vpd" ? 1 : 0;
  return (
    <div className={className}>
      <div className="h-1.5 rounded-full" style={{ background: HEAT_RAMP }} />
      <div className="mt-1 flex justify-between font-mono text-[9.5px] text-faint">
        <span>{formatNumber(lo, d)}</span>
        <span>{formatNumber((lo + hi) / 2, d)}</span>
        <span>{formatNumber(hi, d)}</span>
      </div>
    </div>
  );
}

/**
 * Legends for whatever map layer is on, just right of the rail. The heat map
 * legend is one slim chip (its full picker lives in the rail's popover, so the
 * chip hides while that is open).
 */
function Legends({ heatOpen }: { heatOpen: boolean }) {
  const heat = useTwin((s) => s.layers.heat);
  const setLayer = useTwin((s) => s.setLayer);
  const lens = useTwin((s) => s.cvLens);
  const focus = useTwin((s) => s.focus);
  const selectedKind = useTwin((s) => (s.selectedId ? s.sim.assets[s.selectedId]?.kind : undefined));
  const showLens = focus === "GH" || selectedKind === "ROW" || selectedKind === "COMPARTMENT";
  const showHeat = !!heat && !heatOpen;
  if (!showHeat && !showLens) return null;
  return (
    <div data-legends className="ml-2 flex shrink-0 flex-col gap-2">
      {showLens ? <LensLegend lens={lens} /> : null}
      {showHeat ? (
        <div className="pointer-events-auto flex h-9 w-[264px] items-center gap-2.5 pr-1 pl-3 panel">
          <Layers className="size-3.5 shrink-0 text-muted" />
          <span className="shrink-0 text-[11px] font-semibold text-ink">
            {HEAT_INFO[heat].label} <span className="font-normal text-faint">{HEAT_INFO[heat].unit}</span>
          </span>
          <HeatRamp heat={heat} className="min-w-0 flex-1 pt-3" />
          <button type="button" onClick={() => setLayer("heat", null)} aria-label="Turn the heat map off" title="Turn off (H cycles)" className="grid size-7 shrink-0 place-items-center rounded-[8px] text-faint transition-colors hover:bg-panel-3 hover:text-ink">
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function LensLegend({ lens }: { lens: CvLens }) {
  const setLens = useTwin((s) => s.setCvLens);
  return (
    <div data-tour="lens" className="pointer-events-auto w-[300px] px-3 py-2.5 panel">
      <div className="flex items-center gap-1.5">
        <ScanEye className="size-3.5 text-luna-ink" />
        <span className="text-[11px] font-semibold text-ink">Crop vision</span>
        <div className="ml-auto inline-flex rounded-[8px] bg-panel-3 p-0.5">
          {LENSES.map((l) => (
            <button key={l.key} type="button" onClick={() => setLens(l.key)} className={cn("h-5 rounded-[6px] px-1.5 text-[10.5px] font-medium", lens === l.key ? "bg-panel text-ink shadow-[0_0_0_1px_rgb(15_27_42/0.08)]" : "text-muted hover:text-ink")}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2">
        {lens === "ripeness" ? (
          <>
            <div className="flex gap-0.5">
              {RIPENESS_STAGES.map((s) => (
                <div key={s.label} className="flex flex-1 flex-col gap-1">
                  <span className="h-2 rounded-[3px]" style={{ background: s.color }} />
                  <span className="truncate text-[9.5px] text-muted">{s.label}</span>
                </div>
              ))}
            </div>
            <div className="mt-1.5 flex gap-0.5">
              {CUCUMBER_STAGES.slice(0, 5).map((s) => (
                <span key={s.label} className="h-1 flex-1 rounded-full" style={{ background: s.color }} />
              ))}
            </div>
            <div className="mt-0.5 text-[9.5px] text-faint">G3 cucumbers: set → pick size</div>
          </>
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
      </div>
      <div className="mt-2 border-t border-line pt-1.5 text-[10px] leading-[1.4] text-faint">Rendered from plant state synced by the edge node — no photos are streamed.</div>
    </div>
  );
}
