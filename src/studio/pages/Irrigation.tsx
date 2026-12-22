import { ArrowLeft, ArrowRight, Check, Droplets } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { fmtTime, stockDeliveryAt, stockOutAt } from "@/sim/timetravel";
import type { Asset, SimState, ZoneId } from "@/sim/types";
import { Bar, Btn, Card, DataTable, Page, SectionTitle, type Column, type Tone } from "@/studio/kit";
import { ROOM_DRAIN, deliveryIfOrderedNow, emptyAt, levelCurve, shotSplit, shotTotals, shotsByHour } from "@/studio/data/irrigation";
import type { PageProps } from "@/studio/registry";
import { goTo, useStudio } from "@/studio/state";

const HOUR = 3_600_000;

/** Tanks on the feed and drain loop, in loop order. */
const TANK_IDS = ["RAIN-01", "TANK-A", "TANK-B", "TANK-ACID", "MIX-01", "DRAIN-01"];

/** Growing spaces: the two rooms are fed by their own dosing station; the glasshouse is fed from the mix tank. */
const SPACES = [
  { id: "V1", name: "Grow Room V1", room: true, feed: "DOS-V1" },
  { id: "V2", name: "Grow Room V2", room: true, feed: "DOS-V2" },
  { id: "G1", name: "Glasshouse G1", room: false, feed: "MIX-01" },
  { id: "G2", name: "Glasshouse G2", room: false, feed: "MIX-01" },
  { id: "G3", name: "Glasshouse G3", room: false, feed: "MIX-01" },
];
type Space = (typeof SPACES)[number];

const COMPS = ["G1", "G2", "G3"] as const;
const DRAIN_BAND: [number, number] = [18, 40];
const ROOM_DRAIN_EC_BAND: [number, number] = [2.0, 2.8];
/** The share of drain blended back into the mix (the DRAIN-01 detail, "Blending 40 % into mix"). */
const REUSE_SHARE = 40;

const fmtWhen = (t: number) => `${new Date(t).toLocaleDateString("en-GB", { weekday: "short" })} ${fmtTime(t)}`;

/** Fixed decimals; blank when there is no reading. */
const num = (v: number | undefined, d: number) => (v == null || !Number.isFinite(v) ? "" : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));

interface Problem {
  text: string;
  target: "feed" | "drain";
}

interface SpaceRead {
  ec?: number;
  ph?: number;
  root?: number;
  drainPct?: number;
  drainEc?: number;
  /** Which readings are outside their band. */
  bad: Record<"ec" | "ph" | "root" | "drain" | "drainec", boolean>;
  problems: Problem[];
}

/** Reads one space's feed from the sim and checks it against its band. */
function readSpace(sim: SimState, s: Space): SpaceRead {
  const a = sim.assets[s.id];
  const drain = sim.assets["DRAIN-01"];
  const roomDrain = s.room ? ROOM_DRAIN[s.id as keyof typeof ROOM_DRAIN] : undefined;
  const r: SpaceRead = {
    ec: a?.metrics.ec?.value,
    ph: a?.metrics.ph?.value,
    root: a?.metrics.waterTemp?.value,
    drainPct: roomDrain ? roomDrain.pct : a?.metrics.drain?.value,
    drainEc: roomDrain ? roomDrain.ec : drain?.metrics.ec?.value,
    bad: { ec: false, ph: false, root: false, drain: false, drainec: false },
    problems: [],
  };
  const check = (key: keyof SpaceRead["bad"], label: string, v: number | undefined, lo: number, hi: number, d: number, target: Problem["target"]) => {
    if (v == null || !Number.isFinite(v)) return;
    if (v > hi) r.problems.push({ text: `${label} ${num(v, d)} above ${num(hi, d)}`, target });
    else if (v < lo) r.problems.push({ text: `${label} ${num(v, d)} below ${num(lo, d)}`, target });
    else return;
    r.bad[key] = true;
  };
  const ecM = a?.metrics.ec, phM = a?.metrics.ph, rootM = a?.metrics.waterTemp;
  if (ecM) check("ec", "Supply EC", ecM.value, ecM.low, ecM.high, 2, "feed");
  if (phM) check("ph", "Supply pH", phM.value, phM.low, phM.high, 2, "feed");
  if (rootM) check("root", "Root zone", rootM.value, rootM.low, rootM.high, 1, "feed");
  check("drain", "Drain", r.drainPct, DRAIN_BAND[0], DRAIN_BAND[1], 0, "drain");
  if (s.room) check("drainec", "Drain EC", r.drainEc, ROOM_DRAIN_EC_BAND[0], ROOM_DRAIN_EC_BAND[1], 1, "drain");
  else if (drain?.metrics.ec) check("drainec", "Drain EC", r.drainEc, drain.metrics.ec.low, drain.metrics.ec.high, 1, "drain");
  return r;
}

