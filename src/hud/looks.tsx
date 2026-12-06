import type { ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { formatNumber } from "@/lib/format";
import { useLook } from "@/lib/look";
import { ZONE_BY_ID } from "@/sim/layout";
import { useTwin } from "@/sim/store";

/**
 * The parts of the whole-app looks that need their own structure (everything
 * that is only styling lives in src/looks.css):
 *
 * - Scan: a readout at the head of the data column, key/value rows and four
 *   hairline traces, as on a survey instrument.
 * - Ember, Halo and Pulse share their structure in src/hud/dock.tsx.
 */

/* ------------------------------------------------------------------ */
/* Scan                                                                */
/* ------------------------------------------------------------------ */

/** A raw hairline trace with a square at the latest value (no fill, no smoothing: it should look measured). */
function Trace({ data, width = 300, height = 44 }: { data: number[]; width?: number; height?: number }) {
  if (data.length < 2) return <svg width={width} height={height} />;
  let lo = Math.min(...data);
  let hi = Math.max(...data);
  if (hi - lo < 1e-6) (hi += 1), (lo -= 1);
  const pad = 4;
  const x = (i: number) => (i / (data.length - 1)) * (width - 8);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);
  const d = data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const lx = x(data.length - 1);
  const ly = y(data[data.length - 1]);
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block overflow-visible">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <rect x={lx - 2.5} y={ly - 2.5} width={5} height={5} fill="currentColor" />
    </svg>
  );
}

/** A deterministic jitter so short histories still read as measured data. */
function grain(data: number[], amt: number) {
  return data.map((v, i) => v + Math.sin(i * 12.9898 + v) * amt * 0.5 + Math.sin(i * 3.1 + 1.7) * amt * 0.3);
}

export function ScanReadout() {
  const look = useLook();
  const focus = useTwin((s) => s.focus);
  const selectedId = useTwin((s) => s.selectedId);
  const k = useTwin((s) => s.sim.kpis);
  const vpd = useTwin((s) => s.sim.assets.G2?.metrics.vpd);
  const tank = useTwin((s) => s.sim.assets["TANK-B"]?.metrics.level);
  const cv = useTwin((s) => s.sim.cv);
  const viewDays = useTwin((s) => s.viewDays);
  if (look !== "scan") return null;
  const scanned = Object.keys(cv.G1.plants).length + Object.keys(cv.G2.plants).length + Object.keys(cv.G3.plants).length;
  const t = new Date(clockNow() + viewDays * 86_400_000);
  const rows: [string, ReactNode][] = [
    ["Site", "Kent CEA"],
    ["Place", focus === "SITE" ? "Campus" : ZONE_BY_ID[focus].short],
    ["Object", selectedId ?? "—"],
    ["Plants scanned", formatNumber(scanned, 0)],
    ["Clock", `${t.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} ${t.toLocaleTimeString("en-GB", { hour12: false })}`],
  ];
  const traces = [
    { label: "Yield harvested", sub: "kg · today", value: formatNumber(k.yieldTodayKg, 0), data: grain(k.history.yieldTodayKg.slice(-60), (k.yieldPlanKg || 1) * 0.004) },
    { label: "Grade-A pack-out", sub: "% · 30 days", value: formatNumber(k.gradeA, 1), data: grain(k.history.gradeA.slice(-60), 0.25) },
    vpd ? { label: "VPD · G2", sub: "kPa · live", value: formatNumber(vpd.value, 2), data: vpd.history.slice(-60) } : undefined,
    tank ? { label: "Stock tank B", sub: "% full · live", value: formatNumber(tank.value, 0), data: grain(tank.history.slice(-60), 0.4) } : undefined,
  ].filter(Boolean) as { label: string; sub: string; value: string; data: number[] }[];
  return (
    <div data-scan-readout className="shrink-0 border-b border-line">
      <dl className="flex flex-col px-4 pt-1">
        {rows.map(([kk, v]) => (
          <div key={kk} className="flex h-[27px] items-center justify-between border-b border-line font-mono text-[10px] tracking-[0.04em] uppercase last:border-b-0">
            <dt className="text-ink-2">{kk}</dt>
            <dd className="truncate text-muted">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-x-5 gap-y-3 px-4 pt-3 pb-4">
        {traces.map((tr) => (
          <div key={tr.label} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 font-mono text-[9.5px] tracking-[0.04em] uppercase">
              <span className="truncate text-ink">{tr.label}</span>
              <span className="text-ink tabular">{tr.value}</span>
            </div>
            <div className="font-mono text-[9px] tracking-[0.04em] text-faint uppercase">{tr.sub}</div>
            <div className="mt-1 text-ink">
              <Trace data={tr.data} height={34} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Film grain and a warm key glow over the twin; static, so it costs one composited layer. */
export function LookAtmosphere() {
  const look = useLook();
  if (look === "ember") return <div data-ember-atmos aria-hidden className="pointer-events-none absolute inset-0 z-[1]" />;
  if (look === "scan") return <div data-scan-atmos aria-hidden className="pointer-events-none absolute inset-0 z-[1]" />;
  if (look === "halo") return <div data-halo-atmos aria-hidden className="pointer-events-none absolute inset-0 z-[1]" />;
  if (look === "pulse") return <div data-pulse-atmos aria-hidden className="pointer-events-none absolute inset-0 z-[1]" />;
  return null;
}

/** Field: the shift on the app bar, the way a production floor counts time. */
export function ShiftChip() {
  const look = useLook();
  const tick = useTwin((s) => s.sim.tick);
  void tick;
  if (look !== "field") return null;
  const d = new Date(clockNow());
  const h = d.getHours() + d.getMinutes() / 60;
  const day = h >= 6 && h < 18;
  const end = day ? 18 : h >= 18 ? 30 : 6;
  const left = end - h;
  const hh = Math.floor(left);
  const mm = Math.round((left - hh) * 60);
  const pct = ((12 - left) / 12) * 100;
  return (
    <div data-shift-chip className="flex h-9 shrink-0 items-center gap-2.5 rounded-[5px] bg-[rgb(255_255_255/0.08)] px-3 ring-1 ring-[rgb(255_255_255/0.14)] ring-inset max-[1500px]:hidden">
      <div className="flex flex-col leading-none">
        <span className="text-[10px] font-semibold tracking-[0.06em] text-[#b5bfcb] uppercase">{day ? "Day shift" : "Night shift"} · {day ? "06–18" : "18–06"}</span>
        <span className="mt-1 text-[12px] font-medium whitespace-nowrap text-white tabular">
          {hh} h {String(mm).padStart(2, "0")} m left · 14 on site
        </span>
      </div>
      <span className="relative h-[22px] w-[4px] overflow-hidden rounded-full bg-[rgb(255_255_255/0.18)]">
        <span className="absolute inset-x-0 bottom-0 rounded-full bg-[#7ee2a8]" style={{ height: `${pct}%` }} />
      </span>
    </div>
  );
}
