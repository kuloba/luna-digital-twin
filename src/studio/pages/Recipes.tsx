import { Eye, Thermometer } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { cn } from "@/lib/format";
import { clockNow } from "@/lib/clock";
import { twin, useTwin } from "@/sim/store";
import type { SimState } from "@/sim/types";
import { travel } from "@/sim/timetravel";
import { Btn, GroupHead, ListRow, Page, Select, Split, StatStrip } from "@/studio/kit";
import { ops } from "@/studio/ops";
import {
  METRIC_INFO,
  PERIOD_LABEL,
  PERIOD_ORDER,
  ROOMS,
  ROOM_IDS,
  SAFE_BAND,
  SIM_KEY,
  appliedRecipe,
  curveFor,
  dliOf,
  hourOf,
  periodHours,
  simMetric,
  targetAt,
  useRecipes,
  vpdFor,
  type Period,
  type Recipe,
  type RecipeMetric,
  type RoomId,
} from "@/studio/data/recipes";
import { goTo } from "@/studio/state";
import type { PageProps } from "@/studio/registry";

/** Climate recipes: the day's target curve for each space, drafts for changes, and asking Adam or Dev to approve. */

const METRIC_ORDER: RecipeMetric[] = ["temp", "rh", "co2", "light"];
const WORDS: Record<RecipeMetric, string> = { temp: "air temperature", rh: "humidity", co2: "CO₂", light: "light" };
/** Values the inputs accept. Anything outside is refused, not saved. */
const LIMITS: Record<RecipeMetric, [number, number]> = { temp: [5, 35], rh: [20, 100], co2: [200, 3000], light: [0, 1000] };
const SAMPLE_MS = 90_000;

