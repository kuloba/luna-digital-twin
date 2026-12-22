import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn, formatAgo } from "@/lib/format";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin } from "@/sim/store";
import { timelineEvents } from "@/sim/timetravel";
import { useStudio } from "@/studio/state";
import { clockNow } from "@/lib/clock";
import type { Alert, Metric } from "@/sim/types";
import { Indeterminate } from "./gauges";
import { askLuna } from "./luna-chat";
import { EntityChip } from "./RichText";
import { LunaMark, Num, Pill, Sparkline, type Tone } from "./ui";

/* ------------------------------------------------------------------ */
/* Alert card (brief, chat attachments, inspector)                    */
/* ------------------------------------------------------------------ */

/**
 * Scroll the info panel so an alert's card sits at the top of the view, once the panel has mounted it
 * (after a fly and a tab switch). Gives up quietly after ~2 s if the card never shows.
 */
export function revealAlert(id: string) {
  const t0 = performance.now();
  const find = () => document.querySelector<HTMLElement>(`[data-tour="right-panel"] [data-alert-id="${CSS.escape(id)}"]`);
  const go = () => {
    const el = find();
    if (!el) {
      if (performance.now() - t0 < 2000) requestAnimationFrame(go);
      return;
    }
    // wait for the panel's enter transition, then scroll the nearest scroller (never the panel itself)
    setTimeout(() => {
      const card = find();
      if (!card) return;
      let sc = card.parentElement;
      while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      if (!sc) return;
      // clear anything stuck to the scroller's top (a sticky back bar)
      let stuck = 0;
      for (const c of Array.from(sc.children) as HTMLElement[]) if (getComputedStyle(c).position === "sticky" && c.offsetHeight && c.getBoundingClientRect().top <= sc.getBoundingClientRect().top + 1) stuck = Math.max(stuck, c.offsetHeight);
      const top = card.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - stuck - 12;
      sc.scrollTo({ top, behavior: "smooth" });
      card.animate([{ boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-select) 35%, transparent)" }, { boxShadow: "0 0 0 0 transparent" }], { duration: 1400, delay: 300, easing: "ease-out" });
    }, 260);
  };
  requestAnimationFrame(go);
}

export function AlertCard({ alert, compact }: { alert: Alert; compact?: boolean }) {
  const approveAlert = useTwin((s) => s.approveAlert);
  const metric = useTwin((s) => (alert.metricKey ? s.sim.assets[alert.assetId]?.metrics[alert.metricKey] : undefined));
  const [steps, setSteps] = useState(false);
  // The Alerts page lists live alerts and the past week's replayed ones (incidentsFor); a forecast has no record yet.
  const recorded = useTwin((s) => s.live.alerts.some((a) => a.id === alert.id) || (alert.view === "history" && timelineEvents(s.live, clockNow()).some((e) => e.id === alert.id && e.kind === "history" && e.end >= -7)));
  const r = alert.recommendation;
  const tone: Tone = alert.status === "RESOLVED" ? "ok" : alert.status === "RESOLVING" ? "info" : alert.severity === "CRITICAL" ? "crit" : "warn";
  const label = alert.view === "forecast" ? (alert.severity === "CRITICAL" ? "Forecast · critical" : "Forecast") : alert.status === "RESOLVED" ? "Verified" : alert.status === "RESOLVING" ? "Recovering" : alert.severity === "CRITICAL" ? "Critical" : "Watch";
  return (
    <div data-alert-id={alert.id} className={cn("rounded-[9px] bg-panel p-3 ring-1 ring-inset", tone === "crit" ? "ring-crit-line" : tone === "warn" ? "ring-warn-line" : tone === "info" ? "ring-info-line" : "ring-ok-line")}>
      <div className="flex items-center gap-2">
        <Pill tone={tone} dot>
          {label}
        </Pill>
        <EntityChip id={alert.assetId} size="sm" />
        <span className="ml-auto text-[10.5px] text-faint">{alert.view ? fmtWhen(alert.createdAt) : formatAgo(alert.createdAt)}</span>
      </div>
      <div className="mt-2 text-[13px] leading-snug font-semibold text-ink">{alert.title}</div>
      {!compact ? <p className="mt-1.5 text-[12.5px] leading-[1.6] text-muted">{alert.detail}</p> : null}
      {metric ? <LiveMetric metric={metric} label={alert.view === "history" ? "then" : alert.view === "forecast" ? "projected" : "live"} /> : null}
      {alert.batchIds.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-faint">
          At risk
          {alert.batchIds.map((b) => (
            <EntityChip key={b} id={b} size="sm" />
          ))}
        </div>
      ) : null}
      {alert.status === "OPEN" ? (
        <div className="mt-3 rounded-[8px] bg-luna-soft/70 p-3 ring-1 ring-luna-line ring-inset">
          <div className="flex items-center gap-1.5">
            <LunaMark className="h-3 w-3.5" />
            <span className="text-[10.5px] font-semibold text-luna-ink">Luna recommends</span>
            <span className="ml-auto font-mono text-[10px] text-luna-ink/80">{Math.round(r.confidence * 100)} % confidence</span>
          </div>
          <div className="mt-1.5 text-[13px] font-semibold text-ink">{r.title}</div>
          <p className="mt-1.5 text-[12.5px] leading-[1.6] text-ink-2">{r.rationale}</p>
          <button type="button" onClick={() => setSteps((v) => !v)} className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-luna-ink">
            {r.steps.length} steps <ChevronDown className={cn("size-3 transition-transform", steps && "rotate-180")} />
          </button>
          {steps ? (
            <ol className="mt-2 flex flex-col gap-1.5 text-[12px] leading-[1.55] text-ink-2">
              {r.steps.map((st, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-full bg-panel font-mono text-[9.5px] text-luna-ink ring-1 ring-luna-line">{i + 1}</span>
                  {st}
                </li>
              ))}
            </ol>
          ) : null}
          <div className="mt-2 text-[11.5px] leading-[1.45] text-muted">
            <span className="font-medium text-ink-2">Expected · </span>
            {r.expected}
          </div>
          {alert.view ? (
            <OffLiveAction alert={alert} />
          ) : (
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-tour="approve"
              onClick={() => approveAlert(alert.id)}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] bg-solid px-3 text-[12px] font-medium whitespace-nowrap text-on-solid shadow-[inset_0_1px_0_rgb(255_255_255/0.15),0_1px_2px_rgb(0_0_0/0.2)] transition hover:bg-solid-hover"
            >
              <Check className="size-3.5" /> Approve
            </button>
            {!compact ? (
              <button type="button" onClick={() => askLuna(`Why is ${alert.assetId} flagged?`)} className="flex h-8 shrink-0 items-center rounded-[6px] px-2.5 text-[12px] font-medium whitespace-nowrap text-ink-2 ring-1 ring-line-2 transition ring-inset hover:bg-panel">
                Ask why
              </button>
            ) : null}
            <span className="ml-auto truncate text-[10.5px] text-faint">Owner · {r.owner}</span>
          </div>
          )}
        </div>
      ) : alert.status === "RESOLVING" ? (
        <div className="mt-3 rounded-[8px] bg-info-soft p-3">
          <div className="text-[12px] font-medium text-info-ink">Applied · verifying recovery</div>
          <div className="mt-0.5 text-[11.5px] leading-[1.45] text-info-ink/80">
            Approved by {alert.approvedBy?.split(" · ")[0] ?? "operator"}. {r.expected}
          </div>
          <Indeterminate className="mt-2" />
        </div>
      ) : (
        <div className="mt-3 flex items-start gap-2 rounded-[8px] bg-ok-soft p-3 text-[12px] leading-[1.45] text-ok-ink">
          <Check className="mt-px size-3.5 shrink-0" />
          <span>{alert.verification ?? "Recovered and verified."}</span>
        </div>
      )}
      {recorded ? (
        <button type="button" onClick={() => useStudio.getState().open("incidents", alert.id)} className="mt-2 text-[11.5px] font-medium text-muted underline-offset-2 hover:text-ink hover:underline">
          History and notes
        </button>
      ) : null}
    </div>
  );
}

