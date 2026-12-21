import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, BookOpenText, ChevronRight, Columns2, Copy, Map as MapIcon, Search } from "lucide-react";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/format";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { Asset, Batch, Metric, MetricKey, SimState, StageKey, ZoneId } from "@/sim/types";
import { Btn, EmptyState, Header } from "@/studio/kit";
import { PAGE_BY_ID, type PageId } from "@/studio/registry";
import { goTo, useStudio, type Panel } from "@/studio/state";

// The store and navigation live in src/studio/state.ts; these re-exports keep existing imports working.
export { goTo, useStudio, type Panel } from "@/studio/state";
export { Header } from "@/studio/kit";

/**
 * Reports and Compare, after Anatomy Studio's Course and Compare screens.
 *
 * Reports reads like a course: numbered blocks down the left (reports, then
 * plans), each one a short piece written from the live twin on the right,
 * with the things it mentions listed under it so one click takes you there.
 * Compare is for benchmarking: two grow rooms, two glasshouse compartments or
 * two batches side by side, every reading lined up with the gap between them.
 *
 * Both open over any look (the nav panel lists them); Studio puts them in the
 * middle of its top bar as Twin · Reports · Compare.
 *
 * Workspace pages (src/studio/pages) open in this same modal, by id from the
 * registry: `useStudio.getState().open("crops", optionalParam)`.
 */

/* ------------------------------------------------------------------ */
/* Top bar tabs (Studio)                                               */
/* ------------------------------------------------------------------ */

export function StudioTabs() {
  const panel = useStudio((s) => s.panel);
  const open = useStudio((s) => s.open);
  const tabs: { id: Panel | null; label: string; icon: ReactNode }[] = [
    { id: null, label: "Twin", icon: <MapIcon className="size-3.5" /> },
    { id: "reports", label: "Reports", icon: <BookOpenText className="size-3.5" /> },
    { id: "compare", label: "Compare", icon: <Columns2 className="size-3.5" /> },
  ];
  return (
    <div data-studio-tabs role="tablist" aria-label="Twin, reports and compare" className="flex items-center gap-0.5 rounded-full bg-panel-3 p-0.5">
      {tabs.map((t) => (
        <button
          key={t.label}
          type="button"
          role="tab"
          aria-selected={panel === t.id}
          onClick={() => open(t.id)}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors",
            panel === t.id ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.08),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink",
          )}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal shell                                                         */
/* ------------------------------------------------------------------ */

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** Visible focusable elements inside a root, in tab order. */
function focusables(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

export function StudioModals() {
  const panel = useStudio((s) => s.panel);
  const param = useStudio((s) => s.param);
  const isOpen = panel != null;
  const dialog = useRef<HTMLElement>(null);
  const close = () => useStudio.getState().open(null);
  useEffect(() => {
    if (!panel) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [panel]);
  // Focus moves into the dialog on open and back to what had it on close.
  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => {
      const el = dialog.current;
      // First control in the body, not the header's close button.
      if (el) (focusables(el).find((x) => !x.closest("header")) ?? el).focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      if (before && document.contains(before)) before.focus();
    };
  }, [isOpen]);
  // Tab stays inside the dialog.
  const trapTab = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== "Tab") return;
    const els = focusables(e.currentTarget);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !e.currentTarget.contains(a))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (a === last || !e.currentTarget.contains(a))) {
      e.preventDefault();
      first.focus();
    }
  };
  const label = panel == null ? "" : panel === "reports" ? "Reports and plans" : panel === "compare" ? "Compare" : PAGE_BY_ID[panel].label;
  return createPortal(
    <AnimatePresence>
      {panel ? (
        <motion.div key="studio" className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
          <div className="absolute inset-0 bg-[#0f1a28]/20 backdrop-blur-[2px]" onClick={close} />
          <motion.section
            ref={dialog}
            tabIndex={-1}
            onKeyDown={trapTab}
            data-studio-modal
            role="dialog"
            aria-modal="true"
            aria-label={label}
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative flex h-[min(780px,92vh)] w-[min(1180px,96vw)] flex-col overflow-hidden rounded-[var(--radius-panel,16px)] bg-panel text-ink shadow-[0_30px_80px_-20px_rgb(15_18_16/0.35),0_0_0_1px_rgb(17_20_18/0.08)] outline-none"
          >
            {panel === "reports" ? <Reports onClose={close} /> : panel === "compare" ? <Compare onClose={close} /> : <PageHost key={panel} id={panel} param={param} label={label} onClose={close} />}
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/** A registry page: lazy-loaded, with a quiet skeleton while it loads and a calm message if it fails. */
function PageHost({ id, param, label, onClose }: { id: PageId; param?: string; label: string; onClose: () => void }) {
  const Cmp = PAGE_BY_ID[id].component;
  return (
    <PageBoundary label={label} onClose={onClose}>
      <Suspense fallback={<PageSkeleton label={label} />}>
        <Cmp param={param} onClose={onClose} />
      </Suspense>
    </PageBoundary>
  );
}

function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={`Loading ${label}`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-[68px] shrink-0 items-center border-b border-line px-6">
        <span className="h-5 w-48 animate-pulse rounded bg-panel-3" />
      </div>
      <div className="flex flex-col gap-3 p-6">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-10 animate-pulse rounded-[8px] bg-panel-2" />
        ))}
      </div>
    </div>
  );
}