const fmt = (v: number, digits = 0) => v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const isRoom = (p: string | undefined): p is RoomId => !!p && (ROOM_IDS as string[]).includes(p);
const same = (x: number, y: number) => Math.abs(x - y) < 1e-9;
const sameRecipe = (a: Recipe, b: Recipe) => METRIC_ORDER.every((m) => PERIOD_ORDER.every((p) => same(a[m][p], b[m][p])));
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const windowText = (room: RoomId, p: Period) => {
  const w = ROOMS[room].windows[p];
  const f = (h: number) => {
    const m = Math.round(h * 60) % (24 * 60);
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  return `${f(w.start)} to ${f(w.end)}`;
};

/** Live clock for the page: re-renders each second on the demo clock. */
function useClock() {
  const [now, setNow] = useState(() => clockNow());
  useEffect(() => {
    const t = window.setInterval(() => setNow(clockNow()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** Out-of-band messages for a room, from the sim's own bands. */
function outOfBand(sim: SimState, room: RoomId) {
  const out: { metric: RecipeMetric; text: string }[] = [];
  for (const m of METRIC_ORDER) {
    const x = simMetric(sim, room, m);
    if (!x) continue;
    if (x.value > x.high || x.value < x.low) {
      const info = METRIC_INFO[m];
      const above = x.value > x.high;
      const limit = above ? x.high : x.low;
      // One more decimal when rounding would make the reading and the limit look the same.
      const d = fmt(x.value, info.digits) === fmt(limit, info.digits) ? info.digits + 1 : info.digits;
      out.push({
        metric: m,
        text: `${info.short} ${fmt(x.value, d)} ${info.unit}, ${above ? "above" : "below"} the ${fmt(limit, info.digits)} ${info.unit} band`,
      });
    }
  }
  return out;
}

function firstOutOfBand(sim: SimState): RoomId {
  return ROOM_IDS.find((r) => outOfBand(sim, r).length > 0) ?? "V1";
}

/** Plain-words changes from one recipe to another, computed from the numbers. */
function changeLines(room: RoomId, a: Recipe, c: Recipe): string[] {
  const out: string[] = [];
  for (const p of PERIOD_ORDER) {
    const label = PERIOD_LABEL[p];
    for (const m of METRIC_ORDER) {
      if (same(a[m][p], c[m][p])) continue;
      const info = METRIC_INFO[m];
      out.push(`${label} ${WORDS[m]} goes from ${fmt(a[m][p], info.digits)} to ${fmt(c[m][p], info.digits)} ${info.unit}.`);
    }
    if (!same(a.temp[p], c.temp[p]) || !same(a.rh[p], c.rh[p])) {
      const va = vpdFor(a, p);
      const vc = vpdFor(c, p);
      if (Math.abs(va - vc) >= 0.005) out.push(`${label} VPD goes from ${fmt(va, 2)} to ${fmt(vc, 2)} kPa at those temperatures and humidities.`);
    }
  }
  if (!PERIOD_ORDER.every((p) => same(a.light[p], c.light[p]))) {
    const hours = PERIOD_ORDER.filter((p) => c.light[p] > 0).reduce((s, p) => s + periodHours(room, p), 0);
    out.push(`Daily light goes from ${fmt(dliOf(room, a.light), 1)} to ${fmt(dliOf(room, c.light), 1)} mol/m²/d over ${fmt(hours, 1)} h of light.`);
  }
  return out;
}

/** Values outside the crop's safe band. Light at 0 is lights off and is not checked. */
function safeWarnings(room: RoomId, c: Recipe): string[] {
  const crop = ROOMS[room].crop;
  const out: string[] = [];
  for (const m of METRIC_ORDER) {
    for (const p of PERIOD_ORDER) {
      const v = c[m][p];
      if (m === "light" && v === 0) continue;
      const [lo, hi] = SAFE_BAND[crop][m];
      if (v < lo || v > hi) {
        const info = METRIC_INFO[m];
        out.push(`${PERIOD_LABEL[p]} ${WORDS[m]} ${fmt(v, info.digits)} ${info.unit} is outside the ${lo} to ${hi} ${info.unit} safe band for ${crop.toLowerCase()}.`);
      }
    }
  }
  return out;
}

/**
 * The last hour of readings: the sim's history reconstruction (40 samples, 90 s apart), shifted so it ends on the
 * live reading. The reconstruction keeps its shape; the offset keeps it agreeing with the number on the page.
 */
function lastHour(live: SimState, room: RoomId, m: RecipeMetric, anchor: number, reading: number) {
  const hist = live.assets[room]?.metrics[SIM_KEY[m]]?.history ?? [];
  if (hist.length < 2) return [] as { i: number; v: number }[];
  const offset = reading - hist[hist.length - 1];
  const pts = new Map<number, number>();
  for (let j = 0; j <= 60; j++) {
    const t = anchor - j * 60_000;
    const f = Math.max(0, hist.length - 1 - (j * 60_000) / SAMPLE_MS);
    const i0 = Math.floor(f);
    const i1 = Math.min(hist.length - 1, i0 + 1);
    const w = f - i0;
    const v = hist[i0] * (1 - w) + hist[i1] * w + offset;
    pts.set(Math.floor(hourOf(t) * 60) % 1440, v);
  }
  return [...pts.entries()].map(([i, v]) => ({ i, v })).sort((a, b) => a.i - b.i);
}

/* ------------------------------------------------------------------ */
/* Chart                                                               */
/* ------------------------------------------------------------------ */

function useWidth(ref: RefObject<HTMLDivElement | null>) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function niceScale(lo: number, hi: number, ticks = 4) {
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / (ticks - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}

function DayChart({
  applied,
  draft,
  actual,
  band,
  nowMin,
  nowValue,
  metric,
  zeroFloor,
  digits,
}: {
  applied: number[];
  draft: number[] | null;
  actual: { i: number; v: number }[];
  band: [number, number];
  nowMin: number;
  nowValue: number;
  metric: RecipeMetric;
  zeroFloor: boolean;
  digits: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const W = useWidth(ref);
  const [hover, setHover] = useState<number | null>(null);
  const H = 200;
  const padL = 52, padR = 16, padT = 26, padB = 26;
  const unit = METRIC_INFO[metric].unit;
  const all = [...applied, ...(draft ?? []), ...actual.map((a) => a.v), ...band];
  if (zeroFloor) all.push(0);
  const sc = niceScale(Math.min(...all), Math.max(...all));
  const pad = (sc.hi - sc.lo) * 0.04;
  const lo = sc.lo - (zeroFloor && sc.lo === 0 ? 0 : pad);
  const hi = sc.hi + pad;
  const iw = Math.max(0, W - padL - padR);
  const ih = H - padT - padB;
  const x = (i: number) => padL + (i / 1440) * iw;
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * ih;
  const ticks = Array.from({ length: Math.round((sc.hi - sc.lo) / sc.step) + 1 }, (_, k) => sc.lo + k * sc.step);
  const line = (vals: number[]) => vals.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const actualPath = actual.reduce<string>((d, p, k) => {
    const prev = actual[k - 1];
    const joined = prev && p.i - prev.i === 1;
    return `${d}${joined ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`;
  }, "");
  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const m = Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * 1440 - 0.5);
    setHover(Math.min(1439, Math.max(0, m)));
  };
  const hv = hover != null ? actual.find((a) => a.i === hover) : undefined;
  const legendAppliedLabel = draft ? "In force" : "Recipe";
  const hoverText = hover != null ? `${String(Math.floor(hover / 60)).padStart(2, "0")}:${String(hover % 60).padStart(2, "0")}` : null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
        <span className="flex items-center gap-1.5">
          {draft ? <span className="h-0 w-4 border-t-2 border-dashed border-current text-faint" /> : <span className="h-0.5 w-4 rounded-full bg-current text-select-ink" />}
          {legendAppliedLabel}
        </span>
        {draft ? (
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-current text-select-ink" />
            Draft
          </span>
        ) : null}
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-current text-ink" />
          Last hour
        </span>
        <span className="ml-auto font-mono text-[12px] tabular-nums text-ink-2">
          {hoverText ? (
            <>
              {hoverText} · {fmt(applied[hover!], digits)}
              {draft ? ` · draft ${fmt(draft[hover!], digits)}` : ""}
              {hv ? ` · reading ${fmt(hv.v, digits)}` : ""} {unit}
            </>
          ) : (
            <span className="whitespace-nowrap text-muted">Move across the chart to read a time</span>
          )}
        </span>
      </div>
      <div ref={ref} className="relative w-full" style={{ height: H }}>
        {W > 0 ? (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Target curve for ${METRIC_INFO[metric].label.toLowerCase()} over 24 hours, with the last hour of readings`}>
            <rect x={padL} width={iw} y={y(band[1])} height={Math.max(0, y(band[0]) - y(band[1]))} className="fill-panel-3" />
            {ticks.map((g) => (
              <g key={g}>
                <line x1={padL} x2={padL + iw} y1={y(g)} y2={y(g)} className="stroke-line" />
                <text x={padL - 8} y={y(g) + 4} textAnchor="end" className="fill-faint font-mono text-[11px] tabular-nums">
                  {fmt(g, sc.step < 1 ? 1 : 0)}
                </text>
              </g>
            ))}
            {[0, 6, 12, 18, 24].map((h) => (
              <text key={h} x={x(h * 60)} y={H - 7} textAnchor={h === 0 ? "start" : h === 24 ? "end" : "middle"} className="fill-muted text-[11px] tabular-nums">
                {String(h % 24).padStart(2, "0")}:00
              </text>
            ))}
            <line x1={x(nowMin)} x2={x(nowMin)} y1={padT} y2={padT + ih} className="stroke-muted" strokeDasharray="3 3" />
            <text x={x(nowMin)} y={padT - 8} textAnchor="middle" className="fill-ink text-[11px] font-medium">
              Now
            </text>
            <path d={line(applied)} fill="none" stroke="currentColor" strokeWidth={draft ? 1.5 : 2.25} strokeLinejoin="round" strokeDasharray={draft ? "5 4" : undefined} className={draft ? "text-faint" : "text-select-ink"} />
            {draft ? <path d={line(draft)} fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinejoin="round" className="text-select-ink" /> : null}
            {actualPath ? <path d={actualPath} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="text-ink" /> : null}
            <circle cx={x(nowMin)} cy={y(nowValue)} r={4} strokeWidth={2} stroke="currentColor" className="fill-panel text-ink" />
            {hover != null ? <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} className="stroke-ink-2" /> : null}
            <rect x={padL} y={0} width={iw} height={H} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Recipes({ param, onClose }: PageProps) {
  const sim = useTwin((s) => s.sim);
  const now = useClock();
  const drafts = useRecipes((s) => s.drafts);
  const working = useRecipes((s) => s.working);
  const [room, setRoom] = useState<RoomId>(() => (isRoom(param) ? param : firstOutOfBand(twin().sim)));
  const [metric, setMetric] = useState<RecipeMetric>("temp");
  const [ver, setVer] = useState(0);
  const [bad, setBad] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [copyTo, setCopyTo] = useState<RoomId | null>(null);

  useEffect(() => {
    if (isRoom(param)) setRoom(param);
  }, [param]);

  const applied = useMemo(() => appliedRecipe(sim, room), [sim, room]);
  const saved = drafts[room];
  const unsaved = working[room] ?? null;
  const cur: Recipe | null = unsaved ?? saved?.values ?? null;
  const changed = cur != null && !sameRecipe(cur, applied);
  const shown = cur ?? applied;
  const status = unsaved ? "Not saved" : saved?.status === "waiting" ? "Waiting for Adam or Dev" : saved ? "Saved draft" : null;

  // The sim keeps 90 s of readings; the history reconstruction gives the last hour. Recomputed every 90 s.
  const bucket = Math.floor(now / SAMPLE_MS);
  const history = useMemo(() => {
    const anchor = clockNow();
    return { anchor, live: travel(twin().sim, 0, anchor) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucket]);

  const info = METRIC_INFO[metric];
  const sm = simMetric(sim, room, metric);
  const band: [number, number] = sm ? [sm.low, sm.high] : [0, 1];
  const reading = sm?.value ?? 0;
  const hour = hourOf(now);
  const nowMin = Math.floor(hour * 60);
  const targetNow = targetAt(room, applied[metric], metric, hour);
  const outside = sm ? reading > sm.high || reading < sm.low : false;
  const diff = reading - targetNow;
  const tol = (band[1] - band[0]) * 0.25;
  const following = Math.abs(diff) <= tol;

  const appliedCurve = useMemo(() => curveFor(room, applied[metric], metric), [room, applied, metric]);
  const draftCurve = useMemo(() => (changed && cur ? curveFor(room, cur[metric], metric) : null), [changed, cur, room, metric]);
  const actual = useMemo(() => lastHour(history.live, room, metric, history.anchor, reading), [history, room, metric, reading]);

  const lines = cur && changed ? changeLines(room, applied, cur) : [];
  const warnings = cur ? safeWarnings(room, cur) : [];

  const tabValue = (m: RecipeMetric) => {
    const x = simMetric(sim, room, m);
    return x ? { text: `${fmt(x.value, METRIC_INFO[m].digits)} ${METRIC_INFO[m].unit}`, out: x.value > x.high || x.value < x.low } : { text: "No data", out: false };
  };

  const onValue = (p: Period, raw: string) => {
    const v = Number(raw);
    const [lo, hi] = LIMITS[metric];
    if (raw.trim() === "" || !Number.isFinite(v) || v < lo || v > hi) {
      setBad(p);
      return;
    }
    setBad(null);
    useRecipes.getState().edit(room, applied, metric, p, v);
    setNote(null);
  };

  const save = () => {
    useRecipes.getState().save(room);
    setNote(`Draft saved on this device for ${room}. The room has not changed.`);
  };

  const ask = () => {
    if (!cur || !changed) return;
    const summary = lines.slice(0, 3).join(" ");
    const taskId = ops().addTask({
      title: `Approve climate recipe for ${room}`,
      kind: "crop work",
      target: room,
      dueAt: clockNow() + 4 * 3_600_000,
      estMin: 15,
      note: `Draft, not applied. ${summary}`,
    });
    ops().log(`Asked Adam or Dev to approve a climate recipe draft for ${room}. The room has not changed.`, room);
    useRecipes.getState().ask(room, taskId);
    setNote(`Sent to Adam or Dev. Added as a task. ${room} has not changed.`);
  };

  const discard = () => {
    useRecipes.getState().discard(room);
    setVer((v) => v + 1);
    setBad(null);
    setNote(`Draft discarded. ${room} keeps following the recipe in force.`);
  };

  const copy = () => {
    if (!copyTo) return;
    useRecipes.getState().copyAsDraft(copyTo, shown, room);
    setNote(`Copied to ${copyTo} as a draft. ${copyTo} has not changed.`);
  };

  const outRooms = ROOM_IDS.filter((r) => outOfBand(sim, r).length > 0);
  const inBandText = (ids: RoomId[]) => `${ids.filter((r) => !outRooms.includes(r)).length} of ${ids.length} in band`;
  const roomsRow = (ids: RoomId[]) =>
    ids.map((r) => {
      const oob = outOfBand(sim, r);
      const t = simMetric(sim, r, "temp");
      return (
        <ListRow
          key={r}
          title={ROOMS[r].name}
          value={t ? `${fmt(t.value, 1)} °C` : "No data"}
          tone={oob.length ? "warn" : "neutral"}
          note={oob.length ? oob[0].text : undefined}
          selected={r === room}
          onClick={() => {
            setRoom(r);
            setMetric("temp");
            setBad(null);
            setCopyTo(null);
            setNote(null);
          }}
        />
      );
    });

  const others = ROOM_IDS.filter((r) => r !== room);
  const hoursOfLight = PERIOD_ORDER.filter((p) => shown.light[p] > 0).reduce((s, p) => s + periodHours(room, p), 0);

  return (
    <Page icon={<Thermometer className="size-5" />} title="Climate recipes" meta="Setpoints through the day" onClose={onClose} flush>
      <Split
        sideWidth={300}
        side={
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            <GroupHead label="Grow rooms" figure={inBandText(["V1", "V2"])} />
            {roomsRow(["V1", "V2"])}
            <GroupHead label="Glasshouses" figure={inBandText(["G1", "G2", "G3"])} />
            {roomsRow(["G1", "G2", "G3"])}
          </div>
        }
      >
        <div className="flex flex-col gap-3.5 px-5 pt-4 pb-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="studio-serif text-[24px] leading-tight text-ink">{ROOMS[room].name}</h3>
              <p className="mt-1 text-[13px] text-muted">
                {ROOMS[room].crop} · {ROOMS[room].lightsNote}
              </p>
            </div>
            <Btn kind="quiet" icon={<Eye />} onClick={() => goTo({ asset: room })}>
              Show in twin
            </Btn>
          </div>

          <div role="tablist" aria-label="Metric" className="flex flex-wrap gap-x-7 gap-y-2 border-b border-line">
            {METRIC_ORDER.map((m) => {
              const t = tabValue(m);
              const on = m === metric;
              return (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setMetric(m);
                    setBad(null);
                  }}
                  className="relative flex flex-col items-start gap-0.5 rounded-[6px] px-0.5 pt-1 pb-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-select-line"
                >
                  <span className={cn("text-[13px]", on ? "font-medium text-ink" : "text-muted hover:text-ink")}>{METRIC_INFO[m].short}</span>
                  <span className={cn("font-mono text-[12.5px] tabular-nums", t.out ? "text-warn-ink" : "text-ink-2")}>{t.text}</span>
                  {on ? <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-solid" /> : null}
                </button>
              );
            })}
          </div>

          <StatStrip
            items={[
              { label: `Target at ${hhmm(now)}`, value: fmt(targetNow, info.digits), unit: info.unit },
              { label: "Reading now", value: fmt(reading, info.digits), unit: info.unit, tone: outside ? "warn" : "neutral" },
              { label: "Band", value: sm ? `${fmt(band[0], info.digits)} to ${fmt(band[1], info.digits)}` : "No data", unit: info.unit },
              {
                label: "Following the recipe",
                value: following ? "Yes" : "No",
                tone: following ? "neutral" : "warn",
                hint: following ? "Within a quarter of the band" : `${fmt(Math.abs(diff), info.digits)} ${info.unit} ${diff > 0 ? "above" : "below"} target`,
              },
            ]}
          />

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
          <section className="panel p-5" aria-label={`${info.label} over the day`}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h4 className="text-[13px] font-medium text-ink">{info.label} over 24 hours</h4>
              <span className="text-[12px] text-muted">{info.unit}</span>
            </div>
            <DayChart
              applied={appliedCurve}
              draft={draftCurve}
              actual={actual}
              band={band}
              nowMin={nowMin}
              nowValue={targetNow}
              metric={metric}
              zeroFloor={metric === "light"}
              digits={info.digits}
            />
          </section>

          <section aria-label="Periods" className="panel self-start overflow-hidden">
            <div className={cn("grid gap-2.5 border-b border-line px-4 py-2.5 text-[11.5px] font-medium tracking-[0.04em] text-faint uppercase", changed ? "grid-cols-[72px_minmax(0,1fr)_64px_96px]" : "grid-cols-[72px_minmax(0,1fr)_96px]")}>
              <span>Period</span>
              <span>Hours</span>
              {changed ? <span className="text-right">In force</span> : null}
              <span className="text-right">Value</span>
            </div>
            {PERIOD_ORDER.map((p) => {
              const key = `${room}-${metric}-${p}-${ver}-${applied[metric][p]}`;
              const changedHere = cur != null && !same(cur[metric][p], applied[metric][p]);
              return (
                <div key={p} className={cn("grid items-center gap-2.5 border-b border-line px-4 py-2 last:border-b-0", changed ? "grid-cols-[72px_minmax(0,1fr)_64px_96px]" : "grid-cols-[72px_minmax(0,1fr)_96px]")}>
                  <span className="text-[13px] text-ink">{PERIOD_LABEL[p]}</span>
                  <span className="font-mono text-[12.5px] tabular-nums text-muted">{windowText(room, p)}</span>
                  {changed ? <span className="text-right font-mono text-[13px] tabular-nums text-muted">{changedHere ? fmt(applied[metric][p], info.digits) : ""}</span> : null}
                  <span className="flex justify-end">
                    <input
                      key={key}
                      type="number"
                      inputMode="decimal"
                      step={info.step}
                      min={LIMITS[metric][0]}
                      max={LIMITS[metric][1]}
                      defaultValue={shown[metric][p]}
                      aria-label={`${PERIOD_LABEL[p]} ${WORDS[metric]}, ${info.unit}`}
                      aria-invalid={bad === p}
                      onChange={(e) => onValue(p, e.target.value)}
                      className={cn(
                        "h-8 w-[96px] rounded-[8px] px-2 text-right font-mono text-[13px] tabular-nums text-ink outline-none ring-1 ring-inset focus-visible:ring-2 focus-visible:ring-select-line",
                        bad === p ? "bg-crit-soft ring-line-2" : changedHere ? "bg-select-soft ring-select-line" : "bg-panel-2 ring-line-2",
                      )}
                    />
                  </span>
                </div>
              );
            })}
            {bad ? <p className="border-t border-line px-4 py-2 text-[12px] text-crit-ink">Enter a number from {LIMITS[metric][0]} to {LIMITS[metric][1]} {info.unit}. The draft keeps the last good value.</p> : null}
            {metric === "light" ? (
              <p className="border-t border-line px-4 py-2 text-[12px] text-muted">
                Daily light {fmt(dliOf(room, shown.light), 1)} mol/m²/d over {fmt(hoursOfLight, 1)} h of light
                {changed ? `, in force ${fmt(dliOf(room, applied.light), 1)}` : ""}.
              </p>
            ) : null}
          </section>
          </div>

          {cur ? (
            <section className="panel flex flex-col gap-4 p-5" aria-label="Draft">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="studio-serif text-[19px] leading-tight text-ink">Draft for {room}</h4>
                {status ? <span className="rounded-full bg-panel-3 px-2.5 py-0.5 text-[12px] text-ink-2 ring-1 ring-line-2 ring-inset">{status}</span> : null}
              </div>
              <p className="text-[13px] leading-[1.55] text-muted">
                A draft does not change {room}. The room keeps following the recipe in force until Adam or Dev approve a change.
              </p>
              <div>
                <div className="mb-1.5 text-[11px] font-medium tracking-[0.06em] text-faint uppercase">What changes</div>
                {lines.length ? (
                  <ul className="flex flex-col gap-1.5 text-[13px] leading-[1.5] text-ink-2">
                    {lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">No change from the recipe in force yet.</p>
                )}
              </div>
              {warnings.length ? (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium tracking-[0.06em] text-faint uppercase">Outside the safe band</div>
                  <ul className="flex flex-col gap-1.5 text-[13px] leading-[1.5] text-warn-ink">
                    {warnings.map((w) => (
                      <li key={w}>{w} Change it before asking for approval.</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Btn kind="quiet" onClick={save} disabled={!unsaved}>
                  Save draft
                </Btn>
                <Btn kind="primary" onClick={ask} disabled={!changed || (saved?.status === "waiting" && !unsaved)}>
                  Ask Adam or Dev to approve
                </Btn>
                <Btn kind="ghost" onClick={discard}>
                  Discard
                </Btn>
              </div>
            </section>
          ) : null}

          <section className="panel flex flex-wrap items-center gap-3 p-4" aria-label="Copy recipe">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink">Copy this recipe to another room</div>
              <p className="mt-0.5 text-[12.5px] text-muted">It arrives as a draft there. Nothing changes in that room until it is approved.</p>
            </div>
            <Select value={copyTo ?? ""} onChange={(v) => setCopyTo(v as RoomId)} label="Copy to room" options={[{ value: "", label: "Choose a room" }, ...others.map((r) => ({ value: r, label: ROOMS[r].name }))]} />
            <Btn kind="quiet" onClick={copy} disabled={!copyTo}>
              Copy as draft
            </Btn>
          </section>

          <p aria-live="polite" className="min-h-4 text-[12.5px] text-muted">
            {note ?? ""}
          </p>
        </div>
      </Split>
    </Page>
  );
}