/** Name that opens the thing in the twin. Stops the click reaching the row. */
function GoName({ label, onGo }: { label: string; onGo: () => void }) {
  return (
    <button
      type="button"
      title="Show in the twin"
      onClick={(e) => {
        e.stopPropagation();
        onGo();
      }}
      className="rounded-[4px] text-left text-[13px] whitespace-nowrap text-select-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-select-line"
    >
      {label}
    </button>
  );
}

/** A flow node in the loop: a title, one live number and a line of context. Clicking it opens the thing in the twin. */
function Node({ title, value, unit, sub, onGo }: { title: string; value: string; unit?: string; sub: string; onGo: () => void }) {
  return (
    <button
      type="button"
      title="Show in the twin"
      onClick={onGo}
      className="flex min-w-0 flex-1 flex-col justify-between gap-1 rounded-[min(var(--radius-panel),16px)] bg-panel px-3.5 py-3 text-left ring-1 ring-line outline-none transition-colors hover:ring-select-line focus-visible:ring-2 focus-visible:ring-select-line"
    >
      <span className="text-[11.5px] text-muted">{title}</span>
      <span className="flex flex-wrap items-baseline gap-x-1">
        <span className="text-[21px] leading-[1.15] font-light tracking-[-0.03em] whitespace-nowrap tabular text-ink">{value}</span>
        {unit ? <span className="text-[11.5px] text-muted">{unit}</span> : null}
      </span>
      <span className="truncate text-[11.5px] text-muted">{sub}</span>
    </button>
  );
}

/** Width of an element, kept current with ResizeObserver. Charts are drawn at this width so their text stays at its own size. */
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

