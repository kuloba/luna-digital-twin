import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Check, ChevronLeft, ChevronRight, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { hudInsets } from "@/lib/hud";
import { insightFor } from "@/sim/insight";
import { ZONE_BY_ID } from "@/sim/layout";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin, useViewMode } from "@/sim/store";
import type { Metric, ZoneId } from "@/sim/types";
import { lunaPoint } from "@/scene/LunaPoint";
import { useInsight } from "./AskBar";
import { ATLAS_W, useAtlasUi } from "./atlas-ui";
import { Indeterminate } from "./gauges";
import { askLuna, newConversation } from "./luna-chat";
import { LunaMove } from "./LunaMove";
import { cardId, cursorId, endTalk, goTo, moveLuna, stage, useLunaPlace, useStage } from "./luna-stage";
import { orderGroups, search, type Item } from "./CommandSearch";
import { ThreadBar } from "./LunaThreads";
import { setPrimaryComposer } from "./PanelAsk";
import { AnswerPage } from "./LunaPageLink";
import { RichText } from "./RichText";
import { LunaMark, StatusMark } from "./ui";

/**
 * Luna on the canvas (Atlas's first mode; the second is the side panel). At rest she is one input at the
 * foot of the canvas. Ask something and the same card grows into the conversation, the side panels fold
 * to their strips, and she works on the twin as a second cursor: she reads the thing you asked about,
 * points at each thing as she names it, then selects the first and opens a card on it, where you can
 * approve her fix, ask about that thing, or step to the next. Nothing of hers shows in the info panel.
 */
export function LunaCanvas() {
  const at = useLunaPlace();
  // Coming from another look with an answer open in its panel: carry the conversation over.
  useEffect(() => {
    if (at === "canvas" && twin().rightPanel === "luna" && !stage().talk) moveLuna("canvas");
  }, [at]);
  // Leaving Atlas mid-conversation hands it to the next look's panel; the tour's answers show in the info panel.
  useEffect(
    () => () => {
      if (twin().skin === "atlas" || !stage().talk) return;
      endTalk();
      twin().setRightPanel("luna");
    },
    [],
  );
  useEffect(() => {
    if (at !== "canvas" && stage().talk) endTalk();
  }, [at]);
  if (at !== "canvas") return null;
  return (
    <>
      <OnTheTwin />
      <LunaCard />
    </>
  );
}

/** Close the conversation: its thread stays pinned on the twin and in the inbox. */
export function endConversation() {
  newConversation();
  endTalk();
}

/* ------------------------------------------------------------------ */
/* The card at the foot of the canvas                                  */
/* ------------------------------------------------------------------ */

