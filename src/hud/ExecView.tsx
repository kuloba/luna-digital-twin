import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Check, Eye, LayoutGrid, Play } from "lucide-react";
import type { ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { summarise } from "@/sim/cv";
import { twin, useTwin } from "@/sim/store";
import { stockDeliveryAt, stockOutAt } from "@/sim/timetravel";
import type { Alert, SimState } from "@/sim/types";
import { Indeterminate } from "./gauges";
import { RichText } from "./RichText";
import { Num } from "./ui";

/**
 * The exec "Today" view: the story in ten seconds. Three numbers, the twin,
 * and the decisions waiting today, each told as detect → explain → act →
 * verify. Every button drives the real twin underneath.
 */
export function ExecView() {
  const sim = useTwin((s) => s.live);
  const cards = [v2Card(sim), stockCard(sim), pestCard(sim)];
  const waiting = cards.filter((c) => c.current < 3).length;
  const now = new Date(clockNow());
  return (
    <>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} data-hud className="pointer-events-auto absolute top-[72px] left-4 z-20 w-[min(652px,calc(100%-452px))] rounded-[22px] bg-panel-3/80 p-4 pb-4 shadow-[0_0_0_1px_rgb(15_27_42/0.05)] backdrop-blur-md">
        <div className="text-[11px] font-medium tracking-[0.1em] text-muted uppercase">
          Today · {now.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · {now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}
        </div>
        <h1 className="mt-2 font-display text-[32px] leading-[1.1] tracking-[-0.032em] text-ink min-[1440px]:text-[36px]">
          Kent is on plan.{" "}
          <span className="text-muted">{waiting ? `${waiting === 1 ? "One decision is" : `${waiting} decisions are`} waiting for you.` : "Nothing is waiting for you."}</span>
        </h1>
        <ExecKpis sim={sim} />
      </motion.div>

      <motion.aside initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3, delay: 0.05 }} data-hud className="scroll-thin pointer-events-auto absolute top-[72px] right-4 bottom-4 z-20 flex w-[380px] flex-col gap-3 overflow-y-auto pb-1 min-[1440px]:w-[400px]">
        {cards.map((c, i) => (
          <ActionCard key={c.key} n={i + 1} card={c} />
        ))}
      </motion.aside>

      <div data-hud className="pointer-events-auto absolute bottom-5 left-5 z-20 flex items-center gap-2">
        <button type="button" onClick={() => twin().setExec(false)} className="flex h-9 items-center gap-2 rounded-[11px] bg-panel/95 px-3.5 text-[12.5px] font-medium text-ink shadow-[0_0_0_1px_rgb(15_27_42/0.08),0_6px_20px_-8px_rgb(15_27_42/0.25)] backdrop-blur hover:bg-panel">
          <LayoutGrid className="size-3.5" /> Open the full cockpit
        </button>
        <button
          type="button"
          onClick={() => {
            twin().setExec(false);
            twin().setTour({ active: true, step: 0 });
          }}
          className="flex h-9 items-center gap-2 rounded-[11px] bg-solid px-3.5 text-[12.5px] font-medium text-on-solid shadow-[0_6px_20px_-8px_rgb(15_27_42/0.5)] hover:bg-solid-hover"
        >
          <Play className="size-3 fill-current" /> Guided demo
        </button>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* KPIs                                                               */
/* ------------------------------------------------------------------ */

function paceShare() {
  const d = new Date(clockNow());
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.min(1, Math.max(0.18, (h - 5) / 12));
}

function ExecKpis({ sim }: { sim: SimState }) {
  const k = sim.kpis;
  const pace = k.yieldTodayKg / (k.yieldPlanKg * paceShare());
  const ready = summarise(Object.values(sim.cv.G1.plants), "TOMATO").readyKg7d + summarise(Object.values(sim.cv.G2.plants), "TOMATO").readyKg7d;
  return (
    <div className="mt-4 grid grid-cols-3 gap-2.5">
      <BigKpi label="Harvested today" value={k.yieldTodayKg} unit="kg" digits={0} note={`${Math.round(pace * 100)} % of plan pace`} tone={pace >= 0.97 ? "ok" : "warn"} />
      <BigKpi label="Tomatoes ready · 7 days" value={ready / 1000} unit="t" digits={1} note="From camera ripeness" tone="luna" onClick={() => (twin().flyToZone("GH"), twin().setCvLens("ripeness"))} />
      <BigKpi label="On-time dispatch" value={k.onTimeDispatch} unit="%" digits={1} note="This month · 3 trucks today" tone={k.onTimeDispatch >= 97 ? "ok" : "warn"} />
    </div>
  );
}

function BigKpi({ label, value, unit, digits, note, tone, onClick }: { label: string; value: number; unit: string; digits: number; note: string; tone: "ok" | "warn" | "luna"; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className={cn("flex min-w-0 flex-col gap-1.5 px-4 pt-3.5 pb-3.5 text-left panel", onClick && "transition hover:-translate-y-px")}>
      <div className="flex items-center gap-1.5">
        <span className={cn("size-1.5 rounded-full", tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : "bg-luna")} />
        <span className="truncate text-[11.5px] font-medium text-muted">{label}</span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <Num value={value} digits={digits} className="font-mono text-[34px] leading-none font-medium tracking-[-0.04em] text-ink" />
        <span className="text-[13px] text-muted">{unit}</span>
      </div>
      <div className="truncate text-[11px] text-faint">{note}</div>
    </Tag>
  );
}

/* ------------------------------------------------------------------ */
/* Action cards                                                       */
/* ------------------------------------------------------------------ */

const STEP_NAMES = ["Detect", "Explain", "Act", "Verify"];

interface Card {
  key: string;
  title: string;
  where: string;
  /** 0–3 is the step in progress; 4 means verified. */
  current: number;
  steps: [string, string, string, string];
  primary?: { label: string; onClick: () => void; icon?: ReactNode };
  show: () => void;
  busy?: boolean;
}

function ActionCard({ n, card }: { n: number; card: Card }) {
  const done = card.current >= 4;
  return (
    <div className={cn("rounded-[18px] bg-panel/97 p-4 shadow-[0_0_0_1px_rgb(15_27_42/0.07),0_10px_30px_-14px_rgb(15_27_42/0.3)] backdrop-blur", done && "bg-panel/90")}>
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold", done ? "bg-ok text-white" : "bg-solid text-on-solid")}>{done ? <Check className="size-3.5" /> : n}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] leading-tight font-semibold text-ink">{card.title}</div>
          <div className="mt-0.5 text-[11.5px] text-faint">{card.where}</div>
        </div>
        <button type="button" onClick={card.show} title="Show me in the twin" className="flex h-7 shrink-0 items-center gap-1 rounded-[8px] px-2 text-[11.5px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:bg-panel-2">
          <Eye className="size-3.5" /> Show me
        </button>
      </div>

      <div className="mt-3 flex items-center gap-1">
        {STEP_NAMES.map((s, i) => (
          <div key={s} className="flex min-w-0 flex-1 flex-col gap-1">
            <div className={cn("h-1 rounded-full transition-colors duration-500", i < card.current ? "bg-ok" : i === card.current ? "bg-luna" : "bg-panel-4")} />
            <span className={cn("text-[10px] font-medium tracking-[0.04em] uppercase", i < card.current ? "text-ok-ink" : i === card.current ? "text-luna-ink" : "text-faint")}>{s}</span>
          </div>
        ))}
      </div>

      <ol className="mt-3 flex flex-col gap-2">
        {card.steps.map((t, i) =>
          i <= card.current ? (
            <li key={i} className={cn("flex gap-2 text-[12.5px] leading-[1.5]", i === card.current ? "text-ink" : "text-muted")}>
              <span className={cn("mt-[3px] flex size-3.5 shrink-0 items-center justify-center rounded-full", i < card.current ? "bg-ok-soft text-ok" : "bg-luna-soft text-luna-ink")}>
                {i < card.current ? <Check className="size-2.5" strokeWidth={3} /> : <span className="size-1.5 rounded-full bg-current" />}
              </span>
              <span className="min-w-0">
                <RichText text={t} chipSize="sm" />
              </span>
            </li>
          ) : null,
        )}
      </ol>
      {card.busy ? <Indeterminate className="mt-2.5" /> : null}

      <AnimatePresence initial={false}>
        {card.primary ? (
          <motion.button
            key={card.primary.label}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            type="button"
            onClick={card.primary.onClick}
            className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-[10px] bg-solid text-[12.5px] font-medium text-on-solid shadow-[inset_0_1px_0_rgb(255_255_255/0.15),0_1px_2px_rgb(0_0_0/0.2)] transition hover:bg-solid-hover"
          >
            {card.primary.icon ?? null}
            {card.primary.label}
            {!card.primary.icon ? <ArrowRight className="size-3.5" /> : null}
          </motion.button>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

const fmtWhen = (t: number) => `${new Date(t).toLocaleDateString("en-US", { weekday: "short" })} ${new Date(t).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}`;

function latest(sim: SimState, incident: string): Alert | undefined {
  return [...sim.alerts].reverse().find((a) => a.incidentId === incident);
}

/** Grow Room V2 climate: the live incident, end to end. */
function v2Card(sim: SimState): Card {
  const a = latest(sim, "vpd-v2");
  const show = () => {
    const st = twin();
    st.setLayer("heat", "vpd");
    st.flyToZone("V2");
  };
  const start = () => {
    const st = twin();
    if (!latest(st.live, "vpd-v2")) st.triggerIncident("vpd-v2", 170);
    show();
  };
  const room = sim.assets.V2;
  const hvac = sim.assets["HVAC-V2"];
  if (!a)
    return {
      key: "v2",
      title: "Grow Room V2 is drifting",
      where: "Vertical farm · 16 towers · LET-1124 leaf quality at risk",
      current: 0,
      steps: [`[[HVAC-V2]] lost a cooling stage; humidity in [[V2]] is ${formatNumber(room.metrics.rh!.value)} % and heading out of band.`, "", "", ""],
      primary: { label: "Show me what Luna sees", onClick: start },
      show: start,
    };
  const steps: Card["steps"] = [
    `[[V2]] ${a.title.replace(/^Grow Room V2 /, "")}. ${hvac.activity}.`,
    a.recommendation.rationale,
    `${a.recommendation.title}.`,
    a.status === "RESOLVED" ? a.verification ?? "Recovered and verified." : `Applied by ${a.approvedBy?.split(" · ")[0] ?? "you"}. Luna is tracking VPD back into band.`,
  ];
  if (a.status === "OPEN") return { key: "v2", title: "Grow Room V2 is drifting", where: "Vertical farm · LET-1124 leaf quality at risk", current: 2, steps, show, primary: { label: "Approve the fix", icon: <Check className="size-3.5" />, onClick: () => twin().approveAlert(a.id) } };
  return { key: "v2", title: a.status === "RESOLVED" ? "Grow Room V2 is back in band" : "Grow Room V2 is recovering", where: "Vertical farm · LET-1124 leaf quality at risk", current: a.status === "RESOLVED" ? 4 : 3, steps, show, busy: a.status === "RESOLVING" };
}

/** Stock B: a forecast problem, solved today. */
function stockCard(sim: SimState): Card {
  const now = clockNow();
  const out = stockOutAt(sim, now);
  const delivery = stockDeliveryAt(sim);
  const level = sim.assets["TANK-B"].metrics.level!.value;
  const days = (out - now) / 86_400_000;
  const toDays = (t: number) => (t - now) / 86_400_000;
  const show = () => {
    twin().setLayer("heat", null);
    twin().select("TANK-B", { fly: true });
  };
  const steps: Card["steps"] = [
    `[[TANK-B]] Stock B is at ${formatNumber(level)} %, about ${formatNumber(days, 1)} days at today's draw.`,
    `It runs dry ${fmtWhen(out)}. The supplier needs 2 days, and without B the dosers can't hold EC for the rooms or the glasshouse.`,
    delivery ? `Ordered 12 m³ for ${fmtWhen(delivery)}.` : "Order 12 m³ today for a Thursday 07:30 delivery.",
    delivery ? `Forecast shows B refilled ${fmtWhen(delivery)} and never under the 2-day buffer.` : "",
  ];
  if (!delivery)
    return {
      key: "stock",
      title: "Stock B runs out Friday",
      where: "Fertigation yard · feeds V1, V2 and the glasshouse",
      current: 2,
      steps,
      show,
      primary: { label: "Place the order", icon: <Check className="size-3.5" />, onClick: () => twin().takeAction("reorder-stock-b", "Stock B ordered: 12 m³ (100×), delivery tomorrow 07:30.", "TANK-B") },
    };
  return {
    key: "stock",
    title: "Stock B is covered",
    where: "Fertigation yard · feeds V1, V2 and the glasshouse",
    current: 4,
    steps,
    show,
    primary: { label: "See it in the forecast", onClick: () => {
        // The forecast lives on the time bar, which is part of the cockpit.
        const st = twin();
        st.setExec(false);
        st.select("TANK-B", { fly: true });
        st.setViewDays(Math.max(toDays(delivery) + 0.1, 0.5));
      } },
  };
}

/** Whitefly in G2: crop vision finds it, a biological release fixes it. */
function pestCard(sim: SimState): Card {
  const g2 = summarise(Object.values(sim.cv.G2.plants), "TOMATO");
  const wf = g2.pests.find((p) => p.kind === "Whitefly") ?? g2.pests[0];
  const released = sim.actions?.["release-encarsia-g2"];
  const show = () => {
    const st = twin();
    st.setLayer("heat", null);
    st.flyToZone("GH");
    st.setCvLens("pests");
  };
  const share = wf ? (wf.plants / Math.max(1, g2.plants)) * 100 : 0;
  const steps: Card["steps"] = [
    wf ? `Cameras count ${wf.kind.toLowerCase()} on **${formatNumber(wf.plants)} plants** in [[G2]], worst at row ${wf.worstRow.replace(/^G2-R0?/, "")}.` : "Cameras see no pest pressure in [[G2]].",
    `That's ${formatNumber(share, 1)} % of the compartment, over the 5 % release threshold. A spray would hold the harvest 3 days; a biological release doesn't.`,
    released ? "Encarsia formosa released in G2 rows 2–6." : "Release Encarsia formosa (3 per m²) in G2 rows 2–6.",
    released ? "The scout bots re-score those rows every pass; Luna reports the trend each morning." : "",
  ];
  if (!released)
    return { key: "pest", title: "Whitefly building in G2", where: "Glasshouse · tomatoes · TOM-1092", current: 2, steps, show, primary: { label: "Approve the release", icon: <Check className="size-3.5" />, onClick: () => twin().takeAction("release-encarsia-g2", "Biological release approved: Encarsia formosa in G2 rows 2–6.", "G2") } };
  return { key: "pest", title: "Whitefly release approved", where: "Glasshouse · tomatoes · TOM-1092", current: 4, steps, show };
}