/** Level of a stock tank from now: solid without a delivery, dashed with one. Drawn here so the 0 to 100 % scale stays fixed. */
function LevelChart({ now, no, yes, deliveryAt, yesLabel }: { now: number; no: (number | null)[]; yes: (number | null)[] | null; deliveryAt?: number; yesLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const W = useWidth(ref);
  const H = 220, padL = 40, padR = 14, padT = 22, padB = 28;
  const n = no.length;
  const iw = W - padL - padR, ih = H - padT - padB;
  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * iw;
  const y = (v: number) => padT + (1 - v / 100) * ih;
  const d = (vals: (number | null)[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v ?? 0).toFixed(1)}`).join("");
  const emptyIdx = no.findIndex((v) => v === 0);
  const dayTicks = Array.from({ length: Math.floor((n - 1) / 24) + 1 }, (_, k) => k * 24).filter((i) => i < n);
  const delIdx = deliveryAt != null ? Math.round((deliveryAt - now) / HOUR) : -1;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-5 bg-ink-2" />Without delivery</span>
        {yes ? (
          <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-select-ink" />{yesLabel}</span>
        ) : null}
      </div>
      <div ref={ref} className="w-full" style={{ height: H }}>
      {W > 0 ? (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Projected tank level, percent, from now" className="block">
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={padL} x2={W - padR} y1={y(g)} y2={y(g)} className="stroke-line" />
            <text x={padL - 8} y={y(g) + 4} textAnchor="end" className="fill-faint font-mono text-[12px]">{g}</text>
          </g>
        ))}
        {dayTicks.map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : "middle"} className="fill-muted text-[12px]">
            {new Date(now + i * HOUR).toLocaleDateString("en-GB", { weekday: "short" })}
          </text>
        ))}
        <line x1={x(0)} x2={x(0)} y1={padT - 6} y2={padT + ih} className="stroke-muted" strokeDasharray="3 3" />
        <text x={x(0) + 4} y={padT - 8} className="fill-muted text-[12px]">Now</text>
        {delIdx > 0 && delIdx < n ? (
          <g>
            <line x1={x(delIdx)} x2={x(delIdx)} y1={padT} y2={padT + ih} className="stroke-select-line" />
            <text x={x(delIdx) - 4} y={y(12)} textAnchor="end" className="fill-select-ink text-[12px]">Delivery</text>
          </g>
        ) : null}
        <path d={d(no)} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-ink-2" />
        {yes ? <path d={d(yes)} fill="none" strokeWidth={2} strokeDasharray="6 4" strokeLinejoin="round" className="stroke-select-ink" /> : null}
        {emptyIdx > 0 ? <circle cx={x(emptyIdx)} cy={y(0)} r={4} className="fill-crit" /> : null}
      </svg>
      ) : null}
      </div>
    </div>
  );
}

export default function Irrigation({ param }: PageProps) {
  const live = useTwin((s) => s.live);
  const sel = TANK_IDS.includes(param ?? "") ? (param as string) : "TANK-B";
  const setSel = (id: string) => useStudio.getState().swap(id);
  const spaceParam = SPACES.find((s) => s.id === param)?.id;
  const now = clockNow();

  const ordered = live.actions?.["reorder-stock-b"] != null;
  const deliveryB = ordered ? stockDeliveryAt(live) : undefined;
  const reads = Object.fromEntries(SPACES.map((s) => [s.id, readSpace(live, s)])) as Record<string, SpaceRead>;

  /* Tanks: the rows, with days left only where the sim measures it. */
  const tanks = TANK_IDS.map((id) => live.assets[id]).filter((a): a is Asset => !!a);
  const daysOf = (a: Asset) => (a.detail?.daysLeft != null ? Number(a.detail.daysLeft) : undefined);
  const levelOf = (a: Asset) => a.metrics.level?.value ?? 0;
  const deliveryOf = (a: Asset): string => {
    if (a.id === "TANK-B") return ordered && deliveryB ? fmtWhen(deliveryB) : "Not ordered";
    return "";
  };
  const emptyOf = (a: Asset) => (a.id === "TANK-B" ? stockOutAt(live, now) : emptyAt(levelOf(a), now));

  /* Answer 1: what runs out first, once Stock B is covered by its order. */
  const atRisk = tanks
    .filter((a) => daysOf(a) != null && !(a.id === "TANK-B" && ordered))
    .sort((x, y) => (daysOf(x) ?? 0) - (daysOf(y) ?? 0))[0];
  const bInfo = tanks.find((a) => a.id === "TANK-B");

  /* Answer 2: feed. */
  const badSpaces = SPACES.filter((s) => reads[s.id].problems.length);
  const firstBad = badSpaces[0];

  /* Answer 3: loop. */
  const drainAsset = live.assets["DRAIN-01"];
  const drainLevel = drainAsset?.metrics.level?.value ?? 0;
  const uv = drainAsset?.metrics.uv?.value;
  const loopOk = drainLevel > (drainAsset?.metrics.level?.low ?? 10) && uv != null && uv >= 200 && uv <= 320;

  /* Shots: today, per glasshouse compartment. */
  const shotRows = COMPS.map((id) => ({ id, split: shotSplit(shotsByHour(id, now), now), totals: shotTotals(id, now) }));
  const maxShot = Math.max(1, ...shotRows.flatMap((r) => r.split.map((s) => s.n)));
  const shotDone = shotRows.reduce((n, r) => n + r.totals.done, 0);
  const shotPlanned = shotRows.reduce((n, r) => n + r.totals.planned, 0);
  const nowD = new Date(now);
  const nowPos = (nowD.getHours() + nowD.getMinutes() / 60) / 24;

  /* Projection for the selected tank (only where the sim gives days left). */
  const selAsset = live.assets[sel];
  const selDays = selAsset ? daysOf(selAsset) : undefined;
  const hours = selDays != null ? Math.min(216, Math.max(72, Math.ceil(selDays * 24) + 48)) : 0;
  const selLevel = selAsset ? levelOf(selAsset) : 0;
  const withDelivery = sel === "TANK-B" ? (ordered ? deliveryB : deliveryIfOrderedNow(live, now)) : undefined;
  const noCurve = selDays != null ? levelCurve(selLevel, now, hours) : [];
  const yesCurve = withDelivery != null && selDays != null ? levelCurve(selLevel, now, hours, withDelivery) : null;
  const yesMin = yesCurve ? Math.min(...yesCurve.filter((v): v is number => v != null)) : 0;
  const goSpace = (s: Space) => (s.room ? goTo({ zone: s.id as ZoneId }) : goTo({ asset: s.id }));
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  /* Tank columns. */
  const tankCols: Column<Asset>[] = [
    { key: "name", header: "Tank", sort: (a) => a.name, render: (a) => <GoName label={a.name.split(" · ")[0]} onGo={() => goTo({ asset: a.id })} /> },
    {
      key: "level",
      header: "Level (%)",
      align: "right",
      width: 96,
      sort: (a) => levelOf(a),
      render: (a) => {
        const d = daysOf(a);
        const tone: Tone = d != null && d < 3 ? "warn" : "neutral";
        return (
          <span className="flex items-center justify-end gap-3">
            <Bar value={levelOf(a) / 100} tone={tone} className="w-14" />
            <span className={cn("w-9 text-right", tone === "warn" ? "text-warn-ink" : "text-ink")}>{num(levelOf(a), 0)}</span>
          </span>
        );
      },
    },
    {
      key: "days",
      header: "Days left",
      align: "right",
      width: 60,
      sort: (a) => daysOf(a) ?? 999,
      render: (a) => {
        const d = daysOf(a);
        return <span className={d != null && d < 3 ? "text-warn-ink" : "text-ink"}>{d == null ? "" : num(d, 1)}</span>;
      },
    },
    {
      key: "next",
      header: "Next delivery",
      width: 92,
      render: (a) => <span className={cn("text-[13px] whitespace-nowrap", a.id === "TANK-B" && !ordered ? "text-muted" : "text-ink")}>{deliveryOf(a)}</span>,
    },
    {
      key: "act",
      header: "",
      align: "right",
      render: (a) =>
        a.id === "TANK-B" ? (
          ordered ? (
            <span className="inline-flex items-center gap-1.5 font-sans text-[12.5px] text-ok-ink">
              <Check className="size-3.5" /> Ordered
            </span>
          ) : (
            <span className="flex flex-col items-end gap-1.5 font-sans">
              <Btn
                kind="primary"
                className="h-8"
                icon={<Check />}
                onClick={() => twin().takeAction("reorder-stock-b", "Stock tank B ordered: 12 m³ of concentrate, delivery tomorrow 07:30.", "TANK-B")}
              >
                Place order
              </Btn>
              <span className="text-right text-[12px] leading-snug text-muted">
                12 m³ of concentrate
                <br />
                Northwest Nutrients
              </span>
            </span>
          )
        ) : null,
    },
  ];

  /* Feed columns. */
  const dash = (v: number | undefined, d: number, bad: boolean) => <span className={bad ? "text-warn-ink" : "text-ink"}>{num(v, d)}</span>;
  const feedCols: Column<Space>[] = [
    { key: "name", header: "Space", sort: (s) => s.id, render: (s) => <GoName label={s.name} onGo={() => goSpace(s)} /> },
    { key: "ec", header: "Supply EC (mS/cm)", align: "right", sort: (s) => reads[s.id].ec ?? 0, render: (s) => dash(reads[s.id].ec, 2, reads[s.id].bad.ec) },
    { key: "ph", header: "Supply pH", align: "right", sort: (s) => reads[s.id].ph ?? 0, render: (s) => dash(reads[s.id].ph, 2, reads[s.id].bad.ph) },
    { key: "root", header: "Root zone (°C)", align: "right", sort: (s) => reads[s.id].root ?? 0, render: (s) => dash(reads[s.id].root, 1, reads[s.id].bad.root) },
    { key: "drain", header: "Drain (%)", align: "right", sort: (s) => reads[s.id].drainPct ?? 0, render: (s) => dash(reads[s.id].drainPct, 0, reads[s.id].bad.drain) },
    { key: "drainec", header: "Drain EC (mS/cm)", align: "right", sort: (s) => reads[s.id].drainEc ?? 0, render: (s) => dash(reads[s.id].drainEc, 1, reads[s.id].bad.drainec) },
    {
      key: "verdict",
      header: "Verdict",
      render: (s) => {
        const r = reads[s.id];
        if (!r.problems.length) return <span className="text-muted">In band</span>;
        const p = r.problems[0];
        const onGo = p.target === "feed" ? () => goTo({ asset: s.feed }) : () => (s.room ? goTo({ zone: s.id as ZoneId }) : goTo({ asset: "DRAIN-01" }));
        return (
          <span className="flex items-center justify-between gap-3">
            <span className="text-warn-ink">{r.problems.map((q) => q.text).join(". ")}</span>
            <Btn kind="quiet" className="h-8 shrink-0" onClick={onGo}>
              {p.target === "feed" ? `Check ${s.feed}` : "Check the drain"}
            </Btn>
          </span>
        );
      },
    },
  ];

  const answer = (q: string, body: ReactNode, sub: string, action?: ReactNode) => (
    <Card className="flex min-w-0 flex-col gap-1.5 p-4">
      <span className="text-[11.5px] text-muted">{q}</span>
      <span className="text-[14.5px] leading-snug text-ink">{body}</span>
      <span className="text-[12.5px] text-muted">{sub}</span>
      {action ? <div className="mt-1.5">{action}</div> : null}
    </Card>
  );

  return (
    <Page icon={<Droplets className="size-5" />} title="Water and feed" meta="Tanks, shots and drain">
      <div className="flex flex-col gap-9 px-6 py-6">
        {/* The three questions, answered first. */}
        <section className="grid grid-cols-3 gap-3">
          {answer(
            "Will anything run out?",
            atRisk ? (
              <>
                {atRisk.name.split(" · ")[0]}, in {num(daysOf(atRisk), 1)} days
              </>
            ) : (
              "Nothing runs out this week"
            ),
            atRisk ? `Empty ${fmtWhen(emptyOf(atRisk))} at today's draw.` : ordered && bInfo ? `Stock tank B covered: ordered, lands ${fmtWhen(deliveryB!)}.` : "All tanks above a week of feed.",
            atRisk ? (
              <Btn kind="ghost" className="h-8 px-2" onClick={() => {
                setSel(atRisk.id);
                scrollTo("projection");
              }}>
                Show the projection
              </Btn>
            ) : undefined,
          )}
          {answer(
            "Is the feed right?",
            badSpaces.length ? `${badSpaces.length} of ${SPACES.length} spaces out of band` : `Yes, all ${SPACES.length} spaces in band`,
            firstBad ? `${firstBad.name}: ${reads[firstBad.id].problems[0].text}.` : "Supply EC, pH, root zone and drain all inside their bands.",
            firstBad ? (
              <Btn kind="ghost" className="h-8 px-2" onClick={() => goSpace(firstBad)}>
                Show {firstBad.name} in the twin
              </Btn>
            ) : undefined,
          )}
          {answer(
            "Is the water coming back?",
            loopOk ? `Yes, ${REUSE_SHARE} % of drain goes back to the mix` : "Not fully: the drain loop needs a look",
            `Drain tank at ${num(drainLevel, 0)} %, UV dose ${num(uv, 0)} mJ/cm².`,
            <Btn kind="ghost" className="h-8 px-2" onClick={() => scrollTo("loop")}>
              See the loop
            </Btn>,
          )}
        </section>

        <div className="grid gap-9 @min-[960px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Tanks, on the left of its projection. */}
        <section className="min-w-0">
          <SectionTitle>Tanks</SectionTitle>
          <Card>
            <DataTable
              columns={tankCols}
              rows={tanks}
              rowKey={(a) => a.id}
              onRow={(a) => setSel(a.id)}
              selectedKey={sel}
            />
          </Card>
        </section>

        {/* Projection for the selected tank. */}
        <section id="projection" className="min-w-0">
          <SectionTitle>Level to empty</SectionTitle>
          {selDays == null || !selAsset ? (
            <p className="text-[13px] text-muted">Days left isn't measured for this tank. Pick a stock tank above to see its projection.</p>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-[13px] leading-relaxed text-ink">
                {selAsset.name.split(" · ")[0]} at today's draw: empty {fmtWhen(emptyOf(selAsset))} without a delivery.
                {yesCurve
                  ? ` ${ordered ? "The order lands" : "Ordered now, it lands"} ${fmtWhen(withDelivery!)}. ${
                      yesMin > 0 ? "It stays above empty." : "It still runs empty before the refill."
                    }`
                  : ""}
              </p>
              <Card className="p-4">
                <LevelChart now={now} no={noCurve} yes={yesCurve} deliveryAt={withDelivery} yesLabel={ordered ? "With delivery" : "If ordered now"} />
              </Card>
            </div>
          )}
        </section>
        </div>

        {/* Feed by space. */}
        <section id="feed">
          <SectionTitle>Feed by space</SectionTitle>
          <Card>
            <DataTable columns={feedCols} rows={SPACES} rowKey={(s) => s.id} selectedKey={spaceParam} />
          </Card>
        </section>

        {/* Shots today. */}
        <section id="shots">
          <SectionTitle right={<span className="text-[12.5px] tabular text-muted">{shotDone} done, {shotPlanned} planned</span>}>Today's shots</SectionTitle>
          <Card className="p-4">
            <div className="flex flex-col gap-3">
              {shotRows.map((r) => (
                <div key={r.id} className="grid grid-cols-[120px_minmax(0,1fr)_110px] items-center gap-4">
                  <GoName label={SPACES.find((s) => s.id === r.id)!.name} onGo={() => goTo({ asset: r.id })} />
                  <div className="relative">
                    <div className="flex h-14 items-end gap-px">
                      {r.split.map((s, h) => (
                        <div key={h} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${String(h).padStart(2, "0")}:00 · ${s.done} done, ${s.planned} planned`}>
                          {s.planned > 0 ? <div className="w-full rounded-t-[2px] bg-select/40 ring-1 ring-inset ring-select-line" style={{ height: `${(s.planned / maxShot) * 100}%` }} /> : null}
                          {s.done > 0 ? <div className="w-full bg-ink-2" style={{ height: `${(s.done / maxShot) * 100}%` }} /> : null}
                        </div>
                      ))}
                    </div>
                    <div className="pointer-events-none absolute inset-y-0 border-l border-dashed border-muted" style={{ left: `${nowPos * 100}%` }} />
                    <div className="relative mt-1 h-4 text-[11px] text-faint">
                      {[0, 6, 12, 18].map((h) => (
                        <span key={h} className="absolute -translate-x-0 font-mono" style={{ left: `${(h / 24) * 100}%` }}>
                          {String(h).padStart(2, "0")}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="text-right text-[13px] tabular text-ink">
                    {r.totals.done} <span className="text-muted">of {r.totals.total}</span>
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-muted">Dark is done, teal is planned. Shots run 05:00–21:00 and peak around midday.</p>
          </Card>
        </section>

        {/* Loop. */}
        <section id="loop">
          <SectionTitle>Water loop</SectionTitle>
          <div className="flex items-stretch gap-2">
            <Node title="Rain" value={`${num(live.assets["RAIN-01"]?.metrics.level?.value, 0)} %`} sub={live.assets["RAIN-01"]?.activity ?? ""} onGo={() => goTo({ asset: "RAIN-01" })} />
            <ArrowRight className="my-auto size-4 shrink-0 text-faint" aria-hidden />
            <Node
              title="Mix"
              value={`${num(live.assets["MIX-01"]?.metrics.level?.value, 0)} %`}
              sub={`EC ${num(live.assets["MIX-01"]?.metrics.ec?.value, 2)} · pH ${num(live.assets["MIX-01"]?.metrics.ph?.value, 2)}`}
              onGo={() => goTo({ asset: "MIX-01" })}
            />
            <ArrowRight className="my-auto size-4 shrink-0 text-faint" aria-hidden />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Node title="Grow Rooms V1 and V2" value={`${num(reads.V1.ec, 2)} / ${num(reads.V2.ec, 2)}`} unit="mS/cm" sub="Supply EC" onGo={() => goTo({ zone: "V1" })} />
              <Node
                title="Glasshouse G1–G3"
                value={num(COMPS.reduce((n, id) => n + (reads[id].ec ?? 0), 0) / COMPS.length, 2)}
                unit="mS/cm" sub="Mean supply EC"
                onGo={() => goTo({ zone: "GH" })}
              />
            </div>
            <ArrowRight className="my-auto size-4 shrink-0 text-faint" aria-hidden />
            <Node title="Drain" value={`${num(drainLevel, 0)} %`} sub={`Drain EC ${num(drainAsset?.metrics.ec?.value, 1)}`} onGo={() => goTo({ asset: "DRAIN-01" })} />
            <ArrowRight className="my-auto size-4 shrink-0 text-faint" aria-hidden />
            <Node title="UV" value={num(uv, 0)} unit="mJ/cm²" sub={drainAsset?.activity ?? ""} onGo={() => goTo({ asset: "DRAIN-01" })} />
            <ArrowRight className="my-auto size-4 shrink-0 text-faint" aria-hidden />
            <Node title="Back to mix" value={`${REUSE_SHARE} %`} sub="Of the drain, after UV" onGo={() => goTo({ asset: "MIX-01" })} />
          </div>
          <p className={cn("mt-3 flex items-center gap-2 text-[12.5px]", loopOk ? "text-muted" : "text-warn-ink")}>
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {loopOk ? `${REUSE_SHARE} % of drain is blended back into the mix after UV. Rain tops up the basin.` : "The drain tank or the UV dose is outside its band. Check the loop before the next irrigation."}
          </p>
        </section>
      </div>
    </Page>
  );
}