function LunaCard() {
  const open = useAtlasUi((s) => s.open);
  const foldL = useStage((s) => s.foldL);
  const talk = useStage((s) => s.talk);
  const own = useStage((s) => s.own);
  const selectedId = useTwin((s) => s.selectedId);
  const chat = useTwin((s) => s.chat);
  const ins = useInsight();
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLFormElement>(null);

  // ⌘K, / and the top bar's search land here.
  useEffect(() => {
    setPrimaryComposer((seed) => {
      setQ(seed);
      requestAnimationFrame(() => {
        const el = input.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    });
    return () => setPrimaryComposer(null);
  }, []);

  // The camera frames above the card, however tall the conversation makes it.
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const ro = new ResizeObserver(() => useStage.setState({ sheetH: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    // A follow-up carries the conversation on, unless something else has been picked since.
    askLuna(t, { followUp: talk && !own, about: selectedId });
    setQ("");
    if (!talk) input.current?.blur();
  };
  const empty = !q.trim();
  const suggest = empty && !talk;
  // Typing shows what the search finds, grouped and best first. Enter still asks Luna.
  const matches = useMemo<Item[]>(() => {
    if (!q.trim() || talk) return [];
    return search(q, () => setQ("")).filter((i) => i.key !== "ask" && i.group !== "Luna").slice(0, 12);
  }, [q, talk]);
  // One suggestion at a time; it turns over by itself every few seconds while the field is empty
  // (resting on it with the pointer holds it), and Tab steps it.
  const prompts = ins.prompts;
  const [nth, setNth] = useState(0);
  const [hold, setHold] = useState(false);
  const pick = suggest && prompts.length ? prompts[nth % prompts.length] : undefined;
  useEffect(() => {
    if (hold || !suggest || prompts.length < 2) return;
    const id = window.setInterval(() => setNth((n) => n + 1), 4000);
    return () => window.clearInterval(id);
  }, [hold, suggest, prompts.length, nth]);
  useEffect(() => setNth(0), [ins.tag]);

  return (
    <div data-luna-canvas className="pointer-events-none absolute bottom-[calc(var(--tb)+16px)] z-[22] flex justify-center px-3" style={{ left: open && !foldL ? ATLAS_W + 16 : 0, right: "var(--atlas-rail-r, 420px)" }}>
      <div data-atlas-ask data-focused={focused || talk || undefined} className={cn("relative w-full transition-[max-width] duration-300", talk ? "max-w-[660px]" : "max-w-[620px]")}>
        <span aria-hidden data-atlas-glow />
        {matches.length ? (
          <div data-atlas-matches className="pointer-events-auto scroll-thin absolute right-0 bottom-full left-0 mb-2 max-h-[300px] overflow-y-auto p-1.5 panel">
            {orderGroups(matches).map((g) => (
              <div key={g} className="pb-1">
                <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-muted">{g}</div>
                {matches.filter((i) => i.group === g).map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={it.run}
                    className="flex w-full items-center gap-3 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3"
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-panel-2 text-ink-2 ring-1 ring-line ring-inset">{it.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-ink">{it.title}</span>
                      <span className="block truncate text-[11px] text-muted">{it.sub}</span>
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        ) : null}
        <form
          ref={card}
          onSubmit={(e) => {
            e.preventDefault();
            ask(q);
          }}
          onFocus={() => setFocused(true)}
          onBlur={(e) => {
            if (!card.current?.contains(e.relatedTarget as Node)) setFocused(false);
          }}
          data-atlas-card
          className="pointer-events-auto relative w-full overflow-hidden p-1.5 panel"
        >
          {talk && chat.length ? (
            <div data-luna-talk>
              <ThreadBar onClose={endConversation} />
              <Transcript />
            </div>
          ) : null}
          <div data-atlas-field className="flex h-12 items-center gap-2 rounded-[13px] pr-1.5 pl-1.5">
            {/* No name chip here: the timeline names what is picked. The words say what kind of thing a question is about. */}
            <Sparkles aria-hidden className="ml-2 size-4 shrink-0 text-[color:var(--atlas-mark)]" />
            {/* Empty, the field reads as one sentence: "Ask Luna about this row  When to pick it?" with one suggestion at a time.
                Click it (or Enter) to ask it; Tab shows the next; typing replaces it. */}
            <div className="relative h-full min-w-0 flex-1">
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setQ("");
                    e.currentTarget.blur();
                  } else if (pick && e.key === "Enter") {
                    e.preventDefault();
                    ask(pick.prompt);
                  } else if (pick && prompts.length > 1 && e.key === "Tab" && !e.shiftKey) {
                    e.preventDefault();
                    setNth((n) => n + 1);
                  }
                }}
                aria-label={`Ask Luna about ${ins.tag === "Campus" ? "the campus" : ins.tag}${pick ? `, for example: ${pick.label}` : ""}`}
                className="absolute inset-0 size-full bg-transparent text-[14.5px] text-ink outline-none"
              />
              {empty ? (
                <div data-atlas-prompts className="pointer-events-none absolute inset-0 flex items-center gap-1.5 text-[14.5px] whitespace-nowrap">
                  <span className="text-muted">{!talk ? (ins.noun ? `Ask Luna about ${ins.noun}` : "Ask Luna") : own ? "Ask about this…" : "Ask a follow-up…"}</span>
                  {pick ? (
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.button
                        key={pick.label}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => ask(pick.prompt)}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        title="Ask this"
                        onPointerEnter={() => setHold(true)}
                        onPointerLeave={() => setHold(false)}
                        className="pointer-events-auto -ml-1 h-7 min-w-0 truncate rounded-[8px] px-1.5 text-ink-2 transition-colors hover:bg-panel hover:text-ink"
                      >
                        {pick.label}
                      </motion.button>
                    </AnimatePresence>
                  ) : null}
                  {pick && focused && prompts.length > 1 ? <kbd className="rounded-[5px] border border-line px-1 font-sans text-[11px] leading-4 text-muted">Tab</kbd> : null}
                </div>
              ) : null}
            </div>
            <LunaMove to="side" />
            <button type="submit" aria-label="Ask" disabled={empty} className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-panel transition-opacity disabled:opacity-25">
              <ArrowUp className="size-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** The conversation so far. It follows the words as they come, but keeps the latest question in view. */
function Transcript() {
  const chat = useTwin((s) => s.chat);
  const scroller = useRef<HTMLDivElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const last = chat[chat.length - 1];
  const lastQuestion = [...chat].reverse().find((m) => m.role === "user")?.id;
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const bottom = sc.scrollHeight - sc.clientHeight;
    const el = question.current;
    const top = el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 10 : bottom;
    sc.scrollTo({ top: Math.max(0, Math.min(bottom, top)), behavior: "smooth" });
  }, [chat.length, last?.shown, last?.text]);
  return (
    <div ref={scroller} aria-live="polite" className="scroll-thin flex max-h-[min(30vh,264px)] flex-col gap-3 overflow-y-auto px-3 pt-3 pb-3.5">
      {chat.map((m) =>
        m.role === "user" ? (
          <div key={m.id} ref={m.id === lastQuestion ? question : undefined} className="max-w-[80%] self-end rounded-[12px] rounded-br-[5px] bg-panel-3 px-3 py-2 text-[13.5px] leading-[1.5] text-ink">
            {m.text}
          </div>
        ) : (
          <div key={m.id} className={cn("text-[13.5px] leading-[1.65]", m.system ? "text-muted" : "text-ink-2")}>
            {m.text ? <RichText text={m.text} shown={m.shown} /> : <span className="text-muted">Reading the twin…</span>}
            {m.system ? null : <AnswerPage m={m} />}
          </div>
        ),
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* On the twin: Luna's cursor and the card on the thing she is at      */
/* ------------------------------------------------------------------ */

const GAP = 52;
const EDGE = 12;

function OnTheTwin() {
  const talk = useStage((s) => s.talk);
  const phase = useStage((s) => s.phase);
  const card = useStage(cardId);
  const own = useStage((s) => s.own);
  const reading = useTwin((s) => s.lunaTarget?.ids[0]);
  const cursor = useStage((s) => cursorId(s, reading));
  const selectedId = useTwin((s) => s.selectedId);
  const host = useRef<HTMLDivElement>(null);
  const cursorEl = useRef<HTMLDivElement>(null);
  const cardEl = useRef<HTMLDivElement>(null);

  // Picking something yourself moves the card there; picking one of Luna's stops takes her along.
  const was = useRef(selectedId);
  useEffect(() => {
    if (was.current === selectedId) return;
    was.current = selectedId;
    const s = stage();
    if (!s.talk || selectedId === s.stops[s.i]?.id) return;
    const i = s.stops.findIndex((x) => x.id === selectedId);
    if (i >= 0 && s.phase === "idle") useStage.setState({ i, own: undefined });
    else if (selectedId) useStage.setState({ own: selectedId });
    else if (s.own) useStage.setState({ own: undefined });
    else if (s.i >= 0 && twin().sim.assets[s.stops[s.i].id]) useStage.setState({ i: -1 });
  }, [selectedId]);

  // Both follow the twin every frame, straight to the DOM: the cursor glides, the card keeps up and stays clear of the HUD.
  useEffect(() => {
    if (!talk) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let then = performance.now();
    let c: [number, number] | undefined;
    let k: [number, number] | undefined;
    const ease = (from: [number, number] | undefined, to: [number, number], rate: number, dt: number): [number, number] => {
      if (!from || still) return to;
      const t = 1 - Math.exp(-rate * dt);
      return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - then) / 1000);
      then = now;
      const el = host.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const ins = hudInsets(box.width);
      const lo = [ins.left, ins.top];
      const hi = [box.width - ins.right, box.height - ins.bottom];
      const p = lunaPoint.cursor;
      if (cursorEl.current) {
        if (p) {
          // Off screen, she waits at the edge nearest to it.
          const to: [number, number] = [Math.max(EDGE, Math.min(hi[0], p[0] - box.left)), Math.max(lo[1], Math.min(hi[1], p[1] - box.top))];
          // She comes from her input the first time.
          c = ease(c ?? [(lo[0] + hi[0]) / 2, hi[1]], to, 7, dt);
          cursorEl.current.style.transform = `translate3d(${c[0].toFixed(1)}px,${c[1].toFixed(1)}px,0)`;
        }
        cursorEl.current.style.opacity = p ? "1" : "0";
      }
      const q = lunaPoint.card;
      const ce = cardEl.current;
      if (ce && q) {
        const [w, h] = [ce.offsetWidth, ce.offsetHeight];
        const x = q[0] - box.left;
        const y = q[1] - box.top;
        const right = x + GAP + w <= hi[0] || x - GAP - w < lo[0];
        const to: [number, number] = [Math.max(EDGE, Math.min(hi[0] - w, right ? x + GAP : x - GAP - w)), Math.max(lo[1], Math.min(hi[1] - h, y - 24))];
        k = ease(k, to, 14, dt);
        ce.style.transform = `translate3d(${k[0].toFixed(1)}px,${k[1].toFixed(1)}px,0)`;
        ce.style.visibility = "visible";
      } else k = undefined;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [talk]);

  return (
    <div ref={host} className="pointer-events-none absolute inset-0 z-[19] overflow-hidden">
      {talk && card && (phase === "idle" || own) ? (
        <div ref={cardEl} key={card} data-luna-thing={card} className="absolute top-0 left-0 w-[288px]" style={{ visibility: "hidden" }}>
          <ThingCard id={card} mine={!!own} />
        </div>
      ) : null}
      {talk ? (
        <div ref={cursorEl} data-luna-cursor={cursor ?? ""} aria-hidden className="absolute top-0 left-0 transition-opacity duration-200" style={{ opacity: 0 }}>
          <svg width="20" height="22" viewBox="0 0 20 22" className="text-panel drop-shadow-[0_2px_3px_color-mix(in_oklab,var(--color-ink)_28%,transparent)]">
            <path d="M2 2l15.5 7.2-6.7 2.2-3 6.6z" fill="var(--atlas-mark)" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          {/* The name tag goes left of the pointer once the card has the right. */}
          <span className={cn("absolute top-[18px] flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium whitespace-nowrap text-panel", card && phase === "idle" ? "right-[14px]" : "left-[14px]")} style={{ background: "var(--atlas-mark)" }}>
            Luna
            {phase === "reading" ? <span className="opacity-80">reading</span> : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}

const KEYS = ["vpd", "temp", "rh", "co2", "level", "battery", "ph", "ec", "ppfd", "load", "passRate", "throughput"] as const;

/** The thing itself, small: what it reads, what Luna suggests, and a line to ask about just this. */
function ThingCard({ id, mine }: { id: string; mine: boolean }) {
  const sim = useTwin((s) => s.sim);
  const role = useTwin((s) => s.role);
  const viewDays = useTwin((s) => s.viewDays);
  const mode = useViewMode();
  const approve = useTwin((s) => s.approveAlert);
  const stops = useStage((s) => s.stops);
  const i = useStage((s) => s.i);
  const [q, setQ] = useState("");
  const asset = sim.assets[id];
  const zone = ZONE_BY_ID[id as ZoneId];
  const ins = useMemo(() => insightFor(sim, asset ? { kind: "asset", id } : { kind: "zone", id: id as ZoneId }, role, clockNow()), [sim, id, role, asset]);
  const alert = sim.alerts.find((a) => a.assetId === id && a.status !== "RESOLVED");
  // The readings furthest from where they should be come first.
  const reads = asset
    ? KEYS.map((k) => asset.metrics[k])
        .filter((m): m is Metric => !!m)
        .sort((a, b) => Number(inBand(a)) - Number(inBand(b)))
        .slice(0, 3)
    : [];
  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    askLuna(t, { about: id });
    setQ("");
  };
  const close = () => {
    if (mine) return useStage.setState({ own: undefined });
    useStage.setState({ i: -1 });
  };
  const whenAt = new Date(clockNow() + viewDays * 86_400_000);
  const when = `${whenAt.toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric" })} ${whenAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  const batch = mine ? undefined : stops[i]?.batch;
  return (
    <motion.section
      role="group"
      aria-label={`Luna on ${asset?.name ?? zone?.name ?? id}`}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      className="pointer-events-auto origin-left p-3 panel"
    >
      <div className="flex items-start gap-2">
        <span className="mt-[5px] shrink-0">
          <StatusMark mark={ins.tone} size={8} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] leading-tight font-medium text-ink">{asset?.name ?? zone?.name ?? id}</div>
          <div className="mt-0.5 truncate text-[11.5px] text-muted">
            {batch ? `${batch} is here` : asset ? id : "Place"}
            {mode === "live" ? "" : ` · ${mode === "forecast" ? "forecast for" : "as it was"} ${when}`}
          </div>
        </div>
        <button type="button" onClick={close} aria-label="Close this card" className="-mt-1 -mr-1 grid size-7 shrink-0 place-items-center rounded-[8px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
          <X className="size-3.5" />
        </button>
      </div>
      {reads.length ? (
        <dl className="mt-3 grid grid-cols-3 gap-2">
          {reads.map((m) => (
            <div key={m.key} className="min-w-0">
              <dt className="truncate text-[11px] text-muted">{m.label}</dt>
              <dd className={cn("mt-0.5 truncate text-[14px] tabular", inBand(m) ? "text-ink" : deviation(m) > 0.35 ? "text-crit" : "text-warn-ink")}>
                {formatNumber(m.value, m.precision)}
                <span className="ml-0.5 text-[11px] text-muted">{m.unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {alert ? (
        <div className="mt-3 border-t border-line pt-2.5">
          <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
            <LunaMark className="h-[8px] w-[10px]" /> {alert.status === "RESOLVING" ? "Fix applied, checking it holds" : "Luna suggests"}
          </div>
          <div className="mt-1 text-[13px] leading-snug text-ink">{alert.recommendation.title}</div>
          {alert.status === "RESOLVING" ? (
            <Indeterminate className="mt-2.5" />
          ) : alert.view ? null : (
            <button type="button" onClick={() => approve(alert.id)} className="mt-2.5 flex h-8 items-center gap-1.5 rounded-[9px] bg-ink px-3 text-[12.5px] font-medium text-panel transition-opacity hover:opacity-85">
              <Check className="size-3.5" /> Approve
            </button>
          )}
        </div>
      ) : (
        <p className="mt-2.5 text-[12.5px] leading-[1.5] text-ink-2">{ins.text}</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
        className="mt-3 flex h-9 items-center gap-1 rounded-[10px] bg-panel-2 pr-1 pl-2.5 shadow-[inset_0_0_0_1px_var(--color-line)] focus-within:shadow-[inset_0_0_0_1px_var(--color-line-2)]"
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Ask about ${asset ? id : zone?.short ?? id}`} aria-label={`Ask Luna about ${asset?.name ?? zone?.name ?? id}`} className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-muted" />
        <button type="submit" aria-label="Ask" disabled={!q.trim()} className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-panel transition-opacity disabled:opacity-25">
          <ArrowUp className="size-3.5" />
        </button>
      </form>
      {!mine && stops.length > 1 ? (
        <div className="mt-2 flex items-center text-[11.5px] text-muted">
          <span className="tabular">
            {i + 1} of {stops.length}
          </span>
          <button type="button" aria-label="Previous" disabled={i <= 0} onClick={() => goTo(i - 1)} className="ml-auto grid size-7 place-items-center rounded-[8px] transition-colors enabled:hover:bg-panel-3 enabled:hover:text-ink disabled:opacity-35">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label="Next" disabled={i >= stops.length - 1} onClick={() => goTo(i + 1)} className="-mr-1 flex h-7 items-center gap-0.5 rounded-[8px] pr-1 pl-2 font-medium text-ink transition-colors enabled:hover:bg-panel-3 disabled:opacity-35">
            Next <ChevronRight className="size-4" />
          </button>
        </div>
      ) : null}
    </motion.section>
  );
}
