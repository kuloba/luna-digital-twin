import { AnimatePresence, motion } from "motion/react";
import { BadgeCheck, Bot, Box, Bug, CalendarDays, ChartNoAxesGantt, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Droplets, FlaskConical, LayoutGrid, Leaf, MapPin, Pause, Play, RotateCcw, ScanLine, Scissors, Snowflake, Sprout, Sun, Thermometer, Truck, Wind, X, ZoomIn } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { twin, useTwin, viewModeOf } from "@/sim/store";
import { ACT_AT, batchLifeEvents, confidence, focusForecast, focusPhases, type Phase, type PlanItem } from "@/sim/forecast-focus";
import { timelineEvents, type TimelineEvent } from "@/sim/timetravel";
import { EV_TYPE_LABEL, evType, importance, matchesTopic, TOPIC_LABEL, topicEvents, topicOf, type EvType, type Topic } from "@/sim/timeline-topics";
import { useGraphite2, useLook } from "@/lib/look";
import { useTimelineUi } from "./timeline-ui";
import { Ring } from "@/hud/gauges";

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

const PRESETS: { label: string; title: string; range: [number, number] }[] = [
  { label: "Past 30d", title: "Last 30 days", range: [-30, 0] },
  { label: "Past 14d", title: "Last 14 days", range: [-14, 0] },
  { label: "± 2 wk", title: "Two weeks either side", range: [-14, 14] },
  { label: "Next 14d", title: "Next 14 days", range: [0, 14] },
  { label: "Next 30d", title: "Next 30 days", range: [0, 30] },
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

/** How far the bar can reach either side of now, and how far it zooms (days). */
const RANGE_LIMIT = 400;
const MIN_SPAN = 0.25;
const MAX_SPAN = 420;

type Level = { unit: "hour" | "day" | "week" | "month"; step: number };
/** The finest calendar unit whose labels still breathe at this zoom. */
function scaleFor(pxPerDay: number): Level {
  if (pxPerDay >= 240) {
    const step = [1, 2, 3, 6, 12].find((h) => (h / 24) * pxPerDay >= 58) ?? 12;
    return { unit: "hour", step };
  }
  if (pxPerDay >= 96) return { unit: "day", step: 1 };
  if (pxPerDay >= 9) return { unit: "week", step: 1 };
  return { unit: "month", step: 1 };
}

/** ISO week number: the grower's standard "Wk 49", weeks starting Monday. */
export function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - y0) / DAY + 1) / 7);
}