const fmtWhen = (t: number) => new Date(t).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).replace(/,/g, "");

/** Off live there is nothing to approve: a replayed alert was handled then, a projected one is acted on from live. */
function OffLiveAction({ alert }: { alert: Alert }) {
  if (alert.view === "history") {
    return (
      <div className="mt-3 text-[11.5px] leading-[1.45] text-muted">
        Replaying {fmtWhen(alert.createdAt)}. Handled by {alert.recommendation.owner.split(" · ")[0]}.
      </div>
    );
  }
  return (
    <div className="mt-3 flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          const st = twin();
          st.setViewDays(0);
          st.select(alert.assetId, { fly: true });
        }}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] bg-select px-3 text-[12px] font-medium whitespace-nowrap text-white transition hover:bg-[#1d4ed8]"
      >
        Act on it now
      </button>
      <span className="ml-auto truncate text-[10.5px] text-faint">Back to live · {alert.recommendation.owner.split(" · ")[0]}</span>
    </div>
  );
}

function LiveMetric({ metric, label = "live" }: { metric: Metric; label?: string }) {
  const ok = inBand(metric);
  const color = ok ? "#2f9e5b" : deviation(metric) > 0.35 ? "#dc4a3d" : "#d98a0b";
  return (
    <div className="mt-2.5 flex items-center gap-3 rounded-[7px] bg-panel-2 px-2.5 py-2">
      <div className="flex flex-col">
        <span className="text-[10.5px] text-muted">{metric.label} · {label}</span>
        <span className="flex items-baseline gap-1">
          <Num value={metric.value} digits={metric.precision} className="text-[19px] font-light tabular" />
          <span className="text-[10.5px] text-muted">{metric.unit}</span>
        </span>
      </div>
      <Sparkline data={metric.history.slice(-48)} band={[metric.low, metric.high]} color={color} width={150} height={30} fill={false} className="ml-auto" />
    </div>
  );
}
