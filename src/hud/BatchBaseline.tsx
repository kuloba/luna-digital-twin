import { Check } from "lucide-react";
import { useId, useMemo, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { cn, formatNumber } from "@/lib/format";
import { useTwin } from "@/sim/store";
import { STAGES, type Batch, type StageVisit } from "@/sim/types";
import { AHEAD, BEHIND, baselineView, signed, toneOf, type StageResult, type Tone } from "@/studio/data/baseline";
import { Ring } from "./gauges";
import { dayLabel, rangeLabel } from "@/studio/data/crops";

/**
 * The batch against its baseline, for wide docks (narrow ones keep the
 * stepper). One line runs through the five stages: above the dashed baseline
 * the batch is heading for more than plan, below it for less. Solid is what
 * has been measured; from now on it is grey, with the likely range around it.
 */

const INK: Record<Tone, string> = { ahead: "text-ok-ink", level: "text-ink", behind: "text-warn-ink" };
const DOT: Record<Tone, string> = { ahead: "var(--color-ok)", level: "var(--color-muted)", behind: "var(--color-warn)" };
const STEP = 0.02;

export function BatchBaseline({ b, onStage }: { b: Batch; onStage: (v: StageVisit) => void }) {
  const live = useTwin((s) => s.live.batches[b.id]) ?? b;
  const target = useTwin((s) => s.sim.kpis.gradeATarget);
  const uid = useId().replace(/:/g, "");
  const room = useTwin((s) => b.route[4].assetIds.map((id) => s.sim.assets[id]).find((a) => a?.kind === "COLD_ROOM"));
  const view = useMemo(() => {
    const t = room?.metrics.temp;
    return baselineView(b, live, target, room && t ? { name: room.id, temp: t.value, target: t.setpoint, alarm: room.status === "ALERT" ? "crit" : room.status === "WATCH" ? "warn" : undefined } : undefined);
  }, [b, live, target, room]);
  const { now, at, spread, top, bottom } = view;
  const [hover, setHover] = useState<{ x: number; px: number; py: number } | null>(null);

  const X = (x: number) => (x / 5) * 1000;
  const Y = (d: number) => ((top - d) / (top - bottom)) * 100;
  const zero = Y(0);
  const paths = useMemo(() => {
    const xs = (a: number, z: number) => {
      const out = [a];
      for (let x = Math.ceil(a / STEP + 0.001) * STEP; x < z; x += STEP) out.push(x);
      return [...out, z];
    };
    const pt = (x: number, d: number) => `${X(x).toFixed(1)} ${Y(d).toFixed(2)}`;
    const past = xs(0, Math.max(0.001, now));
    const next = xs(now, 5);
    const line = `M${past.map((x) => pt(x, at(x))).join(" L")}`;
    return {
      line,
      area: `${line} L${pt(now, 0)} L${pt(0, 0)} Z`,
      next: `M${next.map((x) => pt(x, at(x))).join(" L")}`,
      range: `M${next.map((x) => pt(x, at(x) + spread(x))).join(" L")} L${[...next].reverse().map((x) => pt(x, at(x) - spread(x))).join(" L")} Z`,
    };
    // X and Y depend only on the scale, which is part of the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const bands = [
    { id: "up", y0: -10, y1: zero },
    { id: "dn", y0: zero, y1: 110 },
    { id: "ahead", y0: -10, y1: Y(AHEAD) },
    { id: "level", y0: Y(AHEAD), y1: Y(BEHIND) },
    { id: "behind", y0: Y(BEHIND), y1: 110 },
  ];

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setHover({ x: f * 5, px: r.left + f * r.width, py: r.top });
  };

  return (
    <div data-batch-baseline className="flex min-h-0 flex-1 flex-col pl-[52px]">
      <div className="grid shrink-0 grid-cols-5">
        {view.stages.map((s, i) => (
          <StageHead key={s.stage} s={s} i={i} progress={b.stageProgress} when={rangeLabel(Date.parse(b.route[i].enteredAt), Date.parse(b.route[i].exitedAt))} onClick={() => onStage(b.route[i])} />
        ))}
      </div>
      <div className="relative mt-1.5 min-h-[56px] flex-1" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <div aria-hidden className="absolute inset-y-0 right-full w-[52px] pr-2 text-right text-[10.5px] leading-none text-faint tabular-nums">
          {zero > 30 ? <span className="absolute top-0 right-2">+{top} %</span> : null}
          <span className="absolute right-2 -translate-y-1/2 text-muted" style={{ top: `${zero}%` }}>Baseline</span>
          {zero < 70 ? <span className="absolute right-2 bottom-0">−{-bottom} %</span> : null}
        </div>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} aria-hidden className="absolute inset-y-0 w-px bg-line" style={{ left: `${i * 20}%` }} />
        ))}
        <svg aria-hidden viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <defs>
            {bands.map((k) => (
              <clipPath key={k.id} id={`${uid}${k.id}`}>
                <rect x="-10" y={k.y0} width="1020" height={k.y1 - k.y0} />
              </clipPath>
            ))}
          </defs>
          <path d={paths.range} fill="var(--color-muted)" opacity="0.16" />
          <line x1="0" x2="1000" y1={zero} y2={zero} stroke="var(--color-muted)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" opacity="0.8" />
          {/* the wash is green above the baseline and amber below; the line only takes the colour once the gap counts */}
          <path d={paths.area} fill="var(--color-ok)" opacity="0.2" clipPath={`url(#${uid}up)`} />
          <path d={paths.area} fill="var(--color-warn)" opacity="0.2" clipPath={`url(#${uid}dn)`} />
          {(["ahead", "level", "behind"] as const).map((k) => (
            <g key={k} clipPath={`url(#${uid}${k})`}>
              <path d={paths.line} fill="none" stroke={DOT[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
          <path d={paths.next} fill="none" stroke="var(--color-muted)" strokeWidth="2" strokeDasharray="1 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span aria-hidden className="absolute inset-y-0 w-px bg-ink-2 opacity-50" style={{ left: `${now * 20}%` }} />
        {view.events.map((e) => (
          <span key={e.id} aria-hidden className="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rotate-45 bg-warn ring-2 ring-panel" style={{ left: `${e.x * 20}%`, top: `${Y(at(e.x))}%` }} />
        ))}
        {view.stages.map((s) => (
          <span
            key={s.stage}
            aria-hidden
            className={cn("absolute size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full", s.projected && s.status !== "ACTIVE" ? "border-2 border-muted bg-panel" : "ring-2 ring-panel")}
            style={{ left: `${s.x * 20}%`, top: `${Y(at(s.x))}%`, background: s.projected && s.status !== "ACTIVE" ? undefined : DOT[toneOf(at(s.x))] }}
          />
        ))}
        {hover ? <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-ink opacity-40" style={{ left: `${hover.x * 20}%` }} /> : null}
      </div>
      {hover ? createPortal(<Tip b={b} view={view} hover={hover} />, document.body) : null}
    </div>
  );
}

function StageHead({ s, i, when, progress, onClick }: { s: StageResult; i: number; when: string; progress: number; onClick: () => void }) {
  const st = STAGES[i];
  const planned = s.status === "PLANNED";
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Show this batch's ${st.label.toLowerCase()}`}
      aria-label={`${st.short}, ${s.status === "DONE" ? "done" : planned ? "projected" : `${formatNumber(progress * 100)} % through`}: ${s.main}. ${s.detail}. ${when}`}
      className="group flex min-w-0 flex-col gap-[3px] px-2.5 text-left"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-[12px] leading-[16px]">
        {s.status === "DONE" ? (
          <span className="grid size-[14px] shrink-0 place-items-center rounded-full bg-ok text-white">
            <Check className="size-[9px]" strokeWidth={3.2} />
          </span>
        ) : planned ? (
          <span className="grid size-[14px] shrink-0 place-items-center rounded-full border border-line-2 text-[9px] leading-none text-faint tabular-nums">{i + 1}</span>
        ) : (
          <span className="shrink-0" title={`${formatNumber(progress * 100)} % through`}>
            <Ring value={progress} size={14} stroke={2.5} color="var(--color-luna)" track="var(--color-panel-4)" />
          </span>
        )}
        <span className={cn("truncate font-medium group-hover:text-luna-ink", planned ? "text-muted" : "text-ink")}>{st.short}</span>
        <span className="ml-auto shrink-0 text-[11px] text-faint tabular-nums">{when}</span>
      </span>
      <span className={cn("truncate text-[14px] leading-[18px] font-medium tabular-nums", planned || s.projected ? "text-muted" : INK[s.tone])}>{s.main}</span>
      <span title={s.detail} className={cn("truncate text-[11.5px] leading-[15px] tabular-nums", s.alarm === "crit" ? "text-crit-ink" : s.alarm === "warn" ? "text-warn-ink" : planned ? "text-faint" : "text-muted")}>{s.detail}</span>
    </button>
  );
}

const MEASURE = ["Seeds up", "Expected harvest", "Harvest", "Grade A kg", "Grade A kg"];

function Tip({ b, view, hover }: { b: Batch; view: ReturnType<typeof baselineView>; hover: { x: number; px: number; py: number } }) {
  const i = Math.min(4, Math.floor(hover.x));
  const d = view.at(hover.x);
  const r = view.spread(hover.x);
  const ev = view.events.find((e) => Math.abs(e.x - hover.x) < 0.05);
  const W = 232;
  return (
    <div className="panel pointer-events-none fixed z-[80] flex -translate-y-full flex-col gap-0.5 px-3 py-2 text-[12px]" style={{ width: W, left: Math.min(window.innerWidth - W - 12, Math.max(12, hover.px - W / 2)), top: hover.py - 8 }}>
      <span className="flex justify-between gap-3 text-[11px] text-muted">
        <span>{STAGES[i].short}{hover.x > view.now ? ", projected" : ""}</span>
        <span className="tabular-nums">{dayLabel(view.dateAt(hover.x))}</span>
      </span>
      <span className="flex justify-between gap-3 text-ink">
        <span>{MEASURE[i]}</span>
        <span className="font-medium tabular-nums">{signed(d)}</span>
      </span>
      {r > 0.05 ? (
        <span className="flex justify-between gap-3 text-muted">
          <span>Likely range</span>
          <span className="tabular-nums">{signed(d - r)} to {signed(d + r)}</span>
        </span>
      ) : null}
      {i === 0 && hover.x <= view.now ? <span className="text-muted">Seeding of {formatNumber(b.plants)} plants</span> : null}
      {ev ? <span className="mt-1 border-t border-line pt-1.5 leading-snug text-ink-2">{ev.title}. {ev.note}</span> : null}
    </div>
  );
}
