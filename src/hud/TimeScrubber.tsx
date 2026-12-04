import { AnimatePresence, motion } from "motion/react";
import { CalendarDays, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { twin, useTwin, viewModeOf } from "@/sim/store";
import { ACT_AT, confidence, focusForecast, type PlanItem } from "@/sim/forecast-focus";
import { timelineEvents, type TimelineEvent } from "@/sim/timetravel";
import { STAGES } from "@/sim/types";
import { StatusMark, type Mark } from "./ui";

/**
 * The time bar: drag back through history or forward into the forecast and
 * the whole twin follows. The track reads like a calendar strip: one column
 * per day with its date above, nights shaded, weekends tinted, and the
 * incidents that happened (or are expected) marked where they fall. Pick a
 * marker to jump to it; the arrow keys step an hour (Shift: a day).
 */

const DAY = 86_400_000;
const HOUR = 1 / 24;
const fmtDay = (t: number) => new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const fmtTime = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
/** "Sun, Nov 29 · 3:18–4:06 AM" */
const fmtWhen = (a: number, b?: number) => {
  const day = new Date(a).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  if (!b) return `${day} · ${fmtTime(a)}`;
  const [ta, pa] = fmtTime(a).split(/\s/);
  const [tb, pb] = fmtTime(b).split(/\s/);
  return `${day} · ${pa === pb ? ta : `${ta} ${pa}`}–${tb} ${pb}`;
};
/** "Tue 3 PM" */
const fmtShort = (t: number) => {
  const d = new Date(t);
  const h = d.getHours();
  return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
};
const toInput = (t: number) => new Date(t).toISOString().slice(0, 10);

const PRESETS: { label: string; range: [number, number] }[] = [
  { label: "Last 30 days", range: [-30, 0] },
  { label: "Last 14 days", range: [-14, 0] },
  { label: "Two weeks either side", range: [-14, 14] },
  { label: "Next 14 days", range: [0, 14] },
  { label: "Next 30 days", range: [0, 30] },
];

/** "4.8 d ago" / "in 5 h" for an offset in days. */
function relative(d: number) {
  const h = Math.round(Math.abs(d) * 24);
  const s = h >= 48 ? `${(h / 24).toFixed(1)} d` : `${h} h`;
  return d < 0 ? `${s} ago` : `in ${s}`;
}

/** "84 % sure" for a forecast offset. */
const pctSure = (c: number) => `${Math.round(c * 100)} % sure`;
/** Samples along the forecast's confidence curve (same count every time, so the shape can animate). */
const CURVE_N = 48;

const markOf = (e: TimelineEvent): Mark => (e.kind === "planned" ? "ok" : e.severity === "CRITICAL" ? "crit" : e.severity === "INFO" ? "info" : "warn");

export function TimeScrubber() {
  const viewDays = useTwin((s) => s.viewDays);
  const [from, to] = useTwin((s) => s.viewRange);
  const batch = useTwin((s) => s.sim.batches[s.batchId]);
  const setViewDays = useTwin((s) => s.setViewDays);
  const select = useTwin((s) => s.select);
  const selectedId = useTwin((s) => s.selectedId);
  const zone = useTwin((s) => s.focus);
  const exec = useTwin((s) => s.exec);
  const theme = useTwin((s) => s.theme);
  // What the event list depends on: Stock B's level (to a tenth) and whether it was ordered.
  const stockKey = useTwin((s) => `${s.live.assets["TANK-B"]?.metrics.level?.value.toFixed(1)}|${s.live.actions?.["reorder-stock-b"] ?? ""}`);
  const [playing, setPlaying] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverEv, setHoverEv] = useState<TimelineEvent | null>(null);
  const [hoverHz, setHoverHz] = useState(false);
  const [dragging, setDragging] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const width = useWidth(track);
  const now = clockNow();
  const span = to - from || 1;
  const pct = (d: number) => ((d - from) / span) * 100;
  const pxPerDay = width / span;

  // Play: sweep forward at half a day per second, looping through the range.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (t: number) => {
      const st = twin();
      const next = st.viewDays + ((t - last) / 1000) * 0.5;
      last = t;
      st.setViewDays(next >= st.viewRange[1] ? st.viewRange[0] : next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const events = useMemo(
    () => timelineEvents(twin().live, clockNow()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stockKey],
  );
  const visible = events.filter((e) => e.end >= from && e.d <= to);

  // The forecast follows what you're looking at: the selected object, else the place in focus, else the campus.
  const fc = useMemo(
    () => focusForecast(twin().live, clockNow(), selectedId, exec ? "SITE" : zone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedId, zone, exec, stockKey],
  );
  const focused = fc.scope !== "site" && !fc.noForecast;
  const related = (e: TimelineEvent) => !focused || fc.covers(e.assetId);
  const conf = (d: number) => confidence(d, fc.actDays);
  const plans = fc.items.filter((p) => p.end > Math.max(0, from) && p.d < to);
  // Name the focus at the forecast's end, unless the horizon label (left-anchored at the line) would run into it.
  const endLabel = fc.noForecast ? "No forecast here · campus" : fc.scope === "site" ? "Forecast" : `${fc.label} forecast`;
  const hzPx = ((fc.actDays - from) / span) * width;
  const hzLabelW = 150;
  const endLabelW = Math.min(width * 0.45, (endLabel.length + 2) * 6.4);
  const endLabelHidden = fc.actDays > from && fc.actDays < to && (hzPx > width * 0.8 || hzPx + 5 + hzLabelW > width - endLabelW - 8);
  const planAt = (d: number): PlanItem | undefined => (d > 0 ? plans.find((p) => d >= p.d - 2 / pxPerDay && d <= p.end + 2 / pxPerDay) : undefined);

  const dayAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const d = from + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * span;
    // Snap to "Now" so returning to live is easy, and onto a marker so it's easy to hit.
    if (Math.abs(d) < 8 / Math.max(pxPerDay, 1)) return 0;
    const near = visible.find((e) => Math.abs(e.d - d) * pxPerDay < 5);
    return near ? near.peak : d;
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setPlaying(false);
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setViewDays(dayAt(e.clientX));
  };
  const onMove = (e: React.PointerEvent) => {
    const d = dayAt(e.clientX);
    if (e.buttons & 1) setViewDays(d);
    else if (e.pointerType === "mouse") setHover(d);
  };
  const onUp = () => setDragging(false);

  // Keyboard: ← → an hour, Shift a day, Home back to now, PageUp/PageDown between events.
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 1 : HOUR;
    let next: number | undefined;
    if (e.key === "ArrowLeft") next = viewDays - step;
    else if (e.key === "ArrowRight") next = viewDays + step;
    else if (e.key === "Home") next = 0;
    else if (e.key === "PageUp") next = prevEvent?.peak;
    else if (e.key === "PageDown") next = nextEvent?.peak;
    if (next === undefined) return;
    e.preventDefault();
    setPlaying(false);
    setViewDays(Math.abs(next) < HOUR / 2 ? 0 : next);
  };

  const prevEvent = [...visible].reverse().find((e) => e.peak < viewDays - 0.01);
  const nextEvent = visible.find((e) => e.peak > viewDays + 0.01);
  const goTo = (e: TimelineEvent | undefined) => {
    if (!e) return;
    setPlaying(false);
    setViewDays(e.peak);
    select(e.assetId);
  };

  // Calendar days in range: [start, end] in days-from-now, clipped to the track.
  const days = useMemo(() => {
    const mid = new Date(now);
    mid.setHours(0, 0, 0, 0);
    const first = Math.floor(from) - 1;
    const out: { k: number; a: number; b: number; date: Date }[] = [];
    for (let k = first; k <= Math.ceil(to) + 1; k++) {
      const t0 = mid.getTime() + k * DAY;
      const a = (t0 - now) / DAY;
      const b = a + 1;
      if (b <= from || a >= to) continue;
      out.push({ k, a, b, date: new Date(t0) });
    }
    return out;
    // Recompute when the date changes, not every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, Math.floor(now / 600_000)]);

  // How much date to print per column, by how wide a day is on screen.
  const labelEvery = pxPerDay >= 21 ? 1 : pxPerDay >= 12 ? 2 : 7;
  const narrow = pxPerDay < 30;
  const showLabel = (k: number, date: Date) => (labelEvery === 7 ? date.getDay() === 1 : ((k % labelEvery) + labelEvery) % labelEvery === 0) || k === 0;

  const milestones = useMemo(() => {
    if (!batch) return [];
    return batch.route
      .map((v) => ({ label: STAGES.find((s) => s.key === v.stage)?.label ?? v.stage, d: (Date.parse(v.enteredAt) - now) / DAY, status: v.status }))
      // Off the ends, and clear of "now" where the playhead already sits.
      .filter((m) => m.d >= from && m.d <= to && Math.abs(m.d) * pxPerDay > 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch?.id, from, to, Math.round(pxPerDay)]);

  const at = now + viewDays * DAY;
  const mode = viewModeOf(viewDays);
  const nowIn = from <= 0 && to >= 0;
  const live = mode === "live";
  const headColor = mode === "forecast" ? "var(--color-select)" : mode === "history" ? "var(--color-hist)" : "var(--color-ink)";
  // Night shading: 21:00–05:00 of every day column, aligned to midnight.
  const midnight = days.length ? days[0].a : 0;
  const nightBg = pxPerDay >= 6 ? { backgroundImage: "linear-gradient(90deg, var(--tb-night) 0 20.8%, transparent 26% 79%, var(--tb-night) 87.5% 100%)", backgroundSize: `${pxPerDay}px 100%`, backgroundPosition: `${(midnight - from) * pxPerDay}px 0`, backgroundRepeat: "repeat-x" } : undefined;
  const hoverAt = hover === null ? null : now + hover * DAY;

  return (
    <div
      data-tour="scrubber"
      className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex h-[var(--tb)] items-center gap-3 border-t border-line bg-panel/70 px-4 text-ink backdrop-blur-xl backdrop-saturate-150 pointer-coarse:gap-2.5"
    >
      {/* off live, a thin band in the mode's colour ties the bar to the frame around the twin */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-px h-[2px] transition-opacity duration-300" style={{ background: headColor, opacity: live ? 0 : 1 }} />

      <button
        type="button"
        onClick={() => setPlaying((p) => !p)}
        aria-label={playing ? "Pause" : "Play through the range"}
        title={playing ? "Pause" : "Play through the range"}
        className={cn("control flex size-10 shrink-0 items-center justify-center rounded-full text-ink transition hover:bg-panel pointer-coarse:size-11", playing && "text-select")}
      >
        {playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
      </button>

      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Time"
        aria-valuemin={from}
        aria-valuemax={to}
        aria-valuenow={Number(viewDays.toFixed(2))}
        aria-valuetext={live ? "Live" : `${fmtDay(at)} ${fmtTime(at)}${mode === "forecast" ? `, forecast ${pctSure(conf(viewDays))}` : ""}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => (setHover(null), setHoverEv(null), setHoverHz(false))}
        onKeyDown={onKey}
        className="group/track relative h-[64px] min-w-0 flex-1 cursor-pointer touch-none outline-none select-none"
      >
        {/* date row */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[24px]">
          {days.map(({ k, a, b, date }) => {
            if (!showLabel(k, date)) return null;
            const c = (Math.max(a, from) + Math.min(b, to)) / 2;
            const cut = Math.min(b, to) - Math.max(a, from);
            if (cut * pxPerDay < Math.min(26, pxPerDay * 0.6)) return null;
            const weekend = date.getDay() === 0 || date.getDay() === 6;
            const first = date.getDate() === 1;
            const viewed = Math.floor(viewDays - a) === 0 && !live;
            return (
              <div key={k} className="absolute top-0 flex -translate-x-1/2 flex-col items-center leading-none" style={{ left: `${pct(labelEvery === 1 ? c : a + 0.5)}%` }}>
                <span className={cn("text-[9px] font-medium tracking-[0.06em] uppercase", k === 0 ? "text-ink" : first ? "text-ink-2" : "text-faint")}>
                  {k === 0 ? "Today" : first || labelEvery > 1 ? date.toLocaleDateString("en-US", { month: "short" }) : date.toLocaleDateString("en-US", { weekday: narrow ? "narrow" : "short" })}
                </span>
                <span
                  className={cn(
                    "mt-[3px] rounded-[4px] px-1 text-[11.5px] tabular",
                    k === 0 ? "font-semibold text-ink" : weekend ? "text-muted" : "text-ink-2",
                    viewed && (mode === "forecast" ? "bg-select text-white" : "bg-hist text-white"),
                  )}
                >
                  {date.getDate()}
                </span>
              </div>
            );
          })}
        </div>

        {/* the lane */}
        <div className="absolute inset-x-0 top-[28px] h-[22px] overflow-hidden rounded-[6px] bg-panel-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
          {/* the recorded past: solid, like the played part of a video scrubber. Past the playhead (in replay) it drops to half, like the buffered part. */}
          {from < 0 ? (
            <>
              <div className="absolute inset-y-0 left-0 bg-[var(--tb-past)]" style={{ right: `${100 - pct(Math.min(0, to, live ? 0 : viewDays))}%` }} />
              {!live && viewDays < 0 ? <div className="absolute inset-y-0 bg-[var(--tb-past)] opacity-45" style={{ left: `${pct(Math.max(from, viewDays))}%`, right: `${100 - pct(Math.min(0, to))}%` }} /> : null}
              {/* the edge of what's known */}
              {nowIn ? <div className="absolute inset-y-0 w-px bg-[var(--tb-past-edge)]" style={{ left: `${pct(0)}%` }} /> : null}
            </>
          ) : null}
          {/* the forecast: as tall and as strong as the models are sure */}
          {to > 0 ? <ForecastFill from={Math.max(0, from)} to={to} left={pct(Math.max(0, from))} actDays={fc.actDays} strength={theme === "dark" ? 62 : 46} /> : null}
          {/* weekends */}
          {days.map(({ k, a, b, date }) => (date.getDay() === 0 || date.getDay() === 6 ? <div key={`w${k}`} className="absolute inset-y-0 bg-ink/[0.025]" style={{ left: `${pct(Math.max(a, from))}%`, width: `${((Math.min(b, to) - Math.max(a, from)) / span) * 100}%` }} /> : null))}
          {/* nights */}
          <div className="absolute inset-0" style={nightBg} />
          {/* midnights */}
          {pxPerDay >= 8 ? days.map(({ k, a }) => (a > from ? <div key={`m${k}`} className="absolute inset-y-0 w-px bg-line" style={{ left: `${pct(a)}%` }} /> : null)) : null}
          {/* the stretch between now and the moment on view */}
          {mode === "history" ? (
            <div
              className="absolute inset-y-0 transition-[background-color] duration-200"
              style={{
                left: `${pct(Math.max(from, Math.min(0, viewDays)))}%`,
                right: `${100 - pct(Math.min(to, Math.max(0, viewDays)))}%`,
                background: `color-mix(in srgb, ${headColor} ${mode === "history" ? 18 : 12}%, transparent)`,
              }}
            />
          ) : null}
          {/* what's planned for the focus: thin capsules along the floor of the forecast */}
          {plans.map((p) => (
            <div
              key={p.id}
              className="absolute bottom-[2px] h-[3px] rounded-full bg-select transition-opacity duration-300"
              style={{ left: `${pct(Math.max(p.d, from))}%`, width: `max(3px, ${((Math.min(p.end, to) - Math.max(p.d, from)) / span) * 100}%)`, opacity: 0.25 + 0.6 * conf((p.d + p.end) / 2) }}
            />
          ))}
          {/* how long each event lasted */}
          {visible.map((e) =>
            e.end > e.d ? (
              <div
                key={`span${e.id}`}
                className="absolute top-1/2 h-[4px] -translate-y-1/2 rounded-full transition-opacity duration-300"
                style={{ opacity: related(e) ? 1 : 0.3, left: `${pct(e.d)}%`, width: `max(4px, ${((e.end - e.d) / span) * 100}%)`, background: `color-mix(in srgb, ${e.severity === "CRITICAL" ? "var(--color-crit)" : "var(--color-warn)"} 38%, transparent)` }}
              />
            ) : null,
          )}
        </div>

        {/* batch milestones: small ticks under the lane */}
        {milestones.map((m) => (
          <div key={m.label} title={`${batch?.id} · ${m.label}${m.status === "PLANNED" ? " (planned)" : ""}`} className="absolute top-[50px] -translate-x-1/2" style={{ left: `${pct(m.d)}%` }}>
            <div className={cn("mx-auto h-[5px] w-px", m.status === "PLANNED" ? "bg-select/60" : "bg-ink/35")} />
            <div className={cn("size-[5px] rounded-full", m.status === "PLANNED" ? "bg-select/70" : "bg-ink/40")} />
          </div>
        ))}

        {/* event markers */}
        {visible.map((e) => (
          <button
            key={e.id}
            type="button"
            aria-label={`${e.title}. Jump to it.`}
            onPointerDown={(ev) => ev.stopPropagation()}
            onPointerEnter={() => setHoverEv(e)}
            onPointerLeave={() => setHoverEv(null)}
            onClick={() => goTo(e)}
            className="absolute top-[39px] z-[2] flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-[transform,opacity] duration-300 hover:scale-[1.25] hover:opacity-100 focus-visible:outline-2 focus-visible:outline-select"
            style={{ left: `${pct(Math.max(from, Math.min(to, e.d)))}%`, opacity: related(e) ? 1 : 0.35 }}
          >
            <span
              className={cn(
                "flex size-[15px] items-center justify-center rounded-full bg-panel",
                // Beyond the horizon: a dashed ring, an outlook rather than a call to act.
                e.kind === "forecast" && e.d > fc.actDays ? "outline-1 outline-offset-0 outline-dashed outline-select/70" : "shadow-[0_0_0_1px_var(--color-line-2),0_1px_3px_rgb(0_0_0/0.12)]",
              )}
            >
              <StatusMark mark={markOf(e)} size={8} title={e.title} />
            </span>
          </button>
        ))}

        {/* the act-on horizon: up to here the forecast is sure enough to act on */}
        {fc.actDays > from && fc.actDays < to ? (
          <div className="absolute top-[24px] bottom-0 z-[2] w-0 transition-[left] duration-500 ease-out" style={{ left: `${pct(fc.actDays)}%` }}>
            <div className="pointer-events-none absolute top-[2px] h-[26px] w-[2px] -translate-x-1/2 rounded-full bg-select" />
            <div className="pointer-events-none absolute top-0 size-[6px] -translate-x-1/2 rotate-45 rounded-[1px] bg-select" />
            <button
              type="button"
              onPointerDown={(ev) => ev.stopPropagation()}
              onPointerEnter={() => setHoverHz(true)}
              onPointerLeave={() => setHoverHz(false)}
              onFocus={() => setHoverHz(true)}
              onBlur={() => setHoverHz(false)}
              onClick={() => (setPlaying(false), setViewDays(fc.actDays))}
              aria-label={`Confident to act until ${fmtShort(now + fc.actDays * DAY)}. ${fc.driver}.`}
              className={cn(
                "absolute bottom-0 flex h-[14px] items-center gap-1 text-[9px] font-medium tracking-[0.06em] whitespace-nowrap text-select-ink uppercase",
                // Keep the label inside the track near the right end.
                pct(fc.actDays) > 80 ? "right-[5px]" : "left-[5px]",
              )}
            >
              Act-ready to {fmtShort(now + fc.actDays * DAY)}
            </button>
          </div>
        ) : null}

        {/* now */}
        {nowIn ? (
          <div className="pointer-events-none absolute top-[28px] h-[22px] w-0 -translate-x-1/2" style={{ left: `${pct(0)}%` }}>
            {live ? null : (
              <>
                <div className="absolute inset-y-0 -left-px w-[2px] bg-ink/60" />
                <span title="Now" className="absolute -top-[5px] -left-[4px] size-0 border-x-[4px] border-t-[5px] border-x-transparent border-t-ink/70" />
              </>
            )}
          </div>
        ) : null}

        {/* hover ghost */}
        {hover !== null && !dragging && !hoverEv && Math.abs(hover - viewDays) * pxPerDay > 6 ? (
          <div className="pointer-events-none absolute top-[28px] h-[22px] w-px -translate-x-1/2 bg-ink/40" style={{ left: `${pct(hover)}%` }}>
            <Bubble lift={36}>
              {fmtDay(hoverAt!)} · {fmtTime(hoverAt!)}
              {hover > 0 ? <span className="text-select-ink"> · {pctSure(conf(hover))}</span> : null}
              {planAt(hover) ? <span className="mt-0.5 block text-muted">{planAt(hover)!.title}</span> : null}
            </Bubble>
          </div>
        ) : null}

        {/* playhead */}
        <div className={cn("pointer-events-none absolute top-[22.5px] z-[3] -translate-x-1/2", !dragging && !playing && "transition-[left] duration-150 ease-out")} style={{ left: `${pct(viewDays)}%` }}>
          <div className="mx-auto size-[11px] rounded-full border-2 border-panel shadow-[0_1px_4px_rgb(0_0_0/0.25)]" style={{ background: headColor }} />
          <div className="mx-auto -mt-px h-[16px] w-[2px] rounded-b-full" style={{ background: headColor }} />
          {dragging ? (
            <Bubble strong lift={30}>
              {fmtDay(at)} · {fmtTime(at)}
              {viewDays > 0.02 ? ` · ${pctSure(conf(viewDays))}` : ""}
            </Bubble>
          ) : null}
        </div>

        {/* event card */}
        <AnimatePresence>
          {hoverEv ? (
            <motion.div
              key={hoverEv.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.12 }}
              className="pointer-events-none absolute bottom-[calc(100%+14px)] z-10 w-[300px] rounded-[9px] border border-line bg-panel p-3 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)]"
              style={{ left: `clamp(0px, calc(${pct(hoverEv.d)}% - 150px), calc(100% - 300px))` }}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-[0.06em] uppercase">
                <StatusMark mark={markOf(hoverEv)} size={8} />
                <span className={hoverEv.kind === "history" ? "text-hist-ink" : "text-select-ink"}>{hoverEv.kind === "history" ? "Recorded" : hoverEv.kind === "planned" ? "Planned" : hoverEv.d > fc.actDays ? `Outlook · ${pctSure(conf(hoverEv.d))}` : `Projected · ${pctSure(conf(hoverEv.d))}`}</span>
                <span className="text-faint">·</span>
                <span className="truncate whitespace-nowrap text-muted normal-case tracking-normal tabular">
{fmtWhen(now + hoverEv.d * DAY, hoverEv.end > hoverEv.d ? now + hoverEv.end * DAY : undefined)}
                </span>
              </div>
              <div className="mt-1.5 text-[12.5px] leading-snug text-ink">{hoverEv.title}</div>
              {hoverEv.note ? <div className="mt-1 text-[11.5px] leading-snug text-muted">{hoverEv.note}</div> : null}
              <div className="mt-2 text-[10.5px] text-faint">
                {hoverEv.kind === "forecast" && hoverEv.d > fc.actDays ? "Past the act-ready line: worth watching, not acting on yet. " : ""}
                Click to jump there
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* what the horizon means, for this focus */}
        <AnimatePresence>
          {hoverHz && !hoverEv ? (
            <motion.div
              key="hz"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.12 }}
              className="pointer-events-none absolute bottom-[calc(100%+14px)] z-10 w-[300px] rounded-[9px] border border-line bg-panel p-3 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)]"
              style={{ left: `clamp(0px, calc(${pct(fc.actDays)}% - 150px), calc(100% - 300px))` }}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-[0.06em] text-select-ink uppercase">
                <span className="size-[6px] rotate-45 rounded-[1px] bg-select" /> Act-ready horizon · {fc.label}
              </div>
              <div className="mt-1.5 text-[12.5px] leading-snug text-ink">
                Sure enough to act on until {fmtDay(now + fc.actDays * DAY)}, {fmtShort(now + fc.actDays * DAY).split(" ").slice(1).join(" ")}
              </div>
              <div className="mt-1 text-[11.5px] leading-snug text-muted">
                At least {Math.round(ACT_AT * 100)} % confident up to here. Beyond it the forecast is an outlook: the bar thins as confidence falls.
              </div>
              <div className="mt-2 text-[10.5px] text-faint">Based on: {fc.driver}</div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* the two halves, named at the ends */}
        {from < 0 ? <span className="pointer-events-none absolute bottom-0 left-0 text-[9px] font-medium tracking-[0.08em] text-hist-ink uppercase">‹ History</span> : null}
        {to > 0 && !endLabelHidden ? (
          <span key={fc.key} className="pointer-events-none absolute right-0 bottom-0 max-w-[45%] animate-rise truncate text-[9px] font-medium tracking-[0.08em] text-select-ink uppercase" title={fc.noForecast}>
            {endLabel} ›
          </span>
        ) : null}
      </div>

      {/* the moment on view */}
      <div className="flex shrink-0 items-center gap-1">
        <StepButton label={prevEvent ? `Previous event: ${prevEvent.title}` : "No earlier event"} disabled={!prevEvent} onClick={() => goTo(prevEvent)}>
          <ChevronLeft className="size-4" />
        </StepButton>
        <div
          className={cn(
            "flex h-11 w-[184px] items-center gap-2.5 rounded-[9px] px-3 ring-1 transition-colors pointer-coarse:w-[176px]",
            mode === "forecast" ? "bg-select-soft ring-select-line" : mode === "history" ? "bg-hist-soft ring-hist-line" : "bg-panel-3 ring-line",
          )}
        >
          <span
            className={cn(
              "flex items-center gap-1 rounded-full px-1.5 py-[2px] text-[9px] font-semibold tracking-[0.08em] text-white uppercase",
              mode === "forecast" ? "bg-select" : mode === "history" ? "bg-hist" : "bg-ok",
            )}
          >
            {live ? <span className="size-[5px] animate-pulse-soft rounded-full bg-white" /> : null}
            {mode === "forecast" ? "Forecast" : mode === "history" ? "History" : "Live"}
          </span>
          <div className="flex min-w-0 flex-col leading-none">
            <span className="text-[12.5px] whitespace-nowrap text-ink">{fmtDay(at)}</span>
            <span className="mt-[3px] text-[10.5px] whitespace-nowrap text-muted tabular">
              {fmtTime(at)}
              {live ? "" : ` · ${relative(viewDays)}`}
            </span>
          </div>
        </div>
        <StepButton label={nextEvent ? `Next event: ${nextEvent.title}` : "No later event"} disabled={!nextEvent} onClick={() => goTo(nextEvent)}>
          <ChevronRight className="size-4" />
        </StepButton>
      </div>

      <AnimatePresence initial={false}>
        {!live ? (
          <motion.button
            key="live"
            type="button"
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: "auto" }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => (setPlaying(false), setViewDays(0))}
            title="Back to live (Home)"
            className="flex h-10 shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-[8px] bg-solid px-3 text-[12px] font-medium whitespace-nowrap text-on-solid hover:bg-solid-hover pointer-coarse:h-11"
          >
            <RotateCcw className="size-3.5 shrink-0" /> Live
          </motion.button>
        ) : null}
      </AnimatePresence>

      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setCalOpen((v) => !v)}
          aria-label="Date range"
          title="Date range"
          className={cn("control flex size-10 items-center justify-center text-ink transition hover:bg-panel pointer-coarse:size-11", calOpen && "ring-2 ring-select-line")}
        >
          <CalendarDays className="size-4" />
        </button>
        <AnimatePresence>{calOpen ? <RangePicker onClose={() => setCalOpen(false)} /> : null}</AnimatePresence>
      </div>
    </div>
  );
}

/** The forecast fill: a confidence curve (tall where sure, thin where not), strong up to the act-ready line and dotted beyond it. */
function ForecastFill({ from, to, left, actDays, strength }: { from: number; to: number; left: number; actDays: number; strength: number }) {
  const w = to - from || 1;
  const xs = Array.from({ length: CURVE_N + 1 }, (_, i) => from + (w * i) / CURVE_N);
  // Height never drops below a sliver, so the far future still reads as part of the bar.
  const ys = xs.map((d) => 100 - Math.max(0.14, confidence(d, actDays)) * 100);
  const clip = `polygon(0% 100%, ${xs.map((d, i) => `${(((d - from) / w) * 100).toFixed(2)}% ${ys[i].toFixed(1)}%`).join(", ")}, 100% 100%)`;
  const hz = Math.max(0, Math.min(100, ((actDays - from) / w) * 100));
  // Strength follows confidence: a stop every few samples.
  const stops = xs
    .filter((_, i) => i % 4 === 0)
    .map((d) => {
      const c = confidence(d, actDays);
      const k = d <= actDays ? c : c * 0.55;
      return `color-mix(in srgb, var(--color-select) ${(strength * k).toFixed(1)}%, transparent) ${(((d - from) / w) * 100).toFixed(1)}%`;
    });
  return (
    <div className="absolute inset-y-0 right-0 transition-[clip-path] duration-500 ease-out" style={{ left: `${left}%`, clipPath: clip }}>
      <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${stops.join(", ")})` }} />
      {/* beyond the horizon: dotted, an outlook */}
      {hz < 100 ? (
        <div
          className="absolute inset-y-0 right-0"
          style={{
            left: `${hz}%`,
            backgroundImage: "radial-gradient(circle, color-mix(in srgb, var(--color-select) 55%, transparent) 0.8px, transparent 1.2px)",
            backgroundSize: "4px 4px",
            maskImage: "linear-gradient(90deg, black, transparent)",
            WebkitMaskImage: "linear-gradient(90deg, black, transparent)",
          }}
        />
      ) : null}
      {/* a soft light sweeping outward: the model is running */}
      <div className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${Math.max(hz, 8)}%` }}>
        <div className="tb-sweep absolute inset-y-0 w-[30%]" style={{ background: "linear-gradient(90deg, transparent, var(--tb-sweep), transparent)" }} />
      </div>
    </div>
  );
}

function Bubble({ children, strong, lift }: { children: React.ReactNode; strong?: boolean; lift: number }) {
  // Floats just above the bar, clear of the date row.
  return (
    <span
      style={{ bottom: `calc(100% + ${lift}px)` }}
      className={cn(
        "absolute left-1/2 -translate-x-1/2 rounded-[6px] px-2 py-1 text-[11px] whitespace-nowrap tabular shadow-[0_4px_14px_-4px_rgb(0_0_0/0.3)]",
        strong ? "bg-solid text-on-solid" : "border border-line bg-panel text-ink",
      )}
    >
      {children}
    </span>
  );
}

function StepButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-7 shrink-0 pointer-coarse:w-9 items-center justify-center rounded-[7px] text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Width of an element, kept current through resizes. */
function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState(1000);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function RangePicker({ onClose }: { onClose: () => void }) {
  const [from, to] = useTwin((s) => s.viewRange);
  const setViewRange = useTwin((s) => s.setViewRange);
  const now = clockNow();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.parentElement!.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose]);
  const fromInput = (v: string) => Math.round((Date.parse(v) - now) / DAY);
  return (
    <motion.div ref={ref} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.14 }} className="absolute right-0 bottom-[calc(100%+22px)] w-[280px] p-3 panel">
      <div className="text-[12px] font-semibold text-ink">Date range</div>
      <div className="mt-0.5 text-[11px] text-muted">Past dates replay recorded scans; future dates show the forecast.</div>
      <div className="mt-2.5 flex flex-col gap-0.5">
        {PRESETS.map((p) => {
          const active = p.range[0] === from && p.range[1] === to;
          return (
            <button key={p.label} type="button" onClick={() => (setViewRange(p.range), onClose())} className={cn("rounded-[6px] px-2 py-1.5 text-left text-[12px] text-ink-2 hover:bg-panel-3", active && "bg-select-soft text-select-ink")}>
              {p.label}
            </button>
          );
        })}
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-line pt-2.5">
        <label className="flex flex-col gap-1 text-[10.5px] text-muted">
          From
          <input type="date" value={toInput(now + from * DAY)} max={toInput(now + to * DAY)} onChange={(e) => e.target.value && setViewRange([Math.min(fromInput(e.target.value), to - 1), to])} className="h-8 rounded-[6px] bg-panel-3 px-2 text-[12px] text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-[10.5px] text-muted">
          To
          <input type="date" value={toInput(now + to * DAY)} min={toInput(now + from * DAY)} onChange={(e) => e.target.value && setViewRange([from, Math.max(fromInput(e.target.value), from + 1)])} className="h-8 rounded-[6px] bg-panel-3 px-2 text-[12px] text-ink" />
        </label>
      </div>
    </motion.div>
  );
}
