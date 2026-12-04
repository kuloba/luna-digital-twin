import { motion } from "motion/react";
import { ChevronDown, CloudRain, CloudSnow, Cloudy, Haze, Pause, Play, Radar, SlidersHorizontal } from "lucide-react";
import { type ReactNode, useState } from "react";
import { create } from "zustand";
import { cn } from "@/lib/format";

/**
 * The weather control, after God's Eye View's Weather group (MIT, github.com/bilawalsidhu/gods-eye-view): each
 * observed layer is a row with a switch and one status line naming its source and how old it is, its settings
 * (opacity) under it, and one history timeline the satellite and radar move through together: drag back, Play,
 * Live. Here the layers are the Sites view's own: the GOES cloud field, the MRMS radar, the falling rain and snow,
 * and the haze.
 */

export interface WxLayer {
  on: boolean;
  /** 0–1. */
  amount: number;
}

export interface WxState {
  clouds: WxLayer;
  radar: WxLayer;
  precip: WxLayer;
  haze: WxLayer;
  /** Index into the history steps; undefined is live. */
  at?: number;
  playing: boolean;
  open: boolean;
  set: (p: Partial<Omit<WxState, "set">>) => void;
  layer: (k: LayerKey, p: Partial<WxLayer>) => void;
}

type LayerKey = "clouds" | "radar" | "precip" | "haze";

const KEY = "luna.sky.wx";
const DEFAULTS = { clouds: { on: true, amount: 1 }, radar: { on: true, amount: 0.6 }, precip: { on: true, amount: 1 }, haze: { on: true, amount: 1 } };

function load(): typeof DEFAULTS {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<typeof DEFAULTS>) : {};
    // The radar switch used to live on its own.
    if (!raw && localStorage.getItem("luna.sky.radar") === "0") v.radar = { on: false, amount: 0.6 };
    return { ...DEFAULTS, ...v };
  } catch {
    return DEFAULTS;
  }
}

function save(s: WxState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ clouds: s.clouds, radar: s.radar, precip: s.precip, haze: s.haze }));
  } catch {
    /* private window */
  }
}

export const useWx = create<WxState>((set, get) => ({
  ...load(),
  at: undefined,
  playing: false,
  open: false,
  set: (p) => set(p),
  layer: (k, p) => {
    set({ [k]: { ...get()[k], ...p } } as Partial<WxState>);
    save(get());
  },
}));

/** A layer's strength as the sky draws it (0 when switched off). */
export const wxAmount = (k: LayerKey, s: Pick<WxState, LayerKey> = useWx.getState()) => (s[k].on ? s[k].amount : 0);

const hm = (iso?: string) => {
  const d = iso ? new Date(iso) : undefined;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : undefined;
};

