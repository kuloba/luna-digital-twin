import { stage } from "./luna-stage";
import { revealTwin } from "@/studio/state";
import { AnimatePresence, motion } from "motion/react";
import { Undo2, X, Zap } from "lucide-react";
import { useEffect } from "react";
import { clockNow } from "@/lib/clock";
import { twin, useTwin } from "@/sim/store";
import { cameraNav } from "@/scene/navigation";
import { clockHHMM, triggerLabel, useViews, type SavedView } from "@/sim/views";

/**
 * Runs the user's view triggers (an alert opening, a time of day, going into a
 * place, opening LUNA), the ⇧1–9 shortcuts, and the small note that says which
 * view came on, why, and what it could not bring back. Undo puts the console
 * back as it was.
 */
const COOLDOWN = 45_000;
/** Moves the view itself causes (the camera settling into a place) don't count as the user going there. */
const SETTLE = 4000;

export function ViewTriggers() {
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __views: useViews, __nav: cameraNav, __twin: useTwin });
    const fired = new Map<string, number>();
    const firedDay = new Map<string, string>();
    let appliedAt = 0;
    const views = () => useViews.getState().views;
    const fire = (v: SavedView) => {
      const now = Date.now();
      const st = twin();
      if (st.tour.active || st.searchOpen || stage().talk || useViews.getState().open) return;
      if (now - (fired.get(v.id) ?? 0) < COOLDOWN) return;
      fired.set(v.id, now);
      appliedAt = now;
      useViews.getState().apply(v.id, v.trigger ? triggerLabel(v.trigger) : undefined);
    };
    // Manual jumps count as moves the user didn't make by walking there, too.
    const unViews = useViews.subscribe((s, p) => {
      if (s.last && s.last !== p.last) appliedAt = s.last.at;
    });

    // Alerts: a new one opening, matching severity and place.
    const seen = new Set(twin().live.alerts.map((a) => a.id));
    const mountedAt = clockNow();
    const unTwin = useTwin.subscribe((s, p) => {
      if (s.live.alerts !== p.live.alerts) {
        for (const a of s.live.alerts) {
          if (seen.has(a.id)) continue;
          seen.add(a.id);
          if (a.status !== "OPEN" || a.createdAt < mountedAt) continue;
          const v = views().find((x) => x.trigger?.kind === "alert" && (x.trigger.severity === "ANY" || x.trigger.severity === a.severity) && (x.trigger.zone === "ANY" || x.trigger.zone === a.zoneId));
          if (v) fire(v);
        }
      }
      // Places: the user went into one.
      if (s.focus !== p.focus && s.focus !== "SITE" && Date.now() - appliedAt > SETTLE) {
        const v = views().find((x) => x.trigger?.kind === "place" && x.trigger.zone === s.focus);
        if (v && useViews.getState().activeId !== v.id) fire(v);
      }
    });

    // Time of day, on the twin's clock.
    const clock = window.setInterval(() => {
      const hhmm = clockHHMM();
      const day = new Date(clockNow()).toDateString();
      for (const v of views()) {
        if (v.trigger?.kind !== "time" || v.trigger.at !== hhmm || firedDay.get(v.id) === day) continue;
        firedDay.set(v.id, day);
        fire(v);
        break;
      }
    }, 5000);

    // Opening LUNA: once the twin has drawn.
    let opened = false;
    const unReady = useTwin.subscribe((s) => {
      if (opened || !s.sceneReady) return;
      opened = true;
      const v = views().find((x) => x.trigger?.kind === "open");
      if (v) window.setTimeout(() => fire(v), 600);
    });

    // ⇧1–9: jump to a view.
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const m = /^Digit([1-9])$/.exec(e.code);
      if (!m) return;
      const v = views()[Number(m[1]) - 1];
      if (!v) return;
      e.preventDefault();
      revealTwin();
      useViews.getState().apply(v.id);
    };
    window.addEventListener("keydown", onKey);

    return () => {
      unViews();
      unTwin();
      unReady();
      window.clearInterval(clock);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return <ViewToast />;
}

function ViewToast() {
  const last = useViews((s) => s.last);
  const undo = useViews((s) => s.undo);
  const dismiss = useViews((s) => s.dismiss);
  useEffect(() => {
    if (!last) return;
    const t = window.setTimeout(dismiss, last.missing.length ? 9000 : last.by ? 8000 : 4500);
    return () => window.clearTimeout(t);
  }, [last, dismiss]);
  return (
    <div className="pointer-events-none absolute top-[68px] left-1/2 z-40 -translate-x-1/2">
      <AnimatePresence>
        {last ? (
          <motion.div
            key={last.at}
            data-hud
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="panel pointer-events-auto flex max-w-[460px] items-start gap-3 py-2.5 pr-2 pl-3"
          >
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-select text-white">{last.by ? <Zap className="size-3 fill-current" /> : <span className="size-1.5 rounded-full bg-white" />}</span>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[12.5px] text-ink">
                <span className="font-medium">{last.view.name}</span>
                {last.by ? <span className="text-muted"> · {last.by}</span> : null}
              </span>
              {last.missing.length ? (
                <span className="mt-0.5 text-[11.5px] leading-[1.4] text-warn-ink">
                  {last.missing.join(", ")} {last.missing.length === 1 ? "is" : "are"} no longer here, so the view shows the place around it.
                </span>
              ) : null}
            </div>
            <button type="button" onClick={undo} className="flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:text-ink">
              <Undo2 className="size-3" />
              Undo
            </button>
            <button type="button" onClick={dismiss} aria-label="Dismiss" className="grid size-6 shrink-0 place-items-center rounded-full text-muted hover:text-ink">
              <X className="size-3.5" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
