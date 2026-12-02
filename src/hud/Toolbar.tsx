import { AnimatePresence, motion } from "motion/react";
import { Keyboard, Layers, Maximize2, RotateCcw, Route, ScanEye, Tag, Thermometer, Waypoints } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { HEAT_INFO } from "@/scene/Overlays";
import { CUCUMBER_STAGES, RIPENESS_STAGES } from "@/sim/cv";
import { useTwin, type CvLens, type HeatLayer } from "@/sim/store";
import { Kbd, MARK_LABEL, StatusMark, type Mark } from "./ui";
import { useCompact } from "@/lib/hud";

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
  const reset = useTwin((s) => s.reset);
  const compact = useCompact();
  const [open, setOpen] = useState<"heat" | "lens" | "keys" | null>(null);
  const [hover, setHover] = useState(false);
  // Hover intent: a pointer crossing the rail on its way somewhere else shouldn't fan it open.
  const hoverTimer = useRef<number | undefined>(undefined);
  const hoverTo = (v: boolean) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHover(v), v ? 120 : 160);
  };
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  // The rail grows on hover to name every tool, and stays open while one of its menus is.
  const expanded = hover || open !== null;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  /*
   * One row, left to right: the rail, its open menu, then the map legends.
   * Nothing here floats over anything else: when the rail names its tools or
   * a menu opens, the legends glide right to make room, in step with the rail.
   */
  return (
    <div ref={ref} className={cn("pointer-events-none absolute left-4 z-[21] flex items-start", compact ? "top-[140px]" : "top-[216px] [@media(max-height:780px)]:top-[196px]")}>
      <div
        data-tour="toolbar"
        data-rail
        data-expanded={expanded}
        onMouseEnter={() => hoverTo(true)}
        onMouseLeave={() => hoverTo(false)}
        onFocus={() => hoverTo(true)}
        onBlur={() => hoverTo(false)}
        className="pointer-events-auto flex shrink-0 flex-col gap-0.5 overflow-hidden p-1 panel transition-[width] duration-200 ease-out"
        style={{ width: expanded ? 184 : 46 }}
      >
        <RailGroup label="Views" expanded={expanded} first />
        <ToolButton label="Heat map" hint="H" title="Climate heat map (H)" expanded={expanded} active={!!layers.heat || open === "heat"} onClick={() => setOpen(open === "heat" ? null : "heat")}>
          <Thermometer className="size-4" />
        </ToolButton>
        <ToolButton label="Crop vision" hint="V" title="Crop vision lens (V)" expanded={expanded} active={open === "lens"} onClick={() => setOpen(open === "lens" ? null : "lens")}>
          <ScanEye className="size-4" />
        </ToolButton>
        <RailGroup label="Overlays" expanded={expanded} />
        <ToolButton label="Labels" hint="L" title="Labels (L)" expanded={expanded} active={layers.labels} onClick={() => setLayer("labels", !layers.labels)}>
          <Tag className="size-4" />
        </ToolButton>
        <ToolButton label="Material flows" hint="F" title="Material flows (F)" expanded={expanded} active={layers.flows} onClick={() => setLayer("flows", !layers.flows)}>
          <Waypoints className="size-4" />
        </ToolButton>
        <ToolButton label="Batch trace" hint="T" title="Trace selected batch (T)" expanded={expanded} active={layers.trace} onClick={() => setLayer("trace", !layers.trace)}>
          <Route className="size-4" />
        </ToolButton>
        <RailGroup label="View" expanded={expanded} />
        <ToolButton label="Whole campus" hint="0" title="Whole campus (0)" expanded={expanded} onClick={() => flyToZone("SITE")}>
          <Maximize2 className="size-4" />
        </ToolButton>
        <ToolButton label="Shortcuts" title="Keyboard shortcuts" expanded={expanded} active={open === "keys"} onClick={() => setOpen(open === "keys" ? null : "keys")}>
          <Keyboard className="size-4" />
        </ToolButton>
        <ToolButton label="Restart demo" title="Restart the simulation" expanded={expanded} onClick={reset}>
          <RotateCcw className="size-4" />
        </ToolButton>
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          // The slot opens as wide as the menu, so the legends slide over rather than being covered.
          <motion.div
            key="menu"
            data-rail-menu
            className="shrink-0 overflow-hidden"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 252, opacity: 1, transitionEnd: { overflow: "visible" } }}
            exit={{ width: 0, opacity: 0, overflow: "hidden" }}
            transition={{ duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }}
          >
            <div className="pointer-events-auto ml-2 w-[244px] p-2 panel">
              {open === "heat" ? <HeatMenu /> : open === "lens" ? <LensMenu /> : <KeysMenu />}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <Legends />
    </div>
  );
}