class PageBoundary extends Component<{ label: string; onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[studio] page failed to load", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <Header icon={<BookOpenText className="size-5" />} title={this.props.label} onClose={this.props.onClose} />
        <div role="alert" className="flex min-h-0 flex-1 flex-col">
          <EmptyState title="This page didn't load" body="Nothing in the twin changed. Close this and open it again." action={<Btn onClick={this.props.onClose}>Close</Btn>} />
        </div>
      </>
    );
  }
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

interface Item {
  id: string;
  eyebrow: string;
  title: string;
  go: { asset?: string; zone?: ZoneId | "SITE" };
}
interface Block {
  id: string;
  kind: "report" | "plan";
  title: string;
  sub: string;
  minutes: number;
  lede: string;
  place: ZoneId | "SITE";
  tags: string[];
  stats: { label: string; value: string; tone?: "good" | "bad" }[];
  sections: { h: string; p: string }[];
  items: Item[];
}

const STAGE: Record<StageKey, string> = { SEEDING: "Seeding", CULTIVATION: "Cultivation", HARVEST: "Harvest", QUALITY: "Quality", COLD_CHAIN: "Cold chain" };
const pct = (v: number) => `${(v * (v <= 1 ? 100 : 1)).toFixed(1)} %`;
const num = (v: number, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function outOfBand(a: Asset): Metric[] {
  return Object.values(a.metrics).filter((m): m is Metric => !!m && (m.value < m.low || m.value > m.high));
}
const fmtM = (m: Metric) => `${m.value.toFixed(m.precision)}${m.unit ? ` ${m.unit}` : ""}`;

function buildBlocks(sim: SimState): Block[] {
  const assets = Object.values(sim.assets);
  const batches = Object.values(sim.batches);
  const open = sim.alerts.filter((a) => a.status !== "RESOLVED");
  const crit = open.filter((a) => a.severity === "CRITICAL");
  const k = sim.kpis;
  const rooms = assets.filter((a) => a.kind === "ROOM" || a.kind === "COMPARTMENT");
  const drifting = rooms.flatMap((r) => outOfBand(r).map((m) => ({ r, m })));
  const tanks = assets.filter((a) => a.kind === "TANK" && a.metrics.level);
  const low = tanks.filter((t) => (t.metrics.level?.value ?? 100) < 40);
  const risky = batches.filter((b) => b.health !== "HEALTHY");
  const byStage = (s: StageKey) => batches.filter((b) => b.stage === s);
  const forecast = batches.reduce((s, b) => s + b.forecastKg, 0);
  const orders = batches.filter((b) => b.order);
  const yieldGap = k.yieldTodayKg - k.yieldPlanKg;
  const comps = Object.values(sim.cv);
  const ripe = comps.map((c) => {
    const plants = Object.values(c.plants);
    const trusses = plants.reduce((s, p) => s + p.seen.trusses.filter((t) => t.ripeness >= (c.crop === "TOMATO" ? 4 : 3.5)).length, 0);
    const pests = plants.filter((p) => p.seen.pest && p.seen.pestLevel > 0.35).length;
    // The row with the most ripe trusses is where a crew starts.
    const rowScore = c.rows.map((r) => ({ r, n: r.plantIds.reduce((s, id) => s + (c.plants[id]?.seen.trusses.filter((t) => t.ripeness >= 4).length ?? 0), 0) })).sort((a, b) => b.n - a.n);
    return { c, trusses, pests, top: rowScore.slice(0, 3) };
  });

  return [
    {
      id: "shift",
      kind: "report",
      title: "Shift report",
      sub: `${plural(open.length, "open alert")} · yield, grade and dispatch`,
      minutes: 2,
      lede: `Where the campus stands this shift: ${open.length ? `${plural(open.length, "alert")} still open${crit.length ? `, ${crit.length} critical` : ""}` : "nothing open"}, and yield ${yieldGap >= 0 ? "ahead of" : "behind"} plan.`,
      place: "SITE",
      tags: ["Whole campus", "Live", "Alerts"],
      stats: [
        { label: "Yield today", value: `${num(k.yieldTodayKg)} kg`, tone: yieldGap >= 0 ? "good" : "bad" },
        { label: "Grade A", value: pct(k.gradeA), tone: k.gradeA >= k.gradeATarget ? "good" : "bad" },
        { label: "On-time dispatch", value: pct(k.onTimeDispatch) },
        { label: "Trays / hour", value: num(k.traysPerHour) },
      ],
      sections: [
        { h: "Start with what's open", p: open.length ? `${list(open.slice(0, 3).map((a) => a.title.replace(/\.$/, "")))}. Each has a recommended fix waiting in the inbox; approving it sends the change and the twin verifies it on the next readings.` : "No alerts are open. The last shift's issues were verified closed by the twin's own readings." },
        { h: "Yield against plan", p: `${num(k.yieldTodayKg)} kg harvested against a plan of ${num(k.yieldPlanKg)} kg, ${yieldGap >= 0 ? `${num(yieldGap)} kg ahead` : `${num(-yieldGap)} kg short`}. Grade A is ${pct(k.gradeA)} against a ${pct(k.gradeATarget)} target.` },
        { h: "Line, robots and dispatch", p: `The pack line is running ${num(k.traysPerHour)} trays an hour, robots are ${pct(k.robotUtilisation)} utilised and ${pct(k.onTimeDispatch)} of orders left on time. Energy so far: ${num(k.energyKwh)} kWh.` },
      ],
      items: open.slice(0, 5).map((a) => ({ id: a.id, eyebrow: `${a.severity === "CRITICAL" ? "Critical" : a.severity === "WARNING" ? "Warning" : "Info"} · ${ZONE_BY_ID[a.zoneId]?.short ?? a.zoneId}`, title: a.title, go: { asset: a.assetId } })),
    },
    {
      id: "week",
      kind: "report",
      title: "Weekly grow report",
      sub: `${plural(batches.length, "batch", "batches")} · ${num(forecast)} kg forecast`,
      minutes: 3,
      lede: `Every batch on the campus, from seeding to the truck: ${list((["SEEDING", "CULTIVATION", "HARVEST", "QUALITY", "COLD_CHAIN"] as StageKey[]).map((s) => `${byStage(s).length} in ${STAGE[s].toLowerCase()}`))}.`,
      place: "SITE",
      tags: ["Batches", "Forecast", "Health"],
      stats: [
        { label: "Batches", value: num(batches.length) },
        { label: "Forecast", value: `${num(forecast)} kg` },
        { label: "Healthy", value: `${num(batches.length - risky.length)} of ${batches.length}`, tone: risky.length ? undefined : "good" },
        { label: "Orders", value: num(orders.length) },
      ],
      sections: [
        { h: "What's growing", p: list(Object.entries(batches.reduce<Record<string, number>>((m, b) => ((m[b.cropName] = (m[b.cropName] ?? 0) + b.plants), m), {})).map(([c, n]) => `${num(n)} ${c.toLowerCase()} plants`)) + "." },
        { h: "Batches to watch", p: risky.length ? risky.map((b) => `${b.code} (${b.cropName}, ${STAGE[b.stage].toLowerCase()}): ${b.headline.replace(/\.$/, "")}.`).join(" ") : "Every batch is healthy this week." },
        { h: "Forecast", p: `The twin forecasts ${num(forecast)} kg across the batches in flight, with grade A forecast between ${pct(Math.min(...batches.map((b) => b.gradeA)))} and ${pct(Math.max(...batches.map((b) => b.gradeA)))}.` },
      ],
      items: batches.slice(0, 6).map((b) => {
        const v = b.route.find((r) => r.status === "ACTIVE") ?? b.route[b.route.length - 1];
        return { id: b.id, eyebrow: `${STAGE[b.stage]} · day ${b.cycleDay} of ${b.cycleDays}`, title: `${b.code} · ${b.cropName}`, go: { asset: v?.assetIds.find((id) => sim.assets[id]) } };
      }),
    },
    {
      id: "climate",
      kind: "report",
      title: "Climate stability",
      sub: drifting.length ? `${plural(drifting.length, "reading")} out of band` : "All rooms in band",
      minutes: 2,
      lede: drifting.length ? `${list([...new Set(drifting.map((d) => d.r.name))])} ${new Set(drifting.map((d) => d.r.id)).size === 1 ? "is" : "are"} outside the target band on ${plural(drifting.length, "reading")}.` : "Every grow room and glasshouse compartment is holding its band.",
      place: drifting[0]?.r.zoneId ?? "SITE",
      tags: ["Grow rooms", "Glasshouse", "VPD · temp · CO₂"],
      stats: rooms.slice(0, 4).map((r) => ({ label: r.name.replace("Grow Room ", "Room "), value: r.metrics.vpd ? fmtM(r.metrics.vpd) : r.metrics.temp ? fmtM(r.metrics.temp) : "—", tone: outOfBand(r).length ? "bad" : "good" })),
      sections: [
        { h: "Out of band", p: drifting.length ? drifting.map(({ r, m }) => `${r.name}: ${m.label} ${fmtM(m)} (band ${m.low}–${m.high}).`).join(" ") : "Nothing is outside its band right now." },
        { h: "How to read it", p: "Each room's controller drives toward its setpoint; the band is what the crop tolerates. A reading drifting toward an edge shows first as a tinted tile in the panel, then as an alert with a recommended correction." },
      ],
      items: rooms.map((r) => ({ id: r.id, eyebrow: outOfBand(r).length ? `${plural(outOfBand(r).length, "reading")} out of band` : "In band", title: r.name, go: { asset: r.id } })),
    },
    {
      id: "harvest",
      kind: "report",
      title: "Harvest and QA",
      sub: `${byStage("HARVEST").length + byStage("QUALITY").length} batches on the line`,
      minutes: 2,
      lede: `What's being cut, washed and checked today, and how it's grading: ${pct(k.gradeA)} grade A against a ${pct(k.gradeATarget)} target.`,
      place: "HARV",
      tags: ["Harvest", "Line QA", "Grade"],
      stats: [
        { label: "In harvest", value: num(byStage("HARVEST").length) },
        { label: "In QA", value: num(byStage("QUALITY").length) },
        { label: "Grade A", value: pct(k.gradeA), tone: k.gradeA >= k.gradeATarget ? "good" : "bad" },
        { label: "Trays / hour", value: num(k.traysPerHour) },
      ],
      sections: [
        { h: "On the line", p: [...byStage("HARVEST"), ...byStage("QUALITY")].map((b) => `${b.code}, ${b.cropName.toLowerCase()} (${STAGE[b.stage].toLowerCase()}, ${Math.round(b.stageProgress * 100)} % through).`).join(" ") || "Nothing on the line right now." },
        { h: "Grading", p: assets.filter((a) => a.metrics.passRate).map((a) => `${a.name} passing ${fmtM(a.metrics.passRate!)}${a.metrics.rejectRate ? `, rejecting ${fmtM(a.metrics.rejectRate)}` : ""}.`).join(" ") || "No QA station readings." },
      ],
      items: [...byStage("HARVEST"), ...byStage("QUALITY")].map((b) => ({ id: b.id, eyebrow: STAGE[b.stage], title: `${b.code} · ${b.cropName}`, go: { asset: (b.route.find((r) => r.status === "ACTIVE") ?? b.route[0]).assetIds.find((id) => sim.assets[id]) } })),
    },
    {
      id: "dispatch",
      kind: "report",
      title: "Cold chain and dispatch",
      sub: `${plural(orders.length, "order")} · ${pct(k.onTimeDispatch)} on time`,
      minutes: 1,
      lede: `Orders going out and the trucks they're loading onto. ${pct(k.onTimeDispatch)} left on time.`,
      place: "COLD",
      tags: ["Cold chain", "Orders", "Trucks"],
      stats: [
        { label: "Orders", value: num(orders.length) },
        { label: "Cases", value: num(orders.reduce((s, b) => s + (b.order?.cases ?? 0), 0)) },
        { label: "In cold chain", value: num(byStage("COLD_CHAIN").length) },
        { label: "On time", value: pct(k.onTimeDispatch) },
      ],
      sections: [{ h: "Orders", p: orders.map((b) => `${b.order!.customer}: ${b.order!.cases} cases of ${b.cropName.toLowerCase()} on ${b.order!.truckId}, due ${new Date(b.order!.dueAt).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}.`).join(" ") || "No orders booked." }],
      items: orders.map((b) => ({ id: b.id, eyebrow: b.order!.customer, title: `${b.order!.cases} cases · ${b.order!.truckId}`, go: { asset: sim.assets[b.order!.truckId] ? b.order!.truckId : undefined, zone: "COLD" } })),
    },
    {
      id: "pick",
      kind: "plan",
      title: "Pick plan",
      sub: `${num(ripe.reduce((s, r) => s + r.trusses, 0))} ripe trusses seen by the cameras`,
      minutes: 2,
      lede: "Where tomorrow's crews should start, from what the camera rails saw on their last passes: the rows with the most ripe trusses first.",
      place: "GH",
      tags: ["Glasshouse", "Crop vision", "Labour"],
      stats: ripe.map((r) => ({ label: `${r.c.id} · ${r.c.crop === "TOMATO" ? "tomato" : "cucumber"}`, value: `${num(r.trusses)} ripe` })),
      sections: [
        { h: "Start here", p: ripe.map((r) => `${r.c.id}: ${list(r.top.map((t) => `${t.r.id} (${t.n})`))}.`).join(" ") },
        { h: "Scouting", p: ripe.some((r) => r.pests) ? ripe.filter((r) => r.pests).map((r) => `${r.c.id} has ${plural(r.pests, "plant")} with pest pressure above 35 %: scout before picking.`).join(" ") : "No pest pressure worth a detour." },
      ],
      items: ripe.flatMap((r) => r.top.slice(0, 2).map((t) => ({ id: t.r.id, eyebrow: `${r.c.id} · ${t.n} ripe trusses`, title: sim.assets[t.r.id]?.name ?? `Row ${t.r.id}`, go: { asset: sim.assets[t.r.id] ? t.r.id : r.c.id } }))),
    },
    {
      id: "tanks",
      kind: "plan",
      title: "Nutrient and tank plan",
      sub: low.length ? `${plural(low.length, "tank")} to reorder` : "Tanks are full enough",
      minutes: 1,
      lede: low.length ? `${list(low.map((t) => t.name))} ${low.length === 1 ? "is" : "are"} under 40 %. Order now and the stock lands before the draw empties ${low.length === 1 ? "it" : "them"}.` : "Every tank has more than a few days at today's draw.",
      place: "UTIL",
      tags: ["Fertigation", "Tanks", "Ordering"],
      stats: tanks.slice(0, 4).map((t) => ({ label: t.id, value: fmtM(t.metrics.level!), tone: (t.metrics.level?.value ?? 100) < 40 ? "bad" : "good" })),
      sections: [{ h: "Levels", p: tanks.map((t) => `${t.name}: ${fmtM(t.metrics.level!)}.`).join(" ") }],
      items: tanks.map((t) => ({ id: t.id, eyebrow: `${fmtM(t.metrics.level!)} full`, title: t.name, go: { asset: t.id } })),
    },
  ];
}

function Reports({ onClose }: { onClose: () => void }) {
  const sim = useTwin((s) => s.sim);
  // Written once when opened, so the page doesn't reflow under the reader every tick.
  const blocks = useMemo(() => buildBlocks(sim), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState<"all" | "report" | "plan">("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(blocks[0].id);
  const shown = blocks.filter((b) => (kind === "all" || b.kind === kind) && (!q || `${b.title} ${b.sub} ${b.tags.join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const i = blocks.findIndex((b) => b.id === sel);
  const b = blocks[i];
  const next = blocks[i + 1];
  return (
    <>
      <Header icon={<BookOpenText className="size-5" />} title="Reports and plans" meta={`${blocks.filter((x) => x.kind === "report").length} reports · ${blocks.filter((x) => x.kind === "plan").length} plans · written from the live twin`} onClose={onClose} />
      <div className="grid min-h-0 flex-1 grid-cols-[340px_1fr]">
        <aside className="flex min-h-0 flex-col border-r border-line bg-panel-2">
          <div className="flex flex-col gap-2.5 p-4 pb-3">
            <label className="flex h-10 items-center gap-2 rounded-[10px] bg-panel px-3 ring-1 ring-line ring-inset focus-within:ring-select-line">
              <Search className="size-4 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a report or plan" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint" />
            </label>
            <div className="grid grid-cols-3 gap-0.5 rounded-[10px] bg-panel-3 p-0.5">
              {(["all", "report", "plan"] as const).map((k) => (
                <button key={k} type="button" onClick={() => setKind(k)} className={cn("h-8 rounded-[8px] text-[12.5px] font-medium transition-colors", kind === k ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.08)]" : "text-muted hover:text-ink")}>
                  {k === "all" ? "All" : k === "report" ? "Reports" : "Plans"}
                </button>
              ))}
            </div>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {shown.map((x) => {
              const n = blocks.indexOf(x) + 1;
              const on = x.id === sel;
              return (
                <div key={x.id} className={cn("mb-1 rounded-[12px] transition-colors", on ? "bg-panel shadow-[0_1px_2px_rgb(15_18_16/0.06),0_0_0_1px_rgb(17_20_18/0.06)]" : "hover:bg-panel-3")}>
                  <button type="button" onClick={() => setSel(x.id)} className="flex w-full items-center gap-3 px-3 py-3 text-left">
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[8px] font-mono text-[12px] font-semibold", on ? "bg-solid text-on-solid" : "text-muted ring-1 ring-line-2 ring-inset")}>{String(n).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{x.title}</span>
                      <span className="block truncate text-[11.5px] text-muted">{x.sub}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-faint" />
                  </button>
                  {on && x.items.length ? (
                    <div className="flex flex-col pb-1.5">
                      {x.items.slice(0, 4).map((it) => (
                        <button key={it.id} type="button" onClick={() => goTo(it.go)} className="group flex items-center gap-3 rounded-[8px] py-2 pr-3 pl-[56px] text-left hover:bg-panel-3">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] text-muted">{it.eyebrow}</span>
                            <span className="block truncate text-[12.5px] text-ink">{it.title}</span>
                          </span>
                          <ArrowRight className="size-3.5 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {!shown.length ? <p className="px-3 py-6 text-[12.5px] text-muted">Nothing matches “{q}”.</p> : null}
          </div>
          <button type="button" onClick={() => setSel(blocks.find((x) => x.kind === "plan")!.id)} className="flex items-center gap-3 border-t border-line px-5 py-3.5 text-left hover:bg-panel-3">
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-select-ink">Tomorrow's plans</span>
              <span className="block text-[11.5px] text-muted">Pick plan and tank orders, from today's readings</span>
            </span>
            <ArrowRight className="size-4 text-select-ink" />
          </button>
        </aside>
        <div className="flex min-h-0 flex-col">
          <AnimatePresence mode="wait" initial={false}>
            <motion.article key={b.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-14 pt-10 pb-10">
              <div className="max-w-[760px]">
                <div className="text-[12.5px] text-muted">
                  {b.kind === "plan" ? "Plan" : "Report"} {String(i + 1).padStart(2, "0")} · {b.minutes} min read
                </div>
                <h3 className="studio-serif mt-2 text-[44px] leading-[1.04] tracking-[-0.02em] text-ink">{b.title}</h3>
                <p className="mt-3 max-w-[600px] text-[15.5px] leading-[1.6] text-ink-2">{b.lede}</p>
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
                  <button type="button" onClick={() => goTo({ zone: b.place })} className="flex items-center gap-1.5 font-medium text-select-ink hover:underline">
                    <MapIcon className="size-3.5" />
                    Show {b.place === "SITE" ? "the whole campus" : ZONE_BY_ID[b.place].short} in the twin
                  </button>
                  <span className="text-select-ink/80">{b.tags.join(" · ")}</span>
                </div>
                <div className="mt-6 grid grid-cols-4 gap-px overflow-hidden rounded-[12px] bg-line ring-1 ring-line">
                  {b.stats.map((s) => (
                    <div key={s.label} className="bg-panel px-4 py-3">
                      <div className="truncate text-[11.5px] text-muted">{s.label}</div>
                      <div className={cn("mt-1 font-mono text-[17px] tabular-nums", s.tone === "bad" ? "text-crit" : s.tone === "good" ? "text-ok" : "text-ink")}>{s.value}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-8 h-px bg-line" />
                {b.sections.map((s) => (
                  <section key={s.h} className="mt-8">
                    <h4 className="studio-serif text-[26px] leading-tight tracking-[-0.01em] text-ink">{s.h}</h4>
                    <p className="mt-2.5 text-[15.5px] leading-[1.75] text-ink-2">{s.p}</p>
                  </section>
                ))}
              </div>
            </motion.article>
          </AnimatePresence>
          <footer className="flex h-[76px] shrink-0 items-center gap-4 border-t border-line px-8">
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] text-muted">{next ? "Next" : "First"}</div>
              <div className="truncate text-[14px] font-medium text-ink">{(next ?? blocks[0]).title}</div>
            </div>
            <button type="button" onClick={() => navigator.clipboard?.writeText(`${b.title}\n\n${b.lede}\n\n${b.sections.map((s) => `${s.h}\n${s.p}`).join("\n\n")}`)} className="flex h-10 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:bg-panel-3">
              <Copy className="size-3.5" />
              Copy text
            </button>
            <button type="button" onClick={() => setSel((next ?? blocks[0]).id)} className="flex h-10 items-center gap-2 rounded-[10px] bg-solid px-4 text-[13px] font-medium text-on-solid hover:brightness-110">
              {next ? `Open ${next.kind === "plan" ? "plan" : "report"} ${String(i + 2).padStart(2, "0")}` : "Back to the start"}
              <ArrowRight className="size-4" />
            </button>
          </footer>
        </div>
      </div>
      <div className="flex h-10 shrink-0 items-center gap-3 border-t border-line bg-panel-2 px-6 text-[11.5px] text-muted">
        <span className="font-medium text-select-ink">Simulated data</span>
        <span>Written by the twin from its own readings, not reviewed by a grower.</span>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Compare                                                             */
/* ------------------------------------------------------------------ */

type Preset = "rooms" | "glasshouse" | "batches";
const PRESETS: { id: Preset; label: string; note: string }[] = [
  { id: "rooms", label: "Grow rooms", note: "The two vertical rooms run the same lettuce recipe: any gap in climate is the room, not the crop." },
  { id: "glasshouse", label: "Glasshouse", note: "Compartments share the boiler and the screens: a gap points at a vent, a pipe loop or a camera rail's reading." },
  { id: "batches", label: "Batches", note: "Two batches side by side: progress, forecast and grade, to see whether a recipe change paid off." },
];
const CLIMATE: MetricKey[] = ["temp", "rh", "vpd", "co2", "ppfd", "dli", "ec", "ph"];

interface Row {
  label: string;
  a?: number;
  b?: number;
  unit: string;
  digits: number;
  /** Band, to place both readings on one scale. */
  low?: number;
  high?: number;
  /** Which way is better, if either. */
  better?: "high" | "low";
}

function Compare({ onClose }: { onClose: () => void }) {
  const sim = useTwin((s) => s.sim);
  const [preset, setPreset] = useState<Preset>("rooms");
  const options = useMemo(() => {
    if (preset === "batches") return Object.values(sim.batches).map((b) => ({ id: b.id, label: `${b.code} · ${b.cropName}` }));
    return Object.values(sim.assets)
      .filter((a) => a.kind === (preset === "rooms" ? "ROOM" : "COMPARTMENT"))
      .map((a) => ({ id: a.id, label: a.name }));
  }, [preset, sim.assets, sim.batches]);
  const [pick, setPick] = useState<[string, string]>(["", ""]);
  useEffect(() => setPick([options[0]?.id ?? "", options[1]?.id ?? options[0]?.id ?? ""]), [options.length, preset]); // eslint-disable-line react-hooks/exhaustive-deps
  const [a, b] = pick;
  const rows: Row[] = useMemo(() => {
    if (preset === "batches") {
      const x = sim.batches[a] as Batch | undefined, y = sim.batches[b] as Batch | undefined;
      return [
        { label: "Cycle progress", a: x && (x.cycleDay / x.cycleDays) * 100, b: y && (y.cycleDay / y.cycleDays) * 100, unit: "%", digits: 0, low: 0, high: 100 },
        { label: "Forecast", a: x?.forecastKg, b: y?.forecastKg, unit: "kg", digits: 0, better: "high" },
        { label: "Forecast per plant", a: x && (x.forecastKg / x.plants) * 1000, b: y && (y.forecastKg / y.plants) * 1000, unit: "g", digits: 0, better: "high" },
        { label: "Grade A", a: x && x.gradeA * 100, b: y && y.gradeA * 100, unit: "%", digits: 1, low: 80, high: 100, better: "high" },
        { label: "Plants", a: x?.plants, b: y?.plants, unit: "", digits: 0 },
        { label: "Trays", a: x?.trays, b: y?.trays, unit: "", digits: 0 },
      ];
    }
    const x = sim.assets[a], y = sim.assets[b];
    return CLIMATE.filter((k) => x?.metrics[k] || y?.metrics[k]).map((k) => {
      const m = (x?.metrics[k] ?? y?.metrics[k])!;
      return { label: m.label, a: x?.metrics[k]?.value, b: y?.metrics[k]?.value, unit: m.unit, digits: m.precision, low: m.low, high: m.high };
    });
  }, [preset, a, b, sim]);
  const name = (id: string) => options.find((o) => o.id === id)?.label ?? "—";
  const sub = (id: string) => {
    if (preset === "batches") {
      const x = sim.batches[id];
      return x ? `${STAGE[x.stage]} · day ${x.cycleDay} of ${x.cycleDays} · ${x.health === "HEALTHY" ? "healthy" : x.health === "WATCH" ? "watch" : "at risk"}` : "";
    }
    const x = sim.assets[id];
    return x ? `${x.activity} · ${outOfBand(x).length ? `${plural(outOfBand(x).length, "reading")} out of band` : "all in band"}` : "";
  };
  const open = (id: string) => {
    if (preset === "batches") {
      const x = sim.batches[id];
      const v = x?.route.find((r) => r.status === "ACTIVE") ?? x?.route[0];
      useStudio.getState().open(null);
      twin().selectBatch(id, { trace: true });
      const asset = v?.assetIds.find((i) => sim.assets[i]);
      if (asset) twin().select(asset, { fly: true });
      return;
    }
    goTo({ asset: id });
  };
  const note = PRESETS.find((p) => p.id === preset)!.note;
  return (
    <>
      <Header icon={<Columns2 className="size-5" />} title="Compare" meta="Benchmark two rooms, compartments or batches, reading by reading" onClose={onClose} />
      <div className="flex shrink-0 flex-col gap-2 border-b border-line px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Compare" className="flex items-center gap-0.5 rounded-full bg-panel-3 p-0.5">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => setPreset(p.id)} className={cn("h-8 rounded-full px-3.5 text-[12.5px] font-medium transition-colors", preset === p.id ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.08)]" : "text-muted hover:text-ink")}>
                {p.label}
              </button>
            ))}
          </div>
          <span className="h-5 w-px bg-line" />
          <Picker value={a} options={options} onChange={(v) => setPick([v, b])} label="Left" />
          <span className="text-[12px] text-faint">vs</span>
          <Picker value={b} options={options} onChange={(v) => setPick([a, v])} label="Right" />
          <button type="button" onClick={() => setPick([b, a])} className="h-8 rounded-full px-3 text-[12.5px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:bg-panel-3">
            Swap
          </button>
        </div>
        <p className="text-[12.5px] text-muted">{note}</p>
      </div>
      <div className="scroll-thin grid min-h-0 flex-1 grid-cols-[1fr_1.15fr_1fr] gap-0 overflow-y-auto bg-panel-2">
        <Side name={name(a)} sub={sub(a)} tone="a" onOpen={() => open(a)} />
        <div className="flex flex-col border-x border-line bg-panel px-6 pt-6 pb-8">
          <div className="text-[11px] font-medium tracking-[0.06em] text-faint uppercase">Reading by reading</div>
          {rows.map((r) => (
            <CompareRow key={r.label} r={r} />
          ))}
        </div>
        <Side name={name(b)} sub={sub(b)} tone="b" onOpen={() => open(b)} />
      </div>
    </>
  );
}

function Picker({ value, options, onChange, label }: { value: string; options: { id: string; label: string }[]; onChange: (v: string) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 max-w-[240px] rounded-full bg-panel px-3 text-[12.5px] font-medium text-ink ring-1 ring-line-2 outline-none ring-inset">
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Side({ name, sub, tone, onOpen }: { name: string; sub: string; tone: "a" | "b"; onOpen: () => void }) {
  return (
    <div className="flex flex-col items-start px-7 pt-6">
      <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] uppercase", tone === "a" ? "bg-solid text-on-solid" : "bg-select-soft text-select-ink ring-1 ring-select-line ring-inset")}>{tone === "a" ? "Left" : "Right"}</span>
      <h3 className="studio-serif mt-4 text-[34px] leading-[1.06] tracking-[-0.015em] text-ink">{name}</h3>
      <p className="mt-2 text-[13px] leading-[1.5] text-muted">{sub}</p>
      <button type="button" onClick={onOpen} className="mt-4 flex h-9 items-center gap-2 rounded-[10px] px-3 text-[12.5px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:bg-panel-3">
        <MapIcon className="size-3.5" />
        Show in the twin
      </button>
    </div>
  );
}

function CompareRow({ r }: { r: Row }) {
  const f = (v?: number) => (v == null || Number.isNaN(v) ? "—" : `${num(v, r.digits)}${r.unit ? ` ${r.unit}` : ""}`);
  const d = r.a != null && r.b != null ? r.b - r.a : undefined;
  // One scale for both: the band if it has one, else zero to the larger reading.
  const lo = r.low ?? 0;
  const hi = r.high ?? Math.max(r.a ?? 0, r.b ?? 0, 1) * 1.1;
  const span = Math.max(1e-6, hi - lo);
  const pad = span * 0.25;
  const pos = (v?: number) => (v == null ? undefined : Math.min(100, Math.max(0, ((v - (lo - (r.low != null ? pad : 0))) / (span + (r.low != null ? pad * 2 : 0))) * 100)));
  const bandL = r.low != null ? pos(r.low)! : 0, bandR = r.high != null && r.low != null ? pos(r.high)! : 0;
  const pa = pos(r.a), pb = pos(r.b);
  const out = (v?: number) => v != null && r.low != null && r.high != null && (v < r.low || v > r.high);
  const tone = d == null || !r.better || Math.abs(d) < 1e-9 ? "text-muted" : (r.better === "high" ? d > 0 : d < 0) ? "text-ok" : "text-crit";
  return (
    <div className="border-b border-line py-3.5 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn("w-[30%] font-mono text-[14px] tabular-nums", out(r.a) ? "text-crit" : "text-ink")}>{f(r.a)}</span>
        <span className="text-center text-[12px] font-medium text-muted">{r.label}</span>
        <span className={cn("w-[30%] text-right font-mono text-[14px] tabular-nums", out(r.b) ? "text-crit" : "text-ink")}>{f(r.b)}</span>
      </div>
      <div className="relative mt-2 h-[6px] rounded-full bg-panel-3">
        {r.low != null ? <span className="absolute inset-y-0 rounded-full bg-select-soft ring-1 ring-select-line ring-inset" style={{ left: `${bandL}%`, width: `${bandR - bandL}%` }} /> : null}
        {pa != null ? <span className="absolute top-1/2 size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-solid ring-2 ring-panel" style={{ left: `${pa}%` }} /> : null}
        {pb != null ? <span className="absolute top-1/2 size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-select ring-2 ring-panel" style={{ left: `${pb}%` }} /> : null}
      </div>
      <div className={cn("mt-1.5 text-center font-mono text-[11px] tabular-nums", tone)}>{d == null ? "" : Math.abs(d) < Math.pow(10, -r.digits) / 2 ? "level" : `right ${d > 0 ? "+" : "−"}${num(Math.abs(d), r.digits)}${r.unit ? ` ${r.unit}` : ""}`}</div>
    </div>
  );
}