type Tick = { key: string; a: number; b: number; top: string; main: string; current: boolean };
/** Calendar segments covering [from, to] (days from now) at the given unit, in local time. */
function scaleTicks({ unit, step }: Level, from: number, to: number, now: number): Tick[] {
  const out: Tick[] = [];
  const off = (t: number) => (t - now) / DAY;
  const c = new Date(now + from * DAY);
  c.setMinutes(0, 0, 0);
  if (unit === "hour") c.setHours(Math.floor(c.getHours() / step) * step);
  else c.setHours(0);
  if (unit === "week") c.setDate(c.getDate() - ((c.getDay() + 6) % 7));
  if (unit === "month") c.setDate(1);
  const end = now + to * DAY;
  const short = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-US", o);
  for (let i = 0; i < 400 && c.getTime() < end; i++) {
    const s = new Date(c);
    if (unit === "hour") c.setHours(c.getHours() + step);
    else if (unit === "day") c.setDate(c.getDate() + 1);
    else if (unit === "week") c.setDate(c.getDate() + 7);
    else c.setMonth(c.getMonth() + 1);
    const a = off(s.getTime());
    const b = off(c.getTime());
    const current = a <= 0 && b > 0;
    const h = s.getHours();
    let top = "";
    let main = "";
    if (unit === "hour") {
      top = h < step || i === 0 ? (new Date(now).toDateString() === s.toDateString() ? "Today" : `${short(s, { weekday: "short" })} ${s.getDate()}`) : "";
      main = `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
    } else if (unit === "day") {
      top = current ? "Today" : s.getDate() === 1 ? short(s, { month: "short" }) : short(s, { weekday: "short" });
      main = String(s.getDate());
    } else if (unit === "week") {
      top = current ? "This week" : short(s, { month: "short", day: "numeric" });
      main = `Wk ${isoWeek(s)}`;
    } else {
      top = s.getMonth() === 0 || i === 0 ? String(s.getFullYear()) : "";
      main = short(s, { month: "short" });
    }
    out.push({ key: `${unit}${step}:${s.getTime()}`, a, b, top, main, current });
  }
  return out;
}


/** An icon for what happened: a pest, a growth step, a temperature swing, a task... Colour carries the severity. */
const EV_ICON: Record<EvType, typeof Bug> = {
  sow: Sprout,
  growth: Leaf,
  pest: Bug,
  temp: Thermometer,
  humidity: Droplets,
  light: Sun,
  co2: Wind,
  water: FlaskConical,
  task: ClipboardList,
  harvest: Scissors,
  quality: BadgeCheck,
  cold: Snowflake,
  ship: Truck,
  robot: Bot,
  scan: ScanLine,
};
/** Graphite and Atlas: the time bar speaks the batch ledger's language. Two colours (user, 2026-12-10): everything up to now
 *  green, everything after now the planned dark grey. State marks instead of phase icons; icons on the track only for
 *  alerts and tasks. */
const LEDGER_DONE = "var(--color-ok)";
const LEDGER_PLANNED = "var(--color-ink)";
const ledgerColor = (status: string) => (status === "DONE" ? LEDGER_DONE : LEDGER_PLANNED);
/** Alerts (anything above routine) and tasks keep their type icon; routine milestones are a plain dot. */
const iconWorthy = (e: TimelineEvent) => e.severity !== "INFO" || e.kind === "planned" || evType(e) === "task" || evType(e) === "robot";
const sevColor = (e: TimelineEvent) => (e.severity === "CRITICAL" ? "var(--color-crit)" : e.severity === "WARNING" ? "var(--color-warn)" : "var(--color-ink-2)");
/** The event types that belong to a dock topic. */
const TOPIC_TYPES: Partial<Record<Topic, EvType[]>> = {
  pests: ["pest"], rh: ["humidity"], temp: ["temp"], vpd: ["humidity", "temp"], co2: ["co2"], ppfd: ["light"], growth: ["growth", "scan"],
  ripeness: ["harvest"], yield: ["harvest"], robots: ["robot"], quality: ["quality"], dispatch: ["ship", "cold"], tanks: ["water"],
};

/** Each growth stage keeps one colour wherever it appears. */
const STAGES_LONG: Record<string, string> = { SEEDING: "Seeding & propagation", CULTIVATION: "Cultivation", HARVEST: "Harvest", QUALITY: "Quality & food safety", COLD_CHAIN: "Packing & cold chain" };
const STAGE_ICON: Record<string, typeof Bug> = { SEEDING: Sprout, CULTIVATION: Leaf, HARVEST: Scissors, QUALITY: BadgeCheck, COLD_CHAIN: Snowflake };
const STAGE_COLOR: Record<string, string> = {
  SEEDING: "#a8b98c",
  CULTIVATION: "#3fa37c",
  HARVEST: "#f0b43c",
  QUALITY: "#f0694c",
  COLD_CHAIN: "#4aa6c9",
};

export function TimeScrubber() {
  const viewDays = useTwin((s) => s.viewDays);
  const [from, to] = useTwin((s) => s.viewRange);
  const batchId = useTwin((s) => s.batchId);
  const setViewDays = useTwin((s) => s.setViewDays);
  const select = useTwin((s) => s.select);
  const selectedId = useTwin((s) => s.selectedId);
  const zone = useTwin((s) => s.focus);
  const exec = useTwin((s) => s.exec);
  const theme = useTwin((s) => s.theme);
  const look = useLook();
  const dockLook = look === "ember" || look === "halo" || look === "pulse";
  // Atlas wears Graphite's timeline: the dock looks' bar, in the batch ledger's language.
  const atlas = useTwin((s) => s.skin === "atlas");
  const dock = dockLook || atlas;
  const graphite = useTwin((s) => s.skin === "graphite");
  const ledger = (graphite && dockLook) || atlas;
  // Dock looks (but Granite, whose bar is bare) read the moment from the top bar, where the timeline also folds away.
  const g2 = useGraphite2();
  const tlOpen = useTimelineUi((s) => s.open);
  // Atlas reads the moment from its top bar too, and its timeline sits under the bar, between the side panels.
  const momentUp = dock && !g2;
  const folded = momentUp && !tlOpen;
  const okHex = theme === "light" ? "#2f9e5b" : "#3fb871"; // --color-ok, as a literal for the SVG stroke
  const dockTool = useTwin((s) => s.dockTool);
  const toolSettings = useTwin((s) => s.toolSettings);
  // What the event list depends on: Stock B's level (to a tenth) and whether it was ordered.
  const stockKey = useTwin((s) => `${s.live.assets["TANK-B"]?.metrics.level?.value.toFixed(1)}|${s.live.actions?.["reorder-stock-b"] ?? ""}`);
  // Open alerts go on the track too, where they were raised.
  const alertKey = useTwin((s) => s.live.alerts.filter((a) => a.status !== "RESOLVED").map((a) => a.id).join("|"));
  // Stage changes move the phase bands.
  const stageKey = useTwin((s) => Object.values(s.live.batches).map((b) => b.stage).join("|"));
  const playing = useTimelineUi((s) => s.playing);
  const setPlaying = useTimelineUi((s) => s.setPlaying);
  const [calOpen, setCalOpen] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverEv, setHoverEv] = useState<TimelineEvent | null>(null);
  const [hoverHz, setHoverHz] = useState(false);
  const [openStage, setOpenStage] = useState<string | null>(null);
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
  // Folded: the root carries it so the layout under the timeline can close the gap; nothing plays out of sight.
  useEffect(() => {
    const root = document.documentElement;
    if (folded) {
      root.dataset.tl = "closed";
      setPlaying(false);
    } else delete root.dataset.tl;
    return () => void delete root.dataset.tl;
  }, [folded, setPlaying]);
  useEffect(() => () => setPlaying(false), [setPlaying]);

  const events = useMemo(() => {
    const t = clockNow();
    const live = twin().live;
    const out = timelineEvents(live, t);
    for (const a of live.alerts) {
      if (a.status === "RESOLVED") continue;
      const d = Math.min(0, (a.createdAt - t) / DAY);
      out.push({ id: `al-${a.id}`, d, end: d, peak: d, severity: a.severity, kind: "history", title: a.title, note: a.recommendation?.title ?? a.detail, assetId: a.assetId });
    }
    return out.sort((x, y) => x.d - y.d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockKey, alertKey]);

  // The forecast follows what you're looking at: the selected object, else the place in focus, else the campus.
  const fc = useMemo(
    () => focusForecast(twin().live, clockNow(), selectedId, exec ? "SITE" : zone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedId, zone, exec, stockKey],
  );
  // The crop growing in what you're looking at: its route becomes phase bands on the lane.
  const ph = useMemo(
    () => focusPhases(twin().live, clockNow(), selectedId, exec ? "SITE" : zone, batchId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedId, zone, exec, batchId, stageKey],
  );
  // Pick a crop, row, plant or batch and the bar tells its whole life: sowing to dispatch, with the steps and issues between.
  const lifeKey = selectedId && ph ? ph.batchId : null;
  const life = useMemo(
    () => (lifeKey && twin().live.batches[lifeKey] ? batchLifeEvents(twin().live.batches[lifeKey], clockNow()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lifeKey, stageKey],
  );
  useEffect(() => setOpenStage(null), [lifeKey]);
  const ownFc = fc.scope !== "site" && !fc.noForecast;
  const focused = ownFc || !!ph;
  const related = (e: TimelineEvent) => !focused || e.id.startsWith("bm-") || (ownFc && fc.covers(e.assetId)) || !!ph?.assetIds.has(e.assetId);
  // What goes on the track. A batch picked: its life, plus what touched it. Otherwise the dock's tool sets the topic
  // (pests, humidity, tanks...), and with no particular topic only what matters: warnings and criticals.
  const topic: Topic = dockLook ? topicOf(dockTool, toolSettings) : "impact";
  const topicEvs = useMemo(() => (topic === "impact" ? [] : topicEvents(topic, clockNow())), [topic]);
  const inTopic = (e: TimelineEvent) => topic === "impact" || matchesTopic(e, topic) || !!TOPIC_TYPES[topic]?.includes(evType(e));
  // The focus's own planned work (picks, scans, loads) as tasks: small, so they only show when there's room.
  const planEvs: TimelineEvent[] = dock && ownFc ? fc.items.map((p) => ({ id: `pl-${p.id}`, d: p.d, end: p.end, peak: p.d, severity: "INFO", kind: "planned", title: p.title, note: "Planned", assetId: selectedId ?? "" })) : [];
  const pool = lifeKey
    ? [...events.filter((e) => (related(e) || e.severity === "CRITICAL") && inTopic(e)), ...life.filter((e) => inTopic(e) || importance(e) >= 2.5), ...topicEvs, ...planEvs.filter(inTopic)]
    : !dock
      ? events
      : topic === "impact"
        ? [...events.filter((e) => e.severity !== "INFO"), ...planEvs]
        : [...events.filter(inTopic), ...topicEvs, ...planEvs.filter(inTopic)];
  const visible = pool.filter((e) => e.end >= from && e.d <= to).sort((x, y) => x.d - y.d);
  const phases = (ph?.phases ?? []).filter((p) => p.end > from && p.d < to);
  const selAsset = selectedId ? twin().live.assets[selectedId] : undefined;
  const phBatch = ph ? twin().live.batches[ph.batchId] : undefined;
  // Atlas's top bar already says which place you're in, so its timeline names only what is picked (a row with its
  // compartment, as the list and Luna do), or the batch whose stages are on the track. Otherwise it is all track.
  const namesFocus = dock && (!atlas || !!selAsset || !!phBatch);
  const focusName = selAsset ? (atlas && selAsset.kind === "ROW" ? selAsset.name : selAsset.name.split(" · ")[0]) : atlas && phBatch ? phBatch.code : fc.scope === "place" ? fc.label : "Campus";
  const openAlerts = focused ? events.filter((e) => e.id.startsWith("al-") && related(e)).length : 0;
  const focusSub = atlas && phBatch && !selAsset
    ? `${phBatch.cropName} · day ${Math.round(phBatch.cycleDay)}`
    : phBatch && (selAsset || topic === "impact")
    ? `${phBatch.code} · day ${Math.round(phBatch.cycleDay)}`
    : dock && !selAsset
      ? `${atlas ? "" : `${TOPIC_LABEL[topic]} · `}${visible.length} event${visible.length === 1 ? "" : "s"}`
      : fc.scope === "site" && !selAsset
        ? "All places"
        : [openAlerts ? `${openAlerts} alert${openAlerts > 1 ? "s" : ""}` : "", !fc.noForecast && fc.items.some((p) => p.d < 7) ? `${fc.items.filter((p) => p.d < 7).length} planned this week` : ""].filter(Boolean).join(" · ") || (selAsset ? selAsset.id : "Nothing planned");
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
  // Two fingers on the bar pinch the range instead of scrubbing.
  const touches = useRef(new Map<number, number>());
  const pinch = useRef<{ d: number; view: number } | null>(null);
  const touchGap = () => {
    const xs = [...touches.current.values()];
    return { d: Math.abs(xs[0] - xs[1]), mid: (xs[0] + xs[1]) / 2 };
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, e.clientX);
      if (touches.current.size === 2) {
        // The first finger scrubbed: put the moment back where it was.
        const view = pinch.current?.view ?? viewDays;
        pinch.current = { d: Math.max(1, touchGap().d), view };
        setDragging(false);
        setViewDays(view);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        return;
      }
      pinch.current = { d: 0, view: viewDays };
    }
    setPlaying(false);
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setViewDays(dayAt(e.clientX));
  };
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType === "touch" && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, e.clientX);
      if (touches.current.size >= 2 && pinch.current) {
        const { d, mid } = touchGap();
        if (d > 0 && pinch.current.d > 0) zoomAbout(pinch.current.d / Math.max(1, d), mid);
        pinch.current.d = Math.max(1, d);
        return;
      }
    }
    const d = dayAt(e.clientX);
    if (e.buttons & 1 && !(pinch.current && pinch.current.d > 0)) setViewDays(d);
    else if (e.pointerType === "mouse") setHover(d);
  };
  const onUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (!touches.current.size) pinch.current = null;
    setDragging(false);
  };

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
    if (twin().live.assets[e.assetId]) select(e.assetId);
  };

  // The scale adapts to the zoom: hours, days, grower weeks (ISO numbering) or months.
  const level = scaleFor(pxPerDay);
  const ticks = useMemo(
    () => scaleTicks(level, from, to, now),
    // Recompute when the range or the date changes, not every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [level.unit, level.step, from, to, Math.floor(now / 600_000)],
  );

  // Pinch (trackpad, Safari gesture, two fingers) zooms the range about the pointer; a sideways
  // swipe pans it. Both ease toward a target, like the map. The moment on view always stays in view.
  const zoomTarget = useRef<[number, number] | null>(null);
  const zoomRaf = useRef(0);
  const ease = () => {
    if (zoomRaf.current) return;
    let last = performance.now();
    const stepFn = (t: number) => {
      const goal = zoomTarget.current;
      if (!goal) return void (zoomRaf.current = 0);
      // rAF stamps the frame start, which can be earlier than "last": never step backwards.
      const k = 1 - Math.exp(-Math.max(0, t - last) / 70);
      last = t;
      const [a, b] = twin().viewRange;
      const na = a + (goal[0] - a) * k;
      const nb = b + (goal[1] - b) * k;
      const done = Math.abs(goal[0] - na) + Math.abs(goal[1] - nb) < (goal[1] - goal[0]) * 0.0005;
      twin().setViewRange(done ? goal : [na, nb]);
      if (done) {
        zoomTarget.current = null;
        zoomRaf.current = 0;
      } else zoomRaf.current = requestAnimationFrame(stepFn);
    };
    zoomRaf.current = requestAnimationFrame(stepFn);
  };
  useEffect(() => () => cancelAnimationFrame(zoomRaf.current), []);
  const fit = (a: number, s: number): [number, number] => {
    const v = twin().viewDays;
    let na = a;
    if (v < na) na = v;
    if (v > na + s) na = v - s;
    na = Math.max(-RANGE_LIMIT, Math.min(RANGE_LIMIT - s, na));
    return [na, na + s];
  };
  const zoomAbout = (factor: number, clientX: number) => {
    const [a, b] = zoomTarget.current ?? twin().viewRange;
    const r = track.current!.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    const anchor = a + f * (b - a);
    const s = Math.max(MIN_SPAN, Math.min(MAX_SPAN, (b - a) * factor));
    zoomTarget.current = fit(anchor - f * s, s);
    ease();
  };
  const panBy = (px: number) => {
    const [a, b] = zoomTarget.current ?? twin().viewRange;
    const r = track.current!.getBoundingClientRect();
    zoomTarget.current = fit(a + (px / r.width) * (b - a), b - a);
    ease();
  };
  const zoomRef = useRef({ zoomAbout, panBy });
  zoomRef.current = { zoomAbout, panBy };
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const line = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      // Trackpad pinch arrives as ctrl+wheel (Chrome, Firefox); a mouse wheel zooms too.
      if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) zoomRef.current.zoomAbout(Math.exp(e.deltaY * line * (e.ctrlKey ? 0.012 : 0.0025)), e.clientX);
      else zoomRef.current.panBy(e.deltaX * line);
    };
    // Safari pinches arrive as gesture events.
    let g0 = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      g0 = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const g = e as Event & { scale: number; clientX: number };
      zoomRef.current.zoomAbout(g0 / g.scale, g.clientX);
      g0 = g.scale;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    el.addEventListener("gestureend", onGestureStart);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureStart);
    };
  }, []);

  // How wide a stage must be to carry its name (Atlas's typeface runs wider).
  const labelW = (p: Phase) => (dock ? p.label.length * 6.6 + (atlas ? 50 : 40) : p.label.length * 6.2 + (p.status === "ACTIVE" ? 20 : 10));
  // Between Atlas's side panels the track can be too short to name all five: then only the current stage keeps
  // its name for sure, and the others may shrink to their mark (tick or step number).
  const tight = atlas && (ph?.phases ?? []).reduce((n, p) => n + labelW(p) + 3, 0) > width * 0.92;
  const minW = (p: Phase) => (tight && p.status !== "ACTIVE" ? 36 : labelW(p));

  // Picking something with a crop fits the range to that batch's whole life; letting go puts the range back.
  const savedRange = useRef<[number, number] | null>(null);
  const fittedTo = useRef<string | null>(null);
  useEffect(() => {
    if (lifeKey === fittedTo.current) return;
    fittedTo.current = lifeKey;
    if (lifeKey && ph) {
      if (!savedRange.current) savedRange.current = twin().viewRange;
      const s0 = ph.phases[0].d;
      const e0 = ph.phases[ph.phases.length - 1].end;
      const L = Math.max(1, e0 - s0);
      // Room at the end for the short stages to carry their names.
      const tail = ph.phases.filter((p) => p.end - p.d < L * 0.05).reduce((n, p) => n + minW(p) + 3, 0);
      const f = Math.min(0.45, tail / Math.max(200, width));
      const a = s0 - L * 0.03;
      const b = e0 + (L * f) / (1 - f) + L * 0.03;
      zoomTarget.current = fit(a, Math.min(MAX_SPAN, Math.max(MIN_SPAN, b - a)));
      ease();
    } else if (savedRange.current) {
      zoomTarget.current = fit(savedRange.current[0], savedRange.current[1] - savedRange.current[0]);
      savedRange.current = null;
      ease();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifeKey]);

  // Each stage is a span on the track, true to the calendar. Stages too short to see at this zoom
  // (harvest, QA and cold chain run hours, not weeks) get room for their name, nudged along after the one before.
  const stageBoxes: { p: Phase; x: number; w: number; x0: number; w0: number }[] = [];
  {
    let prev = -Infinity;
    for (const p of phases) {
      const x0 = Math.max(0, ((Math.max(p.d, from) - from) / span) * width);
      const x1 = Math.min(width, ((Math.min(p.end, to) - from) / span) * width);
      const x = Math.max(x0, prev + 3);
      const w = Math.max(x1 - x, minW(p));
      stageBoxes.push({ p, x, w, x0, w0: Math.max(0.001, x1 - x0) });
      prev = x + w;
    }
    // Never past the track's end: pull the tail back, each stage keeping clear of the next.
    let limit = width;
    for (let i = stageBoxes.length - 1; i >= 0; i--) {
      const b = stageBoxes[i];
      if (b.x + b.w > limit) {
        // A long stage gives up its own tail; a short one slides back whole.
        if (limit - b.x >= minW(b.p)) b.w = limit - b.x;
        else b.x = Math.max(0, limit - b.w);
      }
      limit = b.x - 3;
    }
  }
  /** The current stage's % follows its name when there's room; in Atlas's shorter track, only where "Now" can't cover it. */
  const showsPct = ({ p, x, w }: { p: Phase; x: number; w: number }) => p.status === "ACTIVE" && w >= labelW(p) + 40 && (!atlas || ((0 - from) / span) * width - x >= labelW(p) + 30);
  /** Where a moment of the batch's life sits on the stage spans (px). */
  const lifeX = (d: number) => {
    const b = stageBoxes.find((s) => d >= s.p.d && d <= s.p.end);
    if (!b) return ((d - from) / span) * width;
    return b.x + Math.max(0, Math.min(1, (((d - from) / span) * width - b.x0) / b.w0)) * b.w;
  };
  const evX = (e: TimelineEvent) => (e.id.startsWith("bm-") ? lifeX(e.d) : ((Math.max(from, Math.min(to, e.d)) - from) / span) * width);
  const evLeft = (e: TimelineEvent) => `${(evX(e) / width) * 100}%`;
  // Room decides detail: the most important events claim their spot first; the rest wait for a closer zoom
  // and show as a faint tick. Zoomed in, the same width holds fewer hours, so routine detail gets its turn.
  // A few at a time, never a crowd: at most MAX_EVENTS, the most important first, never on top of a stage's name.
  const gap = dock ? 40 : 28;
  const MAX_EVENTS = dock ? 5 : 7;
  const shown: TimelineEvent[] = [];
  const ticks2: TimelineEvent[] = [];
  {
    const taken: number[] = [];
    // A marker is 24px wide, centred on its moment: it keeps EV_CLEAR px from each stage chip as drawn (icon, name and %),
    // and in Atlas from each week or month figure under the lane. A marker that would sit on one of them waits as a tick.
    const EV_CLEAR = 18;
    const chipRanges: [number, number][] = dock
      ? stageBoxes.map((b) => {
          const named = b.w >= labelW(b.p);
          const chip = (named ? labelW(b.p) : 30) + (showsPct(b) ? 40 : 0);
          return [b.x - EV_CLEAR, b.x + chip + EV_CLEAR];
        })
      : [];
    const figureRanges: [number, number][] = [];
    if (atlas) {
      for (const t of ticks) {
        const point = level.unit === "hour";
        const a = Math.max(t.a, from);
        const b = Math.min(t.b, to);
        if (point ? t.a < from || t.a > to : (b - a) * pxPerDay < Math.min(34, (t.b - t.a) * pxPerDay * 0.6)) continue;
        const at0 = point ? t.a : (a + b) / 2;
        const cx = ((at0 - from) / span) * width;
        const fw = t.main.length * 6.8 + 8;
        figureRanges.push(point ? [cx - 4 - EV_CLEAR, cx + fw + EV_CLEAR] : [cx - fw / 2 - EV_CLEAR, cx + fw / 2 + EV_CLEAR]);
      }
    }
    const ranked = [...visible].sort((a, b) => importance(b) - importance(a) || Math.abs(a.d - viewDays) - Math.abs(b.d - viewDays));
    for (const e of ranked) {
      const x = evX(e);
      const clear = ([lo, hi]: [number, number]) => x < lo || x > hi;
      if (shown.length < MAX_EVENTS && taken.every((t) => Math.abs(t - x) >= gap) && chipRanges.every(clear) && figureRanges.every(clear)) {
        taken.push(x);
        shown.push(e);
      } else ticks2.push(e);
    }
  }
  const phaseAt = (d: number) => {
    const x = ((d - from) / span) * width;
    return stageBoxes.find((b) => x >= b.x && x < b.x + b.w)?.p;
  };
  const at = now + viewDays * DAY;
  const mode = viewModeOf(viewDays);
  const nowIn = from <= 0 && to >= 0;
  const live = mode === "live";
  const headColor = mode === "forecast" ? "var(--color-select)" : mode === "history" ? "var(--color-hist)" : "var(--color-ink)";
  const hoverAt = hover === null ? null : now + hover * DAY;

  return (
    <div
      data-tour="scrubber"
      data-hud
      data-folded={folded ? "" : undefined}
      aria-hidden={folded || undefined}
      inert={folded || undefined}
      data-tb-mode={mode}
      className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex h-[var(--tb)] items-center gap-3 border-t border-line bg-panel/70 px-4 text-ink backdrop-blur-xl backdrop-saturate-150 pointer-coarse:gap-2.5"
    >
      {/* off live, a thin band in the mode's colour ties the bar to the frame around the twin */}
      <div aria-hidden data-tb-mode-band className="pointer-events-none absolute inset-x-0 -top-px h-[2px] transition-opacity duration-300" style={{ background: headColor, opacity: live ? 0 : 1 }} />

      <button
        type="button"
        data-tb-play
        onClick={() => setPlaying((p) => !p)}
        aria-label={playing ? "Pause" : "Play through the range"}
        title={playing ? "Pause" : "Play through the range"}
        className={cn("control flex size-10 shrink-0 items-center justify-center rounded-full text-ink transition hover:bg-panel pointer-coarse:size-11", playing && "text-select")}
      >
        {playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
      </button>

      {/* Dock looks: what the bar is about. It follows the selection: an object, else the place in focus, else the campus
          (Atlas leaves the place to its top bar). */}
      {namesFocus ? (
        <div data-tb-focus key={`${selectedId ?? ""}${fc.key}`} className="flex w-[160px] shrink-0 animate-rise items-center gap-2 pointer-coarse:w-[132px]" title={`${focusName}${ph ? ` · ${ph.label}` : ""}`}>
          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", selAsset ? "bg-select-soft text-select-ink" : "bg-ink/[0.07] text-muted")}>
            {selAsset ? <Box className="size-3.5" /> : fc.scope === "place" && !atlas ? <MapPin className="size-3.5" /> : <LayoutGrid className="size-3.5" />}
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-[12.5px] font-medium text-ink">{focusName}</span>
            <span className="truncate text-[11px] text-muted">{focusSub}</span>
          </span>
        </div>
      ) : null}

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
        data-tb-track
        className="group/track relative h-[64px] min-w-0 flex-1 cursor-pointer touch-none outline-none select-none"
      >
        {/* the scale: grower weeks at this zoom, days or hours closer in, months further out */}
        {/* Atlas sets the scale under the stage pills: three px of air keeps the figures off the pills' edges. */}
        <div data-tb-scale className="pointer-events-none absolute inset-x-0 top-0 h-[26px] [:root[data-skin-id=atlas]_&]:translate-y-[3px]">
          {ticks.map((t) => {
            const a = Math.max(t.a, from);
            const b = Math.min(t.b, to);
            const point = level.unit === "hour";
            if (point ? t.a < from || t.a > to : (b - a) * pxPerDay < Math.min(34, (t.b - t.a) * pxPerDay * 0.6)) return null;
            const viewed = !live && viewDays >= t.a && viewDays < t.b;
            return (
              <div
                key={t.key}
                className={cn("absolute top-0 flex flex-col leading-none transition-[left] duration-75", point ? "items-start" : "-translate-x-1/2 items-center")}
                style={{ left: `${pct(point ? t.a : (a + b) / 2)}%` }}
              >
                <span className={cn("h-[9px] text-[9px] font-medium tracking-[0.06em] whitespace-nowrap uppercase", t.current ? "text-ink-2" : "text-faint")}>{t.top}</span>
                <span
                  className={cn(
                    "mt-[3px] rounded-[4px] px-1 text-[11.5px] whitespace-nowrap tabular",
                    point && "-ml-1",
                    t.current ? "font-semibold text-ink" : "text-muted",
                    viewed && (mode === "forecast" ? "bg-select text-white" : "bg-hist text-white"),
                  )}
                >
                  {t.main}
                </span>
              </div>
            );
          })}
        </div>

        {/* the lane */}
        <div data-tb-lane data-stages={stageBoxes.length ? "" : undefined} className="absolute inset-x-0 top-[30px] h-[18px] overflow-hidden rounded-full bg-panel-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
          {/* Field: the day shift (06:00–18:00) of every day in range, so the bar reads as shifts */}
          {look === "field" && pxPerDay > 3 ? <ShiftBands from={from} to={to} now={now} pct={pct} labels={pxPerDay > 120} /> : null}
          {/* the recorded past: solid, like the played part of a video scrubber. Past the playhead (in replay) it drops to half, like the buffered part. */}
          {from < 0 ? (
            <>
              <div data-tb-past className="absolute inset-y-0 left-0 bg-[var(--tb-past)]" style={{ right: `${100 - pct(Math.min(0, to, live ? 0 : viewDays))}%` }} />
              {!live && viewDays < 0 ? <div data-tb-past className="absolute inset-y-0 bg-[var(--tb-past)] opacity-40" style={{ left: `${pct(Math.max(from, viewDays))}%`, right: `${100 - pct(Math.min(0, to))}%` }} /> : null}
            </>
          ) : null}
          {/* the forecast: as tall and as strong as the models are sure */}
          {/* Scan: a ruler of hairline ticks, bright over the recorded past */}
          {look === "scan" ? <Ruler past={from < 0 ? pct(Math.min(0, to, live ? 0 : viewDays)) : 0} /> : null}
          {/* dock looks: what hasn't happened yet, as fine stripes */}
          {dock && to > 0 ? <div data-tb-future aria-hidden className="absolute inset-y-0 right-0" style={{ left: `${pct(Math.max(0, from))}%` }} /> : null}
          {to > 0 ? <ForecastFill from={Math.max(0, from)} to={to} left={pct(Math.max(0, from))} actDays={fc.actDays} strength={theme === "dark" ? 34 : 26} /> : null}
          {/* the scale's boundaries: barely there */}
          {ticks.map((t) => (t.a > from && t.a < to ? <div key={`b${t.key}`} className="absolute inset-y-[5px] w-px bg-ink/[0.07]" style={{ left: `${pct(t.a)}%` }} /> : null))}
          {/* what's planned for the focus: thin capsules along the floor of the forecast */}
          {plans.map((p) => (
            <div
              key={p.id}
              data-tb-plan
              className="absolute bottom-[2px] h-[3px] rounded-full bg-select transition-opacity duration-300"
              style={{ left: `${pct(Math.max(p.d, from))}%`, width: `max(3px, ${((Math.min(p.end, to) - Math.max(p.d, from)) / span) * 100}%)`, opacity: 0.25 + 0.6 * conf((p.d + p.end) / 2) }}
            />
          ))}
          {/* how long each event lasted */}
          {visible.map((e) =>
            e.end > e.d ? (
              <div
                key={`span${e.id}`}
                data-tb-span
                className="absolute top-1/2 h-[4px] -translate-y-1/2 rounded-full transition-opacity duration-300"
                style={{ opacity: related(e) ? 1 : 0.2, left: `${pct(e.d)}%`, width: `max(4px, ${((e.end - e.d) / span) * 100}%)`, background: `color-mix(in srgb, ${e.severity === "CRITICAL" ? "var(--color-crit)" : "var(--color-warn)"} 38%, transparent)` }}
              />
            ) : null,
          )}
        </div>

        {/* the batch's stages as spans on the track, each named at its start */}
        {stageBoxes.length ? (
          <>
            <div data-tb-stages aria-hidden className="pointer-events-none absolute inset-x-0 top-[30px] h-[18px]">
              {stageBoxes.map(({ p, x, w }) => (
                <div
                  key={p.stage}
                  data-tb-stage={p.status.toLowerCase()}
                  data-open={openStage === p.stage ? "" : undefined}
                  className={cn("absolute inset-y-0 overflow-hidden rounded-full transition-shadow", openStage === p.stage && "shadow-[0_0_0_2px_var(--color-ink)]", !dock && p.status === "ACTIVE" && "shadow-[0_0_0_1.5px_var(--color-ink)]")}
                  style={{
                    "--stage": ledger ? ledgerColor(p.status) : STAGE_COLOR[p.stage],
                    left: x,
                    width: w,
                    // done: solid; planned: fine stripes in the stage's colour; now: solid up to now, striped after
                    // dock looks: what hasn't happened yet is a quiet 15% wash of the stage's colour, so the present leads
                    background: ledger
                      ? `color-mix(in srgb, ${ledgerColor(p.status)} ${p.status === "DONE" ? 12 : 5}%, transparent)`
                      : dock
                      ? `color-mix(in srgb, ${STAGE_COLOR[p.stage]} 15%, transparent)`
                      : p.status === "PLANNED"
                        ? `repeating-linear-gradient(135deg, color-mix(in srgb, ${STAGE_COLOR[p.stage]} 55%, transparent) 0 2px, color-mix(in srgb, ${STAGE_COLOR[p.stage]} 14%, transparent) 2px 5px)`
                        : `color-mix(in srgb, ${STAGE_COLOR[p.stage]} ${p.status === "ACTIVE" ? 88 : 55}%, transparent)`,
                  } as React.CSSProperties}
                >
                  {/* dock looks: done = a stronger wash of the stage's colour (completed). Current = the same wash
                      and ring, turned up: up to now about half as transparent again as done (≈74% vs ≈47% over
                      the 15% base), and the part still ahead at the done level, so the now split stays readable */}
                  {ledger && p.status !== "PLANNED" ? (
                    // done: a green wash, like the ledger's ticked step; current: the same green up to now, planned grey after
                    <div className="absolute inset-y-0 left-0 w-full" style={{ background: p.status === "DONE" ? `color-mix(in srgb, ${LEDGER_DONE} 26%, transparent)` : (() => { const n = Math.max(0, Math.min(w, ((0 - from) / span) * width - x)); return `linear-gradient(90deg, color-mix(in srgb, ${LEDGER_DONE} 26%, transparent) ${n}px, transparent ${n}px)`; })() }} />
                  ) : dock && p.status !== "PLANNED" ? (
                    <div className="absolute inset-y-0 left-0 w-full" style={{ background: p.status === "DONE" ? `color-mix(in srgb, ${STAGE_COLOR[p.stage]} 38%, transparent)` : (() => { const n = Math.max(0, Math.min(w, ((0 - from) / span) * width - x)); return `linear-gradient(90deg, color-mix(in srgb, ${STAGE_COLOR[p.stage]} 69%, transparent) ${n}px, color-mix(in srgb, ${STAGE_COLOR[p.stage]} 38%, transparent) ${n}px)`; })() }} />
                  ) : null}
                </div>
              ))}
            </div>
            <div data-tb-phases className="pointer-events-none absolute inset-x-0 top-[30px] h-[18px]">
              {stageBoxes.map(({ p, x, w }) => (
                <button
                  key={p.stage}
                  type="button"
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onClick={() => setOpenStage((o) => (o === p.stage ? null : p.stage))}
                  aria-expanded={openStage === p.stage}
                  title={`${p.label}: details`}
                  className={cn("pointer-events-auto absolute top-0 flex h-full cursor-pointer items-center gap-1 pl-1.5 text-[9.5px] font-medium tracking-[0.06em] whitespace-nowrap uppercase hover:text-ink", p.status === "ACTIVE" || openStage === p.stage ? "text-ink" : "text-muted")}
                  style={{ left: x, maxWidth: Math.max(w, labelW(p)) }}
                >
                  {ledger ? (
                    (() => {
                      const i = ph!.phases.indexOf(p);
                      const prog = Math.max(0, Math.min(1, (0 - p.d) / Math.max(1e-6, p.end - p.d)));
                      const hrs = Math.max(0, p.end * 24);
                      const leftTxt = hrs < 1 ? `${Math.max(1, Math.round(hrs * 60))}m` : `${Math.round(hrs)}h`;
                      const showName = w >= labelW(p);
                      return (
                        <span data-tb-phase-chip data-ledger={p.status.toLowerCase()} className="flex items-center gap-2 text-[12.5px] font-medium normal-case tracking-normal">
                          {p.status === "DONE" ? (
                            <span data-tb-ledger-mark className="flex size-[22px] shrink-0 items-center justify-center rounded-full text-white" style={{ background: LEDGER_DONE }}>
                              <Check className="size-3" strokeWidth={2.8} />
                            </span>
                          ) : p.status === "ACTIVE" ? (
                            <span data-tb-ledger-mark className="flex size-[22px] shrink-0 items-center justify-center rounded-full">
                              <Ring value={prog} size={22} stroke={2.5} color={okHex} track={theme === "light" ? "rgb(0 0 0 / 0.12)" : "rgb(255 255 255 / 0.14)"}>
                                <span className="size-[7px] rounded-full" style={{ background: LEDGER_DONE }} />
                              </Ring>
                            </span>
                          ) : (
                            <span data-tb-ledger-mark className="flex size-[22px] shrink-0 items-center justify-center rounded-full font-mono text-[10px] text-faint shadow-[inset_0_0_0_1px_var(--color-line-2)]">{i + 1}</span>
                          )}
                          {showName ? <span className={cn("truncate", p.status === "PLANNED" ? "text-muted" : "text-ink")}>{p.label}</span> : null}
                          {showName && showsPct({ p, x, w }) ? <span title={`${leftTxt} left`} className="shrink-0 font-mono text-[11px] tabular" style={{ color: LEDGER_DONE }}>{Math.round(prog * 100)}%</span> : null}
                        </span>
                      );
                    })()
                  ) : dock ? (
                    (() => {
                      const I = STAGE_ICON[p.stage];
                      const onColor = p.status !== "PLANNED";
                      return (
                        <span
                          data-tb-phase-chip
                          data-on-color={onColor ? "" : undefined}
                          data-planned={p.status === "PLANNED" ? "" : undefined}
                          data-done={p.status === "DONE" ? "" : undefined}
                          data-active={p.status === "ACTIVE" ? "" : undefined}
                          className="flex items-center gap-1.5"
                          style={{ "--stage": STAGE_COLOR[p.stage] } as React.CSSProperties}
                        >
                          <span data-tb-phase-icon className="flex size-[26px] shrink-0 items-center justify-center rounded-full" style={{ background: onColor ? "rgb(255 255 255 / 0.18)" : `color-mix(in srgb, ${STAGE_COLOR[p.stage]} 35%, #fff)` }}>
                            <I className="size-3.5" strokeWidth={2.2} />
                          </span>
                          {w >= labelW(p) ? <span className="truncate">{p.label}</span> : null}
                        </span>
                      );
                    })()
                  ) : (
                  <span data-tb-phase-chip className={cn("flex items-center gap-1 rounded-[4px]", !dock && "h-[13px] bg-panel/90 px-1 shadow-[0_0_0_1px_var(--color-line)]")}>
                    <span className={cn("size-[6px] shrink-0 rounded-full", p.status === "ACTIVE" && "animate-pulse-soft")} style={{ background: STAGE_COLOR[p.stage] }} />
                    {p.label}
                  </span>
                  )}
                </button>
              ))}
            </div>
          </>
        ) : null}

        {/* events that didn't earn a spot at this zoom: a faint tick, zoom in to see them */}
        {ticks2.map((e) => (
          <div key={`t${e.id}`} data-tb-tick aria-hidden className="pointer-events-none absolute top-[39px] h-[6px] w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/30" style={{ left: evLeft(e) }} />
        ))}

        {/* event markers: what happened, as an icon; colour for how much it mattered */}
        {shown.map((e) => (
          <button
            key={e.id}
            type="button"
            aria-label={`${e.title}. Jump to it.`}
            data-tb-ev
            data-past={e.d < 0 ? "" : undefined}
            data-dot={ledger && !iconWorthy(e) ? "" : undefined}
            onPointerDown={(ev) => ev.stopPropagation()}
            onPointerEnter={() => setHoverEv(e)}
            onPointerLeave={() => setHoverEv(null)}
            onClick={() => goTo(e)}
            className="absolute top-[39px] z-[2] flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-[transform,opacity] duration-300 hover:scale-[1.25] hover:opacity-100 focus-visible:outline-2 focus-visible:outline-select"
            style={{ left: evLeft(e), opacity: related(e) ? 1 : 0.28 }}
          >
            <span
              data-sev={e.severity.toLowerCase()}
              className={cn(
                "flex size-[16px] items-center justify-center rounded-full bg-panel",
                // Beyond the horizon: a dashed ring, an outlook rather than a call to act.
                e.kind === "forecast" && e.d > fc.actDays ? "outline-1 outline-offset-0 outline-dashed outline-select/70" : e.severity === "INFO" ? "shadow-[0_0_0_1px_var(--color-line-2),0_1px_3px_rgb(0_0_0/0.12)]" : "",
              )}
              style={{ "--ev": e.severity === "INFO" ? "#fff" : sevColor(e), ...(e.severity === "INFO" ? {} : { background: `color-mix(in srgb, ${sevColor(e)} 22%, var(--color-panel))`, boxShadow: `0 0 0 1.5px ${sevColor(e)}` }) } as React.CSSProperties}
            >
              {ledger && !iconWorthy(e) ? null : <EvIcon e={e} />}
            </span>
          </button>
        ))}

        {/* the act-on horizon: up to here the forecast is sure enough to act on */}
        {fc.actDays > from && fc.actDays < to ? (
          <div data-tb-hz className="absolute top-[24px] bottom-0 z-[2] w-0 transition-[left] duration-500 ease-out" style={{ left: `${pct(fc.actDays)}%` }}>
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
          <div data-tb-now className="pointer-events-none absolute top-[30px] h-[18px] w-0 -translate-x-1/2" style={{ left: `${pct(0)}%` }}>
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
          <div data-tb-ghost className="pointer-events-none absolute top-[30px] h-[18px] w-px -translate-x-1/2 bg-ink/40" style={{ left: `${pct(hover)}%` }}>
            <Bubble lift={36}>
              {fmtDay(hoverAt!)} · {fmtTime(hoverAt!)}
              {hover > 0 ? <span className="text-select-ink"> · {pctSure(conf(hover))}</span> : null}
              {planAt(hover) ? <span className="mt-0.5 block text-muted">{planAt(hover)!.title}</span> : null}
              {ph && phaseAt(hover) ? <span className="mt-0.5 block text-muted">{ph.batchId} · {phaseAt(hover)!.label}{phaseAt(hover)!.status === "PLANNED" ? " (planned)" : ""}</span> : null}
            </Bubble>
          </div>
        ) : null}

        {/* playhead */}
        <div data-tb-head className={cn("pointer-events-none absolute top-[26px] z-[3] -translate-x-1/2", !dragging && !playing && !zoomTarget.current && "transition-[left] duration-150 ease-out")} style={{ left: `${pct(viewDays)}%` }}>
          {/* a small capsule */}
          <div className="mx-auto h-[26px] w-[9px] rounded-full border-2 border-panel shadow-[0_1px_4px_rgb(0_0_0/0.25)]" style={{ background: headColor }} />
          {dock ? <span data-tb-tag className="absolute left-1/2 -translate-x-1/2 rounded-full px-2 py-[2px] text-[10.5px] font-medium whitespace-nowrap tabular">{live ? "Now" : `${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · ${fmtTime(at)}`}</span> : null}
          {look === "scan" ? <span data-tb-stamp className="absolute top-full left-1/2 mt-[3px] -translate-x-1/2 font-mono text-[9px] tracking-[0.04em] whitespace-nowrap text-ink uppercase">{live ? "Now" : `${viewDays > 0 ? "T+" : "T−"}${Math.abs(viewDays).toFixed(1)} d`}</span> : null}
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
              style={{ left: `clamp(0px, calc(${evLeft(hoverEv)} - 150px), calc(100% - 300px))` }}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-[0.06em] uppercase">
                <span className="flex items-center gap-1 text-ink-2"><EvIcon e={hoverEv} size={11} />{EV_TYPE_LABEL[evType(hoverEv)]}</span>
                <span className="text-faint">·</span>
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

        {/* a stage's detail: when, where, how it's going, and what happened in it */}
        <AnimatePresence>
          {openStage && ph ? (() => {
            const p = ph.phases.find((q) => q.stage === openStage);
            const box = stageBoxes.find((b) => b.p.stage === openStage);
            const b = twin().live.batches[ph.batchId];
            const visit = b?.route.find((v) => v.stage === openStage);
            if (!p || !b) return null;
            const inStage = life.concat(topicEvs).filter((e) => e.d >= p.d && e.d <= p.end).sort((x, y) => importance(y) - importance(x)).slice(0, 4);
            const days = p.end - p.d;
            const dur = days >= 2 ? `${Math.round(days)} days` : `${Math.round(days * 24 * 10) / 10} h`;
            const stat: [string, string, string?][] =
              p.stage === "SEEDING" ? [["Plants", b.plants.toLocaleString("en-US")], ["Trays", String(b.trays)]]
              : p.stage === "CULTIVATION" ? [["Cycle", p.status === "ACTIVE" ? `Day ${Math.round(b.cycleDay)} of ${b.cycleDays}` : `${b.cycleDays} days`], ["Forecast", `${b.forecastKg.toLocaleString("en-US")} kg`]]
              : p.stage === "HARVEST" ? [["Forecast", `${b.forecastKg.toLocaleString("en-US")} kg`], ["Health", b.health === "HEALTHY" ? "Healthy" : b.health === "WATCH" ? "Watch" : "At risk", b.health === "HEALTHY" ? "text-ok-ink" : undefined]]
              : p.stage === "QUALITY" ? [["Grade-A", `${Math.round(b.gradeA * 100)} %`], ["Lot", b.code]]
              : [["Order", b.order ? `${b.order.cases.toLocaleString("en-US")} cases` : "Open"], ["Truck", b.order?.truckId ?? "TBC"]];
            return (
              <motion.div
                key={openStage}
                data-tb-stage-card
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                onPointerDown={(ev) => ev.stopPropagation()}
                className="absolute bottom-[calc(100%+14px)] z-20 w-[320px] cursor-default rounded-[9px] border border-line bg-panel p-3.5 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)]"
                style={{ left: `clamp(0px, ${(box?.x ?? 0) - 12}px, calc(100% - 320px))` }}
              >
                <div className="flex items-center gap-2">
                  <span className="size-[9px] rounded-full" style={{ background: STAGE_COLOR[p.stage] }} />
                  <span className="text-[13px] font-medium text-ink">{STAGES_LONG[p.stage] ?? p.label}</span>
                  <span className={cn("rounded-full px-1.5 py-px text-[10px] font-medium", p.status === "ACTIVE" ? "bg-ok/15 text-ok" : p.status === "DONE" ? "bg-ink/[0.07] text-muted" : "bg-select-soft text-select-ink")}>
                    {p.status === "ACTIVE" ? "Now" : p.status === "DONE" ? "Done" : "Planned"}
                  </span>
                  <button type="button" aria-label="Close" onClick={() => setOpenStage(null)} className="ml-auto flex size-6 items-center justify-center rounded-full text-muted hover:bg-panel-3 hover:text-ink">
                    <X className="size-3.5" />
                  </button>
                </div>
                <div className="mt-1 text-[11.5px] text-muted tabular">
                  {fmtMd(now + p.d * DAY)} – {fmtMd(now + p.end * DAY)} · {dur} · {b.code}
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {[...stat, ["Where", visit?.assetIds.slice(0, 2).join(", ") || "—"] as [string, string]].map(([k, v, tone]) => (
                    <div key={k} className="min-w-0 rounded-[7px] bg-panel-3 px-2 py-1.5">
                      <div className="text-[10px] text-muted">{k}</div>
                      <div className={cn("truncate text-[12px] tabular", tone ?? "text-ink")}>{v}</div>
                    </div>
                  ))}
                </div>
                {inStage.length ? (
                  <div className="mt-2.5 border-t border-line pt-2">
                    {inStage.map((e) => (
                      <button key={e.id} type="button" onClick={() => (setOpenStage(null), goTo(e))} className="flex w-full items-center gap-2 rounded-[6px] px-1 py-1 text-left hover:bg-panel-3">
                        <EvIcon e={e} size={12} />
                        <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{e.title}</span>
                        <span className="shrink-0 text-[10.5px] text-muted tabular">{fmtMd(now + e.d * DAY)}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    const pad = Math.max(days * 0.08, 1 / 24);
                    // Go there: the playhead follows into the stage if it was outside.
                    const a0 = Math.max(-RANGE_LIMIT, p.d - pad);
                    zoomTarget.current = [a0, a0 + Math.max(MIN_SPAN, days + pad * 2)];
                    ease();
                    setOpenStage(null);
                  }}
                  className="mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-panel-3 text-[12px] text-ink hover:bg-panel-4"
                >
                  <ZoomIn className="size-3.5" /> Zoom to this stage
                </button>
              </motion.div>
            );
          })() : null}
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
        {from < 0 ? <span data-tb-end className="pointer-events-none absolute bottom-0 left-0 text-[9px] font-medium tracking-[0.08em] text-hist-ink uppercase">‹ History</span> : null}
        {to > 0 && !endLabelHidden ? (
          <span key={fc.key} data-tb-end className="pointer-events-none absolute right-0 bottom-0 max-w-[45%] animate-rise truncate text-[9px] font-medium tracking-[0.08em] text-select-ink uppercase" title={fc.noForecast}>
            {endLabel} ›
          </span>
        ) : null}
      </div>

      {/* the moment on view: also the way into the date range */}
      {momentUp ? null : dock ? (
        // Granite: one quiet reading at the end of the bar. A dot carries the mode; off live, one tap returns.
        <div className="relative flex shrink-0 items-center gap-1" data-tb-moment-group>
          <button
            type="button"
            data-tb-moment
            data-compact
            data-open={calOpen ? "" : undefined}
            onClick={() => setCalOpen((v) => !v)}
            aria-haspopup="dialog"
            aria-expanded={calOpen}
            title={live ? "Live. Pick a date range" : `${relative(viewDays)}. Pick a date range`}
            className="group/moment flex h-9 items-center gap-2 rounded-full px-3 text-[12.5px] whitespace-nowrap text-ink tabular transition-colors"
          >
            <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", live && "animate-pulse-soft", mode === "forecast" ? "bg-select" : mode === "history" ? "bg-hist" : "bg-ok")} />
            <span className="font-medium">{live ? "Live" : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
            <span className="text-muted">{fmtTime(at)}</span>
          </button>
          <AnimatePresence initial={false}>
            {!live ? (
              <motion.button
                key="live"
                type="button"
                data-tb-live
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: "auto" }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => (setPlaying(false), setViewDays(0))}
                title="Back to live (Home)"
                aria-label="Back to live"
                className="flex h-8 shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full bg-solid px-2.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid hover:bg-solid-hover"
              >
                <RotateCcw className="size-3 shrink-0" /> Live
              </motion.button>
            ) : null}
          </AnimatePresence>
          <AnimatePresence>{calOpen ? <RangePicker below onClose={() => setCalOpen(false)} /> : null}</AnimatePresence>
        </div>
      ) : (
        <>
          <div className="relative flex shrink-0 items-center gap-1">
            <StepButton label={prevEvent ? `Previous event: ${prevEvent.title}` : "No earlier event"} disabled={!prevEvent} onClick={() => goTo(prevEvent)}>
              <ChevronLeft className="size-4" />
            </StepButton>
        <button
          type="button"
          data-tb-moment
          data-open={calOpen ? "" : undefined}
          onClick={() => setCalOpen((v) => !v)}
          aria-haspopup="dialog"
          aria-expanded={calOpen}
          title="Pick a date range"
          className={cn(
            "group/moment flex h-11 w-[212px] items-center gap-2.5 rounded-[9px] pr-1.5 pl-3 text-left ring-1 transition-colors pointer-coarse:w-[204px]",
            mode === "forecast" ? "bg-select-soft ring-select-line" : mode === "history" ? "bg-hist-soft ring-hist-line" : "bg-panel-3 ring-line hover:bg-panel-4",
            calOpen && "ring-2 ring-select-line",
          )}
        >
          <span
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-full px-1.5 py-[2px] text-[9px] font-semibold tracking-[0.08em] text-white uppercase",
              mode === "forecast" ? "bg-select" : mode === "history" ? "bg-hist" : "bg-ok",
            )}
          >
            {live ? <span className="size-[5px] animate-pulse-soft rounded-full bg-white" /> : null}
            {mode === "forecast" ? "Forecast" : mode === "history" ? "History" : "Live"}
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-none">
            <span className="text-[12.5px] whitespace-nowrap text-ink">{fmtDay(at)}</span>
            <span className="mt-[3px] truncate text-[10.5px] whitespace-nowrap text-muted tabular">
              {fmtTime(at)}
              {live ? "" : ` · ${relative(viewDays)}`}
            </span>
          </span>
          <span data-tb-cal-ic className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors group-hover/moment:text-ink", calOpen && "text-ink")}>
            <CalendarDays className="size-[15px]" />
          </span>
        </button>
            <StepButton label={nextEvent ? `Next event: ${nextEvent.title}` : "No later event"} disabled={!nextEvent} onClick={() => goTo(nextEvent)}>
              <ChevronRight className="size-4" />
            </StepButton>
            <AnimatePresence>{calOpen ? <RangePicker onClose={() => setCalOpen(false)} /> : null}</AnimatePresence>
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
        </>
      )}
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
    <div data-tb-fc className="absolute inset-y-0 right-0 transition-[clip-path] duration-500 ease-out" style={{ left: `${left}%`, clipPath: clip }}>
      <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${stops.join(", ")})` }} />
      {/* beyond the horizon: dotted, an outlook */}
      {hz < 100 ? (
        <div
          className="absolute inset-y-0 right-0"
          style={{
            left: `${hz}%`,
            backgroundImage: "radial-gradient(circle, color-mix(in srgb, var(--color-select) 38%, transparent) 0.8px, transparent 1.2px)",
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

function StepButton({ label, disabled, onClick, children, compact }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode; compact?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center justify-center text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink disabled:pointer-events-none disabled:opacity-30",
        compact ? "size-7 rounded-full text-muted pointer-coarse:size-9" : "h-11 w-7 rounded-[7px] pointer-coarse:w-9",
      )}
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

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const fmtMd = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * The moment on view, in the top bar (dock looks but Granite): the date opens the range picker,
 * and a separate toggle beside it folds the timeline away or brings it back. Two controls, two jobs.
 */
export function TopMoment() {
  const viewDays = useTwin((s) => s.viewDays);
  const setViewDays = useTwin((s) => s.setViewDays);
  const open = useTimelineUi((s) => s.open);
  const toggle = useTimelineUi((s) => s.toggle);
  const setPlaying = useTimelineUi((s) => s.setPlaying);
  const [calOpen, setCalOpen] = useState(false);
  // a ticking clock while live
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  const at = clockNow() + viewDays * DAY;
  const mode = viewModeOf(viewDays);
  const live = mode === "live";
  return (
    <div data-top-moment className="relative flex items-center gap-1">
      <button
        type="button"
        data-top-moment-date
        data-open={calOpen ? "" : undefined}
        onClick={() => setCalOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={calOpen}
        title={live ? "Live. Pick a date range" : `${relative(viewDays)}. Pick a date range`}
        className="flex h-9 items-center gap-2 rounded-full px-3 text-[12.5px] whitespace-nowrap text-ink tabular transition-colors hover:bg-panel-3 data-[open]:bg-panel-3"
      >
        <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", live && "animate-pulse-soft", mode === "forecast" ? "bg-select" : mode === "history" ? "bg-hist" : "bg-ok")} />
        {live ? (
          // With the nav open the bar is narrower: the word drops out (the dot and the title still say live) so the tabs keep their room.
          <span className="font-medium [:root[data-nav]_[data-atlas-bar]_&]:hidden">Live</span>
        ) : (
          <span className="font-medium">{new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
        )}
        {/* With the nav open the bar is narrower: the clock drops out so the tabs keep their room. */}
        <span className="text-muted [:root[data-nav]_[data-atlas-bar]_&]:hidden">{fmtTime(at)}</span>
      </button>
      <AnimatePresence initial={false}>
        {!live ? (
          <motion.button
            key="live"
            type="button"
            data-tb-live
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: "auto" }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => (setPlaying(false), setViewDays(0))}
            title="Back to live (Home)"
            aria-label="Back to live"
            className="flex h-8 shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full bg-solid px-2.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid hover:bg-solid-hover"
          >
            <RotateCcw className="size-3 shrink-0" /> Live
          </motion.button>
        ) : null}
      </AnimatePresence>
      <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />
      <button
        type="button"
        data-top-timeline-toggle
        data-on={open ? "" : undefined}
        onClick={toggle}
        aria-pressed={open}
        aria-label={open ? "Hide the timeline" : "Show the timeline"}
        title={open ? "Hide the timeline" : "Show the timeline"}
        className={cn("flex h-9 items-center gap-1 rounded-full pr-2 pl-2.5 transition-colors hover:bg-panel-3 hover:text-ink", open ? "text-ink" : "text-muted")}
      >
        <ChartNoAxesGantt className="size-4" />
        <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} />
      </button>
      <AnimatePresence>{calOpen ? <RangePicker below onClose={() => setCalOpen(false)} /> : null}</AnimatePresence>
    </div>
  );
}

/**
 * The date range: a few presets, then a month you pick a start and an end day
 * on. Past days replay recorded scans, future days show the forecast. Opens
 * below the moment when the timeline sits at the top of the screen.
 */
function RangePicker({ onClose, below }: { onClose: () => void; below?: boolean }) {
  const [from, to] = useTwin((s) => s.viewRange);
  const setViewRange = useTwin((s) => s.setViewRange);
  const now = clockNow();
  const today = startOfDay(now);
  const ref = useRef<HTMLDivElement>(null);
  // Days on the grid are local midnights; the range runs from the start of the first to the end of the last.
  const rangeA = startOfDay(now + from * DAY);
  const rangeB = startOfDay(now + to * DAY - 1);
  const [month, setMonth] = useState(() => {
    const d = new Date(rangeB >= today && rangeA <= today ? today : rangeB);
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  });
  const [anchor, setAnchor] = useState<number | null>(null);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const minDay = startOfDay(now - RANGE_LIMIT * DAY);
  const maxDay = startOfDay(now + RANGE_LIMIT * DAY);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.parentElement!.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  const apply = (a: number, b: number) => {
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    const f = Math.max(-RANGE_LIMIT, (lo - now) / DAY);
    const t = Math.min(RANGE_LIMIT, (hi + DAY - now) / DAY);
    setViewRange([f, Math.max(t, f + 0.25)]);
    onClose();
  };
  const pick = (day: number) => {
    if (anchor === null) return setAnchor(day);
    apply(anchor, day);
  };

  // The band on view: the pending pick (anchor to hover) or the current range.
  const [bandA, bandB] = anchor !== null ? [Math.min(anchor, hoverDay ?? anchor), Math.max(anchor, hoverDay ?? anchor)] : [rangeA, rangeB];

  const m = new Date(month);
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const days: (number | null)[] = Array.from({ length: first.getDay() }, () => null);
  for (let d = 1; d <= new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(); d++) days.push(new Date(m.getFullYear(), m.getMonth(), d).getTime());
  while (days.length % 7) days.push(null);
  const shift = (k: number) => setMonth(new Date(m.getFullYear(), m.getMonth() + k, 1).getTime());
  const canPrev = new Date(m.getFullYear(), m.getMonth(), 0).getTime() >= minDay;
  const canNext = new Date(m.getFullYear(), m.getMonth() + 1, 1).getTime() <= maxDay;

  return (
    <motion.div
      ref={ref}
      role="dialog"
      aria-label="Date range"
      data-tb-picker
      initial={{ opacity: 0, y: below ? -6 : 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: below ? -6 : 6 }}
      transition={{ duration: 0.14 }}
      className={cn("panel absolute right-0 z-30 w-[300px] p-3.5", below ? "top-[calc(100%+12px)]" : "bottom-[calc(100%+22px)]")}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-medium text-ink">Date range</span>
        <span className="text-[11.5px] text-muted tabular">
          {fmtMd(bandA)} – {fmtMd(bandB)}
        </span>
      </div>
      <div className="mt-2.5 flex rounded-full bg-panel-3 p-0.5">
        {PRESETS.map((p) => {
          const active = Math.abs(p.range[0] - from) < 0.01 && Math.abs(p.range[1] - to) < 0.01;
          return (
            <button
              key={p.label}
              type="button"
              data-tb-preset
              title={p.title}
              onClick={() => (setViewRange(p.range), onClose())}
              className={cn("h-7 flex-1 rounded-full text-[11px] whitespace-nowrap tabular transition-colors", active ? "bg-panel font-medium text-ink shadow-[0_1px_3px_rgb(0_0_0/0.15)]" : "text-muted hover:text-ink")}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
        <button type="button" aria-label="Previous month" disabled={!canPrev} onClick={() => shift(-1)} className="flex size-7 items-center justify-center rounded-full text-ink-2 hover:bg-panel-3 hover:text-ink disabled:opacity-30">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-[12.5px] font-medium text-ink">{m.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
        <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => shift(1)} className="flex size-7 items-center justify-center rounded-full text-ink-2 hover:bg-panel-3 hover:text-ink disabled:opacity-30">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center text-[10px] font-medium text-faint">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="py-1">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => setHoverDay(null)}>
        {days.map((d, i) => {
          if (d === null) return <span key={`x${i}`} />;
          const off = d < minDay || d > maxDay;
          const inBand = d >= bandA && d <= bandB;
          const isA = d === bandA, isB = d === bandB;
          const end = isA || isB;
          const col = i % 7;
          return (
            <span key={d} className="relative flex h-8 items-center justify-center">
              {inBand && !(isA && isB) ? (
                <span
                  aria-hidden
                  style={{ background: "color-mix(in srgb, var(--color-select) 15%, transparent)" }}
                  className={cn("absolute inset-y-[2px]", isA || col === 0 ? "left-1/2" : "left-0", isB || col === 6 ? "right-1/2" : "right-0", isA && col === 6 && "hidden", isB && col === 0 && "hidden")}
                />
              ) : null}
              <button
                type="button"
                disabled={off}
                onClick={() => pick(d)}
                onMouseEnter={() => setHoverDay(d)}
                aria-pressed={end}
                aria-label={new Date(d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
                className={cn(
                  "relative flex size-8 items-center justify-center rounded-full text-[12px] tabular transition-colors disabled:pointer-events-none disabled:opacity-25",
                  end ? "bg-select font-medium text-white" : inBand ? "text-ink hover:bg-panel-4" : d < today ? "text-ink-2 hover:bg-panel-3" : "text-ink hover:bg-panel-3",
                  d === today && !end && "font-semibold text-select-ink",
                )}
              >
                {new Date(d).getDate()}
                {d === today ? <span className={cn("absolute bottom-[3px] size-[3px] rounded-full", end ? "bg-white" : "bg-select")} /> : null}
              </button>
            </span>
          );
        })}
      </div>
      {anchor !== null ? (
        <div className="mt-2.5 flex h-5 items-center justify-between gap-2 border-t border-line pt-2.5 text-[11px] text-muted">
          <span className="truncate">From {fmtMd(anchor)} to…</span>
          <button type="button" onClick={() => setAnchor(null)} className="shrink-0 text-ink-2 hover:text-ink">
            Cancel
          </button>
        </div>
      ) : null}
    </motion.div>
  );
}

/** Scan's ruler: evenly spaced hairline ticks, every fifth taller, bright up to now (or the playhead in replay). */
function Ruler({ past }: { past: number }) {
  const ticks = "repeating-linear-gradient(90deg, currentColor 0 1px, transparent 1px 7px)";
  const major = "repeating-linear-gradient(90deg, currentColor 0 1px, transparent 1px 35px)";
  return (
    <div data-tb-ruler aria-hidden className="pointer-events-none absolute inset-0 text-ink">
      <div className="absolute inset-x-0 top-[5px] bottom-[5px] opacity-25" style={{ backgroundImage: ticks }} />
      <div className="absolute inset-x-0 top-0 bottom-0 opacity-30" style={{ backgroundImage: major }} />
      <div className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${past}%` }}>
        <div className="absolute top-[5px] bottom-[5px] left-0 w-[200vw] opacity-90" style={{ backgroundImage: ticks }} />
        <div className="absolute top-0 bottom-0 left-0 w-[200vw] opacity-100" style={{ backgroundImage: major }} />
      </div>
    </div>
  );
}