/** A group heading in the rail: a hairline when folded, its name when open. Same height either way so nothing jumps. */
function RailGroup({ label, expanded, first }: { label: string; expanded: boolean; first?: boolean }) {
  return (
    <div className={cn("relative h-4 shrink-0", !first && "mt-0.5")} aria-hidden>
      <span className={cn("absolute inset-x-2 top-1/2 h-px bg-line transition-opacity", expanded || first ? "opacity-0" : "opacity-100")} />
      <span className={cn("absolute top-0 left-2.5 text-[9.5px] leading-4 font-medium tracking-[0.07em] whitespace-nowrap text-faint uppercase transition-opacity", expanded ? "opacity-100" : "opacity-0")}>{label}</span>
    </div>
  );
}

function ToolButton({ label, hint, title, active, expanded, onClick, children }: { label: string; hint?: string; title: string; active?: boolean; expanded: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={expanded ? undefined : title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn("flex h-9 w-full shrink-0 items-center gap-2.5 rounded-[10px] px-[10px] text-ink-2 transition-colors [@media(max-height:780px)]:h-8 hover:bg-panel-3 pointer-coarse:h-11 pointer-coarse:px-[13px] [@media(max-height:780px)]:pointer-coarse:h-10", active && "bg-luna-soft text-luna-ink ring-1 ring-luna-line ring-inset hover:bg-luna-soft")}
    >
      <span className="shrink-0">{children}</span>
      <span className={cn("flex-1 text-left text-[12px] font-medium whitespace-nowrap transition-opacity duration-150", expanded ? "opacity-100" : "opacity-0")}>{label}</span>
      {hint ? <span className={cn("transition-opacity duration-150", expanded ? "opacity-100" : "opacity-0")}><Kbd>{hint}</Kbd></span> : null}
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

/** Legends for whatever map layer is on, in the toolbar's row just right of the rail (and its open menu). */
function Legends() {
  const heat = useTwin((s) => s.layers.heat);
  const lens = useTwin((s) => s.cvLens);
  const focus = useTwin((s) => s.focus);
  const selectedKind = useTwin((s) => (s.selectedId ? s.sim.assets[s.selectedId]?.kind : undefined));
  const showLens = focus === "GH" || selectedKind === "ROW" || selectedKind === "COMPARTMENT";
  if (!heat && !showLens) return null;
  return (
    <div data-legends className="ml-2 flex shrink-0 flex-col gap-2">
      {showLens ? <LensLegend lens={lens} /> : null}
      {heat ? (
        <div className="pointer-events-auto w-[260px] px-3 py-2.5 panel">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
            <Layers className="size-3.5 text-muted" /> {HEAT_INFO[heat].label} <span className="font-normal text-faint">· {HEAT_INFO[heat].unit}</span>
          </div>
          <div className="mt-2 h-2 rounded-full" style={{ background: HEAT_RAMP }} />
          <div className="mt-1 flex justify-between font-mono text-[9.5px] text-faint">
            <span>{formatNumber(HEAT_INFO[heat].range[0], heat === "vpd" ? 1 : 0)}</span>
            <span>{formatNumber((HEAT_INFO[heat].range[0] + HEAT_INFO[heat].range[1]) / 2, heat === "vpd" ? 1 : 0)}</span>
            <span>{formatNumber(HEAT_INFO[heat].range[1], heat === "vpd" ? 1 : 0)}</span>
          </div>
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