function ago(iso: string | undefined, now: number) {
  const d = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(d)) return undefined;
  const m = Math.max(0, Math.round((now - d) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h} h${m % 60 ? ` ${m % 60} min` : ""} ago`;
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn("relative h-[18px] w-[30px] shrink-0 rounded-full transition-colors", on ? "bg-select" : "bg-ink/15")}
    >
      <span className={cn("absolute top-[2px] size-[14px] rounded-full bg-white shadow-sm transition-[left]", on ? "left-[14px]" : "left-[2px]")} />
    </button>
  );
}

function Slider({ value, onChange, label, min = 0, max = 1, step = 0.01, className, disabled }: { value: number; onChange: (v: number) => void; label: string; min?: number; max?: number; step?: number; className?: string; disabled?: boolean }) {
  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className={cn("wx-range h-4 w-full cursor-pointer disabled:cursor-default disabled:opacity-40", className)}
      style={{ ["--wx-fill" as string]: `${((value - min) / (max - min)) * 100}%` }}
    />
  );
}

function Row({ icon, title, status, layer, k, children }: { icon: ReactNode; title: string; status: ReactNode; layer: WxLayer; k: LayerKey; children?: ReactNode }) {
  const setLayer = useWx((s) => s.layer);
  return (
    <div className="py-2.5">
      <div className="flex items-center gap-2.5">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-md ring-1 ring-line ring-inset", layer.on ? "bg-select-soft text-select-ink" : "bg-panel-3 text-faint")}>{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] leading-tight font-medium text-ink">{title}</div>
          <div className="truncate text-[11px] leading-tight text-muted">{status}</div>
        </div>
        <Switch on={layer.on} onChange={(on) => setLayer(k, { on })} label={title} />
      </div>
      {layer.on && children ? <div className="mt-2 pl-[38px]">{children}</div> : null}
    </div>
  );
}

function Amount({ k, label, layer, extra }: { k: LayerKey; label: string; layer: WxLayer; extra?: ReactNode }) {
  const setLayer = useWx((s) => s.layer);
  return (
    <div>
      <div className="flex items-center justify-between text-[11px] text-muted">
        <span>{label}</span>
        <span className="tabular-nums text-ink-2">{Math.round(layer.amount * 100)}%</span>
      </div>
      <Slider value={layer.amount} onChange={(amount) => setLayer(k, { amount })} label={`${label}`} />
      {extra}
    </div>
  );
}

export interface WeatherControlProps {
  /** The site whose weather the sky is showing. */
  siteName: string;
  /** Times of the scans on screen (ISO). */
  cloudsAt?: string;
  radarAt?: string;
  /** What the reading says is falling at the site, if anything. */
  falling?: "rain" | "snow";
  /** Visibility at the site (km). */
  visKm?: number;
  /** Whether the satellite and radar are live data (false: the scripted demo morning). */
  observed: boolean;
  /** History steps (ISO, oldest first); the step after the last is Live. */
  steps: string[];
  /** A history step whose frame is still on its way. */
  loading?: number;
  now: number;
}

export function WeatherControl({ siteName, cloudsAt, radarAt, falling, visKm, observed, steps, loading, now }: WeatherControlProps) {
  const s = useWx();
  const [settings, setSettings] = useState(false);
  const live = s.at === undefined;
  const idx = s.at ?? steps.length;
  const shownAt = live ? cloudsAt : steps[idx];
  const noObs = observed ? undefined : "Waiting for the satellite";
  const active = (["clouds", "radar", "precip", "haze"] as const).filter((k) => s[k].on).length;

  if (!s.open)
    return (
      <motion.button
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 8 }}
        type="button"
        onClick={() => s.set({ open: true })}
        className="control pointer-events-auto absolute bottom-9 left-4 flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium text-ink hover:bg-panel"
        title="Weather layers and history (W)"
      >
        <SlidersHorizontal className="size-3.5 text-ink-2" />
        Weather
        <span className="text-[11px] font-normal text-muted">
          {active} of 4 on · {live ? "Live" : hm(steps[idx])}
        </span>
        <span className={cn("size-1.5 rounded-full", live ? "bg-ok" : "bg-hist")} />
      </motion.button>
    );

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10, transition: { duration: 0.2 } }}
      className="panel pointer-events-auto absolute bottom-9 left-4 w-[300px] text-ink"
      role="region"
      aria-label="Weather"
    >
      <div className="flex items-center gap-2 px-3.5 pt-3">
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] font-medium tracking-[0.08em] text-muted uppercase">Weather</div>
          <div className="truncate text-[12px] text-ink-2">Over {siteName}</div>
        </div>
        <button type="button" onClick={() => setSettings((v) => !v)} aria-pressed={settings} title={settings ? "Hide settings" : "Show settings"} className={cn("grid size-7 place-items-center rounded-md hover:bg-ink/5", settings ? "text-select-ink" : "text-muted")}>
          <SlidersHorizontal className="size-3.5" />
        </button>
        <button type="button" onClick={() => s.set({ open: false })} title="Close (W)" className="grid size-7 place-items-center rounded-md text-muted hover:bg-ink/5">
          <ChevronDown className="size-4" />
        </button>
      </div>

      <div className="divide-y divide-line px-3.5">
        <Row k="clouds" layer={s.clouds} icon={<Cloudy className="size-3.5" />} title="Satellite clouds" status={noObs ?? `GOES infrared · ${hm(shownAt) ?? "latest scan"}`}>
          {settings ? <Amount k="clouds" label="Opacity" layer={s.clouds} /> : null}
        </Row>
        <Row k="radar" layer={s.radar} icon={<Radar className="size-3.5" />} title="Rain radar" status={noObs ?? `NWS MRMS mosaic · ${hm(live ? radarAt : shownAt) ?? "latest"}`}>
          {settings ? (
            <Amount
              k="radar"
              label="Opacity"
              layer={s.radar}
              extra={
                <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-muted">
                  light <span className="h-1.5 flex-1 rounded-full" style={{ background: "linear-gradient(90deg, #54dbeb, #338cfa, #4dd96b, #fad638, #f75c3d)" }} /> heavy
                </div>
              }
            />
          ) : null}
        </Row>
        <Row
          k="precip"
          layer={s.precip}
          icon={falling === "snow" ? <CloudSnow className="size-3.5" /> : <CloudRain className="size-3.5" />}
          title="Rain and snow"
          status={falling ? `${falling === "snow" ? "Snow" : "Rain"} falling at ${siteName}` : `Nothing falling at ${siteName}`}
        />
        <Row k="haze" layer={s.haze} icon={<Haze className="size-3.5" />} title="Haze" status={visKm ? `Visibility ${Math.round(visKm)} km at ${siteName}` : "Air between you and the ground"}>
          {settings ? <Amount k="haze" label="Strength" layer={s.haze} /> : null}
        </Row>
      </div>

      {/* History: the satellite and radar together, back over the last hours. */}
      <div className="border-t border-line px-3.5 pt-2.5 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!observed}
            onClick={() => s.set(s.playing ? { playing: false } : { playing: true, at: live ? 0 : s.at })}
            title={s.playing ? "Pause" : "Play the last 3 hours"}
            className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-canvas transition-opacity hover:opacity-85 disabled:opacity-30"
          >
            {s.playing ? <Pause className="size-3.5" fill="currentColor" /> : <Play className="ml-0.5 size-3.5" fill="currentColor" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-medium tabular-nums">{live ? "Live" : hm(steps[idx])}</span>
              <span className="truncate text-[11px] text-muted">
                {loading !== undefined ? "Loading scan…" : live ? (cloudsAt ? `scan ${ago(cloudsAt, now)}` : "latest scan") : ago(steps[idx], now)}
              </span>
            </div>
            <Slider value={idx} min={0} max={steps.length} step={1} disabled={!observed} label="Weather history" onChange={(v) => s.set({ at: v >= steps.length ? undefined : v, playing: false })} className="wx-history" />
          </div>
          <button
            type="button"
            disabled={live}
            onClick={() => s.set({ at: undefined, playing: false })}
            className={cn("flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium ring-1 ring-inset transition-colors", live ? "text-ok-ink ring-ok-line" : "text-ink ring-line-2 hover:bg-ink/5")}
          >
            <span className={cn("size-1.5 rounded-full", live ? "bg-ok" : "bg-faint")} />
            Live
          </button>
        </div>
        <div className="mt-1 flex justify-between pr-[52px] pl-9 text-[10px] text-faint tabular-nums">
          <span>{hm(steps[0])}</span>
          <span>now</span>
        </div>
      </div>
    </motion.div>
  );
}