/** Field's shift bands: each day's day shift (06:00–18:00) as a lighter block, night left as the lane. */
function ShiftBands({ from, to, now, pct, labels }: { from: number; to: number; now: number; pct: (d: number) => number; labels: boolean }) {
  const out: { key: number; a: number; b: number }[] = [];
  const c = new Date(now + from * DAY);
  c.setHours(0, 0, 0, 0);
  for (let i = 0; i < 200 && c.getTime() < now + to * DAY; i++) {
    const a = (c.getTime() + 6 * 3_600_000 - now) / DAY;
    const b = a + 0.5;
    if (b > from && a < to) out.push({ key: c.getTime(), a: Math.max(from, a), b: Math.min(to, b) });
    c.setDate(c.getDate() + 1);
  }
  return (
    <div data-tb-shifts aria-hidden className="pointer-events-none absolute inset-0">
      {out.map((s) => (
        <div key={s.key} className="absolute inset-y-0 bg-[var(--lk-shift,rgb(255_255_255/0.6))]" style={{ left: `${pct(s.a)}%`, width: `${pct(s.b) - pct(s.a)}%` }}>
          {labels ? <span className="absolute top-1/2 left-1.5 -translate-y-1/2 font-mono text-[9px] font-medium tracking-[0.06em] text-muted uppercase">Day shift</span> : null}
        </div>
      ))}
    </div>
  );
}

function EvIcon({ e, size = 10 }: { e: TimelineEvent; size?: number }) {
  const I = EV_ICON[evType(e)];
  return <I aria-hidden strokeWidth={2.2} style={{ width: size, height: size, color: sevColor(e) }} />;
}
