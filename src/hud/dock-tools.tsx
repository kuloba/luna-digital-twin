import { Crosshair, Navigation, Route, Waypoints } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { HEAT_RAMP_CSS, SENSOR_COUNT } from "@/sim/climate-field";
import { HEAT_INFO } from "@/sim/climate-field";
import { CUCUMBER_STAGES, RIPENESS_STAGES } from "@/sim/cv";
import { useTwin } from "@/sim/store";
import { HEAT_LABEL, LENS_LABEL, settingsOf, TOOLS, type HeatMetric, type Lens, type ToolKey } from "@/sim/tools";
import { CucumberIcon, TomatoIcon } from "./fruit-icons";

/**
 * The strip along the top of a dock tool: what powers it, the overlay it puts
 * on the twin (heat map metric, crop vision lens) with that overlay's legend,
 * and its switches. This is where the heat map and crop vision menus live in
 * the dock looks: the dock is the toolbelt, the twin shows what the tool sees.
 */

export const STRIP_H = 40;
const HEAT_RAMP = HEAT_RAMP_CSS;

export function ToolStrip({ tool }: { tool: ToolKey }) {
  const spec = TOOLS[tool];
  const map = useTwin((s) => s.toolSettings);
  const set = useTwin((s) => s.setToolSetting);
  const open = useTwin((s) => s.openTool);
  const s = settingsOf(tool, map);
  return (
    <div data-tool-strip className="flex items-center gap-3 px-3.5" style={{ height: STRIP_H }}>
      <span data-tool-source className="flex min-w-0 shrink items-center gap-1.5 text-[11px] whitespace-nowrap text-faint" title={`Powered by ${spec.source}`}>
        <span className="size-1.5 shrink-0 rounded-full bg-ok" />
        {spec.partner === "priva" ? (
          <>
            <span className="truncate">Provided by</span>
            <PrivaMark />
          </>
        ) : (
          <span className="truncate">{spec.source}</span>
        )}
      </span>
      {spec.heats ? (
        <Group label="Heat map">
          <Seg<HeatMetric | null> options={tool === "climate" ? spec.heats : [...spec.heats, null]} value={s.heat ?? null} label={(k) => (k ? HEAT_LABEL[k] : "Off")} onPick={(k) => set(tool, { heat: k })} />
          {s.heat ? <HeatLegend heat={s.heat} /> : null}
        </Group>
      ) : null}
      {spec.lenses ? (
        <Group label="Crop vision">
          <Seg<Lens | null> options={[...spec.lenses, null]} value={s.lens ?? null} label={(k) => (k ? LENS_LABEL[k] : "Off")} onPick={(k) => set(tool, { lens: k })} />
          {s.lens ? <LensLegend lens={s.lens} /> : null}
        </Group>
      ) : null}
      <span className="flex-1" />
      {spec.defaults.flows !== undefined ? (
        <Toggle on={!!s.flows} onClick={() => set(tool, { flows: !s.flows })} icon={<Waypoints />} label="Flows" title="Show material flows in the twin" />
      ) : null}
      {spec.defaults.trace !== undefined ? (
        <Toggle on={!!s.trace} onClick={() => set(tool, { trace: !s.trace })} icon={<Route />} label="Trace" title="Trace the batch's route in the twin" />
      ) : null}
      <Toggle on={s.fly} onClick={() => set(tool, { fly: !s.fly })} icon={<Navigation />} label="Follow" title={s.fly ? "Picking this tool flies the camera to its place (click to stop)" : "Picking this tool leaves the camera where it is (click to fly)"} />
      <button type="button" data-tool-btn onClick={() => open(tool, { fly: true })} className="flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] text-ink-2 [&>svg]:size-3.5" title="Frame this tool's place now">
        <Crosshair />
        Frame
      </button>
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 shrink-0 items-center gap-2">
      <span className="text-[11px] whitespace-nowrap text-muted">{label}</span>
      {children}
    </span>
  );
}

function Seg<K extends string | null>({ options, value, label, onPick }: { options: K[]; value: K; label: (k: K) => string; onPick: (k: K) => void }) {
  return (
    <span data-tool-seg role="radiogroup" className="flex shrink-0 items-center gap-0.5 rounded-full p-0.5">
      {options.map((k) => (
        <button key={String(k)} type="button" role="radio" aria-checked={value === k} data-on={value === k || undefined} onClick={() => onPick(k)} className="h-6 rounded-full px-2.5 text-[11.5px] whitespace-nowrap">
          {label(k)}
        </button>
      ))}
    </span>
  );
}

function Toggle({ on, onClick, icon, label, title }: { on: boolean; onClick: () => void; icon: ReactNode; label: string; title: string }) {
  return (
    <button type="button" data-tool-btn data-on={on || undefined} aria-pressed={on} onClick={onClick} title={title} className="flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] [&>svg]:size-3.5">
      {icon}
      {label}
    </button>
  );
}

function HeatLegend({ heat }: { heat: HeatMetric }) {
  const info = HEAT_INFO[heat];
  // Each space is painted against its own band, so the legend reads as limits, not one site-wide scale.
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-faint" title={`${info.label} from ${SENSOR_COUNT} sensors, blended between them. Each space is painted against its own band: green on target, deep blue running low, deep red running high (full colour at 60 % of the way to the alarm limits).`}>
      Low
      <span className="h-1.5 w-[96px] rounded-full" style={{ background: HEAT_RAMP }} />
      High · {SENSOR_COUNT} sensors
    </span>
  );
}

function LensLegend({ lens }: { lens: Lens }) {
  if (lens === "ripeness")
    return (
      <span className="flex shrink-0 items-center gap-2">
        <span className="flex items-center" title={`Tomatoes: ${RIPENESS_STAGES.map((s) => s.label).join(" → ")}`}>
          {RIPENESS_STAGES.map((s) => (
            <TomatoIcon key={s.label} color={s.color} size={15} />
          ))}
        </span>
        <span className="flex items-center" title={`Cucumbers: ${CUCUMBER_STAGES.map((s) => s.label).join(" → ")}`}>
          {CUCUMBER_STAGES.map((s) => (
            <CucumberIcon key={s.label} color={s.color} size={15} />
          ))}
        </span>
      </span>
    );
  if (lens === "yield")
    return (
      <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-faint">
        0.5
        <span className="h-1.5 w-[80px] rounded-full" style={{ background: "linear-gradient(90deg,#e8eef4,#1f8a4c)" }} />
        1.7 kg/m² in 7 d
      </span>
    );
  const dots: [string, string][] =
    lens === "pests"
      ? [
          ["#e59b1a", "Whitefly / mildew"],
          ["#dc4a3d", "Botrytis"],
        ]
      : [
          ["#5b8fd6", "Behind"],
          ["#3f9a56", "On target"],
          ["#d9a43c", "Stretched"],
        ];
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-[10.5px] whitespace-nowrap text-muted">
      {dots.map(([c, l]) => (
        <span key={l} className={cn("flex items-center gap-1")}>
          <span className="size-2 rounded-full" style={{ background: c }} />
          {l}
        </span>
      ))}
    </span>
  );
}

/**
 * Priva's logo, redrawn as a small mark: the wordmark knocked out of a filled
 * box with "VΛ" in an inner panel. Drawn in currentColor so it reads in every
 * look, light or dark.
 */
function PrivaMark() {
  const id = useId();
  return (
    <svg viewBox="0 0 50 16" className="h-[12px] w-auto shrink-0 text-muted" role="img" aria-label="Priva">
      <mask id={id}>
        <rect width="50" height="16" fill="#fff" />
        <g fill="none" stroke="#000" strokeWidth="1.9" strokeLinejoin="round">
          <path d="M5 12.2V4h3.2a2.1 2.1 0 0 1 0 4.2H5" />
          <path d="M12.6 12.2V4h3.2a2.1 2.1 0 0 1 0 4.2h-3.2M15.6 8.2l2.6 4" />
          <path d="M21.8 4v8.2" />
        </g>
        <rect x="25.5" y="2" width="22.5" height="12" rx="0.6" fill="#000" />
      </mask>
      <rect width="50" height="16" rx="2" fill="currentColor" mask={`url(#${id})`} />
      <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
        <path d="M28.6 4.2l3.1 7.6 3.1-7.6" />
        <path d="M38.2 11.8l3.1-7.6 3.1 7.6" />
      </g>
    </svg>
  );
}
