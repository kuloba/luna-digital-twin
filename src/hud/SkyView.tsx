import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Cherry, Cloud, CloudRain, CloudSnow, CloudSun, Sprout, Sun, Wind } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { conditionsAt, growNote, SITES, SITE_BY_ID, siteTime, siteToday, type ConditionType, type CurrentConditions, type SiteId } from "@/sim/sites";
import { twin, useTwin } from "@/sim/store";
import { GROUND_M, GROUND_PX, paintGround } from "@/sky/ground";
import { DEFAULT_SKY, SkyRenderer, type SkyParams } from "@/sky/SkyRenderer";
import { todayCards } from "./ExecView";
import { Num } from "./ui";

/**
 * Sites: the 1,000 ft view. Every site the user can reach is a card in the
 * middle of the screen over a live twin of the weather. From high up you see
 * a generic sea of cloud; hover a card and the sky becomes that site's sky,
 * its cloud, rain or snow, and on a clear day its ground. Click a card and the
 * camera drops through that weather onto the campus's Today view (Kent, the
 * live 3D twin) or a site summary (the others).
 */

type Phase = "overview" | "descending" | "remote" | "rising";
/** Lets the top bar's altitude switch fly the same descent a card click does. */
export const skyCommands: { descend?: (id: SiteId) => void } = {};
export const useSkyUi = create<{ phase: Phase; site?: SiteId; set: (p: Partial<{ phase: Phase; site?: SiteId }>) => void }>((set) => ({ phase: "overview", set: (p) => set(p) }));

/** Where the drop ends: low enough that the campus fills the screen as the 3D takes over. */
const H_LAND = 0.15;
const H_REMOTE = 0.22;
const H_HOVER = 1.15;
const DESCENT_S = 2.15;
/** When, in the descent, the 3D twin starts its own drop under the fading sky. */
const HANDOFF_S = 1.4;

const OVERVIEW: Partial<SkyParams> = { h: DEFAULT_SKY.h, deck: 1, cover: 0.42, dark: 0.04, rain: 0, snow: 0, haze: 0.18, windX: 5, windY: 2, camX: 0, camY: 0, white: 0 };

/** A Weather API reading as sky parameters. */
function skyFor(c: CurrentConditions): Partial<SkyParams> {
  const cover = c.cloudCover / 100;
  const ptype = c.precipitation.probability.type;
  const wet = c.precipitation.qpf.quantity;
  const from = (c.wind.direction.degrees * Math.PI) / 180;
  const v = c.wind.speed.value;
  return {
    cover,
    dark: Math.min(1, Math.max(0, (cover - 0.45) * 1.7)) * (ptype === "NONE" ? 0.7 : 1),
    rain: ptype === "RAIN" ? Math.min(1, 0.45 + wet) : 0,
    snow: ptype === "SNOW" ? Math.min(1, 0.55 + wet) : 0,
    haze: Math.min(0.9, Math.max(0, 1 - c.visibility.distance / 16)) * 0.8,
    // The ground is drawn looking south, so the screen's x and y run west and south.
    windX: -Math.sin(from) * v,
    windY: -Math.cos(from) * v,
    deck: 0,
    h: H_HOVER,
  };
}

const ICONS: Record<ConditionType, typeof Sun> = {
  CLEAR: Sun,
  MOSTLY_CLEAR: Sun,
  PARTLY_CLOUDY: CloudSun,
  MOSTLY_CLOUDY: Cloud,
  CLOUDY: Cloud,
  LIGHT_RAIN: CloudRain,
  RAIN: CloudRain,
  LIGHT_SNOW: CloudSnow,
  SNOW: CloudSnow,
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** The camera's offset over the ground so the landed campus sits where Today frames it (left of the decisions column). */
function landingOffset(h: number) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const right = (W >= 1440 ? 400 : 380) + 32;
  return ((right - 40) / 2 / H) * h * 0.9;
}

export function SkyView() {
  const sky = useTwin((s) => s.sky);
  const theme = useTwin((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<SkyRenderer | undefined>(undefined);
  const [shown, setShown] = useState(sky);
  const [opacity, setOpacity] = useState(sky ? 1 : 0);
  const [thumbs, setThumbs] = useState<Partial<Record<SiteId, string>>>({});
  const [hover, setHover] = useState<SiteId>();
  const { phase, site, set: setUi } = useSkyUi();
  const leaveTimer = useRef<number | undefined>(undefined);

  // One renderer for the life of the app; it only runs while the view is up.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let r: SkyRenderer;
    try {
      r = new SkyRenderer(el);
    } catch (err) {
      console.error("Sky view unavailable:", err);
      return;
    }
    renderer.current = r;
    Object.assign(window as object, { __sky: r });
    let alive = true;
    // Paint the three grounds a beat after load, one per idle slice, so the twin's first frames aren't held up.
    (async () => {
      await new Promise((res) => window.setTimeout(res, twin().sky ? 0 : 1500));
      for (const s of SITES) {
        if (!alive) return;
        const c = await paintGround(s.id);
        if (!alive) return;
        r.addGround(s.id, c);
        setThumbs((t) => ({ ...t, [s.id]: thumb(c) }));
        await new Promise((res) => window.setTimeout(res, 30));
      }
    })();
    return () => {
      alive = false;
      r.dispose();
      renderer.current = undefined;
    };
  }, []);

  useEffect(() => renderer.current?.set({ night: theme === "dark" ? 1 : 0 }, { immediate: !shown }), [theme, shown]);

  // Rising from the twin: start low over the campus and climb back to the cloud sea.
  useEffect(() => {
    const r = renderer.current;
    if (sky && !shown) {
      setShown(true);
      setUi({ phase: "rising", site: undefined });
      setHover(undefined);
      if (r) {
        r.onFrame = undefined;
        r.set({ ...skyFor(conditionsAt("KENT")), h: H_LAND, camX: landingOffset(H_LAND), white: 0 }, { immediate: true });
        r.showGround("KENT");
        r.tau = 0.9;
        r.start();
        requestAnimationFrame(() => r.set({ ...OVERVIEW }));
      }
      requestAnimationFrame(() => setOpacity(1));
      const t1 = window.setTimeout(() => twin().setSkyOpaque(true), 450);
      const t2 = window.setTimeout(() => setUi({ phase: "overview" }), 650);
      return () => (window.clearTimeout(t1), window.clearTimeout(t2));
    }
    if (sky && shown && r) {
      r.start();
      twin().setSkyOpaque(true);
    }
    // Left some other way than the descent (the altitude switch, the tour): fade out where we are.
    if (!sky && shown && useSkyUi.getState().phase !== "descending") {
      setOpacity(0);
      const t = window.setTimeout(() => {
        r?.stop();
        setShown(false);
        setUi({ phase: "overview", site: undefined });
        setHover(undefined);
      }, 700);
      return () => window.clearTimeout(t);
    }
  }, [sky]);

  // Hovering a card brings that site's weather (and ground) into the sky; leaving drifts back up to the cloud sea.
  useEffect(() => {
    const r = renderer.current;
    if (!r || phase !== "overview") return;
    r.tau = 0.75;
    if (hover) {
      r.set(skyFor(conditionsAt(hover)));
      r.showGround(hover);
    } else r.set(OVERVIEW);
  }, [hover, phase]);

  // The weather keeps breathing while a site is in view.
  useEffect(() => {
    const id = phase === "remote" ? site : hover;
    if (!id) return;
    const t = window.setInterval(() => renderer.current?.set({ ...skyFor(conditionsAt(id)), h: renderer.current.target.h, deck: 0 }), 5000);
    return () => window.clearInterval(t);
  }, [hover, site, phase]);

  const enter = (id: SiteId) => {
    window.clearTimeout(leaveTimer.current);
    setHover(id);
  };
  const leave = () => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setHover(undefined), 260);
  };

  skyCommands.descend = (id: SiteId) => descend(id);
  const descend = (id: SiteId) => {
    const r = renderer.current;
    const live = SITE_BY_ID[id].live;
    setUi({ phase: "descending", site: id });
    setHover(id);
    if (!r) {
      if (live) finishLive();
      else setUi({ phase: "remote", site: id });
      return;
    }
    // Warm the 3D twin for a few frames under the still-opaque sky, so its first-frame cost lands on the
    // click, high above the clouds, and not mid-fall at the handoff. Then pause it again until the handoff.
    if (live) {
      twin().setSkyOpaque(false);
      window.setTimeout(() => {
        if (useSkyUi.getState().phase === "descending") twin().setSkyOpaque(true);
      }, 200);
    }
    r.set(skyFor(conditionsAt(id)));
    r.showGround(id);
    r.tau = 0.35;
    const h0 = r.cur.h;
    const hEnd = live ? H_LAND : H_REMOTE;
    const camEnd = live ? landingOffset(hEnd) : 0;
    let e = 0;
    let handed = false;
    r.onFrame = (dt) => {
      e += dt;
      const k = ease(Math.min(1, e / DESCENT_S));
      // Height falls on a log scale, so each cloud layer takes about the same time to pass.
      const h = Math.exp(Math.log(h0) + (Math.log(hEnd) - Math.log(h0)) * k);
      r.set({ h, camX: camEnd * k, deck: 0 }, { immediate: true });
      if (live && !handed && e >= HANDOFF_S) {
        handed = true;
        finishLive();
      }
      if (e >= DESCENT_S) {
        r.onFrame = undefined;
        if (!live) setUi({ phase: "remote", site: id });
      }
    };
  };

  /** Hand over to the 3D: Today starts its own drop under the sky, and the sky fades out over it. */
  const finishLive = () => {
    twin().setSkyOpaque(false);
    twin().arriveFromSky();
    setOpacity(0);
    window.setTimeout(() => {
      renderer.current?.stop();
      if (renderer.current) renderer.current.onFrame = undefined;
      setShown(false);
      setUi({ phase: "overview", site: undefined });
      setHover(undefined);
    }, 750);
  };

  const backUp = () => {
    const r = renderer.current;
    setUi({ phase: "overview", site: undefined });
    setHover(undefined);
    if (r) {
      r.tau = 0.9;
      r.set(OVERVIEW);
    }
  };

  // Esc from a site summary goes back up.
  useEffect(() => {
    if (phase !== "remote") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      backUp();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [phase]);

  const cardsUp = sky && phase === "overview";
  return (
    <div
      aria-hidden={!shown || undefined}
      className={cn("absolute inset-0 z-[8]", shown ? "pointer-events-auto" : "pointer-events-none invisible")}
      style={{ opacity, transition: `opacity ${opacity ? 380 : 700}ms ease` }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <AnimatePresence>{cardsUp ? <SiteCards key="cards" thumbs={thumbs} hover={hover} onEnter={enter} onLeave={leave} onPick={descend} /> : null}</AnimatePresence>
      <AnimatePresence>{phase === "remote" && site ? <RemoteSite key={site} id={site} onBack={backUp} /> : null}</AnimatePresence>
      <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 text-center font-mono text-[9.5px] whitespace-nowrap text-ink/60">
        Weather simulated in the shape of the Google Maps Platform Weather API · Kent ground © OpenStreetMap contributors
      </div>
    </div>
  );
}

/** A small aerial crop around the site for its card. */
function thumb(c: HTMLCanvasElement) {
  const t = document.createElement("canvas");
  t.width = 240;
  t.height = 180;
  const side = (260 / GROUND_M) * GROUND_PX;
  t.getContext("2d")!.drawImage(c, GROUND_PX / 2 - side / 2, GROUND_PX / 2 - (side * 0.75) / 2, side, side * 0.75, 0, 0, 240, 180);
  return t.toDataURL("image/jpeg", 0.82);
}

/* ------------------------------------------------------------------ */
/* The cards                                                            */
/* ------------------------------------------------------------------ */

function useNow(ms = 5000) {
  const [now, setNow] = useState(clockNow);
  useEffect(() => {
    const t = window.setInterval(() => setNow(clockNow()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

function SiteCards({ thumbs, hover, onEnter, onLeave, onPick }: { thumbs: Partial<Record<SiteId, string>>; hover?: SiteId; onEnter: (id: SiteId) => void; onLeave: () => void; onPick: (id: SiteId) => void }) {
  const operator = useTwin((s) => s.operator);
  // The sim ticks every second; the cards only need a fresh read every few seconds. Re-rendering frosted glass
  // once a second cost Safari a visible hitch, so read a snapshot on the card clock instead of subscribing.
  const now = useNow();
  const days = useMemo(() => {
    const live = useTwin.getState().live;
    const kentWaiting = todayCards(live).filter((c) => c.current < 3).length;
    return SITES.map((s) => siteToday(s.id, live, s.id === "KENT" ? kentWaiting : 0));
  }, [now]);
  const total = days.reduce((n, d) => n + d.decisions, 0);
  const date = new Date(now);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }} className="absolute inset-x-0 top-14 bottom-8 flex flex-col items-center justify-center gap-7 overflow-y-auto px-6 py-6">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }} className="text-center">
        <div className="text-[11px] font-medium tracking-[0.12em] text-ink-2 uppercase [text-shadow:0_1px_8px_rgb(255_255_255/0.5)]">
          {date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · {SITES.length} sites
        </div>
        <h1 className="mt-2 font-display text-[34px] leading-[1.1] font-light tracking-[-0.03em] text-ink min-[1440px]:text-[40px]">
          Good morning, {operator.split(" ")[0]}. <span className="text-ink-2">{total ? `${total} decisions are waiting across your sites.` : "Nothing is waiting for you."}</span>
        </h1>
      </motion.div>
      <div className="flex flex-wrap items-stretch justify-center gap-4" onPointerLeave={onLeave}>
        {SITES.map((s, i) => (
          <SiteCard key={s.id} id={s.id} i={i} today={days[i]} thumb={thumbs[s.id]} active={hover === s.id} dim={!!hover && hover !== s.id} now={now} onEnter={() => onEnter(s.id)} onPick={() => onPick(s.id)} />
        ))}
      </div>
    </motion.div>
  );
}

function SiteCard({ id, i, today, thumb, active, dim, now, onEnter, onPick }: { id: SiteId; i: number; today: ReturnType<typeof siteToday>; thumb?: string; active: boolean; dim: boolean; now: number; onEnter: () => void; onPick: () => void }) {
  const s = SITE_BY_ID[id];
  const wx = conditionsAt(id, now);
  const Icon = ICONS[wx.weatherCondition.type];
  const note = growNote(wx);
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 18, scale: 0.98 }}
      animate={{ opacity: dim ? 0.82 : 1, y: active ? -4 : 0, scale: 1 }}
      exit={{ opacity: 0, y: 30, scale: 1.04, transition: { duration: 0.32, delay: i * 0.03 } }}
      transition={{ duration: 0.45, delay: 0.15 + i * 0.07, ease: [0.2, 0.8, 0.2, 1], opacity: { duration: 0.25 } }}
      onPointerEnter={onEnter}
      onFocus={onEnter}
      onClick={onPick}
      aria-label={`${s.name}: ${today.headline}, ${today.decisions} decisions. Open`}
      className={cn("relative flex w-[316px] flex-col overflow-hidden text-left panel outline-none focus-visible:ring-2 focus-visible:ring-select", active && "shadow-[0_0_0_1px_rgb(255_255_255/0.7),0_30px_80px_-24px_rgb(15_27_42/0.45)]")}
    >
      <div className="flex items-start gap-3 p-4 pb-0">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16.5px] leading-tight font-medium tracking-[-0.01em] text-ink">{s.name}</div>
          <div className="mt-1 text-[11.5px] text-muted">
            {s.region} · {siteTime(id, now)}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-faint">{s.crop}</div>
        </div>
        <div className="relative h-[54px] w-[72px] shrink-0 overflow-hidden rounded-[8px] bg-panel-3 ring-1 ring-line">
          {thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : null}
          {s.live ? <span className="absolute top-1 left-1 rounded-[4px] bg-black/45 px-1 py-px font-mono text-[8.5px] font-medium tracking-[0.06em] text-white uppercase">Live 3D</span> : null}
        </div>
      </div>

      <div className="flex items-baseline gap-1 px-4 pt-3">
        <Num value={today.pace * 100} digits={0} className="text-[54px] leading-none font-light tracking-[-0.045em] text-ink" />
        <span className="text-[15px] font-light text-muted">%</span>
        <span className="ml-2 text-[12px] leading-tight text-muted">
          of plan pace
          <br />
          <span className={cn("font-medium", today.pace >= 0.97 ? "text-ok-ink" : "text-warn-ink")}>{today.headline}</span>
        </span>
      </div>
      <PaceGauge pace={today.pace} />

      <div className="grid grid-cols-3 gap-2 px-4 pt-2.5">
        {today.kpis.map((k) => (
          <div key={k.label} className="min-w-0">
            <div className="truncate text-[10.5px] text-faint">{k.label}</div>
            <div className="mt-0.5 flex items-baseline gap-0.5">
              <span className="text-[16px] leading-none font-normal tracking-[-0.02em] text-ink tabular">{formatNumber(k.value, k.digits)}</span>
              <span className="text-[10.5px] text-muted">{k.unit}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="mx-4 mt-3.5 flex items-center gap-2 border-t border-line pt-3 text-[12px] text-ink-2">
        <Icon className="size-4 shrink-0 text-muted" strokeWidth={1.7} />
        <span className="font-medium">{Math.round(wx.temperature.degrees)}°C</span>
        <span className="truncate text-muted">{wx.weatherCondition.description.text}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-[11px] text-muted">
          <Wind className="size-3" /> {wx.wind.direction.cardinal} {wx.wind.speed.value} km/h
        </span>
      </div>
      <div className="mx-4 mt-1 truncate text-[11px] text-faint">{note.text}</div>

      <div className="mt-3.5 flex items-center gap-2 border-t border-line px-4 py-3">
        <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10.5px] font-semibold", today.decisions ? "bg-solid text-on-solid" : "bg-panel-3 text-muted")}>{today.decisions}</span>
        <span className="text-[12px] font-medium text-ink">{today.decisions === 1 ? "decision" : "decisions"} today</span>
        <span className={cn("ml-auto flex items-center gap-1 text-[11.5px] font-medium transition-colors", active ? "text-ink" : "text-muted")}>
          {s.live ? "Open Today" : "Open summary"} <ArrowRight className={cn("size-3.5 transition-transform", active && "translate-x-0.5")} />
        </span>
      </div>
    </motion.button>
  );
}

/** Plan pace as a dial of ticks, like a speedometer seen edge-on: seedling at nought, fruit at 120 %, a mark at plan. */
function PaceGauge({ pace }: { pace: number }) {
  const N = 44;
  const W = 272;
  const cx = W / 2;
  const R = 230;
  const cy = R + 14;
  const a0 = -0.56;
  const a1 = 0.56;
  const f = Math.min(1, Math.max(0, pace / 1.2));
  const plan = 1 / 1.2;
  const at = (u: number, r: number) => {
    const a = a0 + (a1 - a0) * u;
    return [cx + Math.sin(a) * r, cy - Math.cos(a) * r] as const;
  };
  const [px, py] = at(plan, R + 7);
  const [mx, my] = at(f, R - 22);
  return (
    <div className="relative mx-4 mt-2 h-[58px]">
      <svg viewBox={`0 0 ${W} 58`} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {Array.from({ length: N + 1 }, (_, i) => {
          const u = i / N;
          const on = u <= f + 1e-6;
          const major = i % 4 === 0;
          const [x0, y0] = at(u, R);
          const [x1, y1] = at(u, R - (major ? 15 : 10));
          return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} strokeWidth={major ? 1.3 : 1} strokeLinecap="round" className={on ? "stroke-ink" : "stroke-faint/45"} />;
        })}
        <circle cx={px} cy={py} r={2.2} className="fill-ink" />
        <text x={px} y={py - 5} textAnchor="middle" className="fill-muted text-[8.5px] font-medium tracking-[0.06em] uppercase">plan</text>
        <circle cx={mx} cy={my} r={3} className="fill-luna" />
      </svg>
      <Sprout className="absolute bottom-0 left-0 size-3.5 text-muted" strokeWidth={1.7} />
      <Cherry className="absolute right-0 bottom-0 size-3.5 text-muted" strokeWidth={1.7} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* A remote site, landed                                                */
/* ------------------------------------------------------------------ */

function RemoteSite({ id, onBack }: { id: SiteId; onBack: () => void }) {
  const s = SITE_BY_ID[id];
  const live = useTwin((st) => st.live);
  const now = useNow();
  const today = siteToday(id, live, 0);
  const wx = conditionsAt(id, now);
  const Icon = ICONS[wx.weatherCondition.type];
  return (
    <motion.div initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }} className="absolute top-[76px] left-5 w-[380px] p-5 panel">
      <button type="button" onClick={onBack} className="-ml-1 flex items-center gap-1 rounded-[6px] px-1 py-0.5 text-[11.5px] font-medium text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> All sites
      </button>
      <div className="mt-2 text-[10.5px] font-medium tracking-[0.08em] text-faint uppercase">
        {s.region} · {siteTime(id, now)} · site summary
      </div>
      <h2 className="mt-1 font-display text-[28px] leading-[1.1] font-light tracking-[-0.025em] text-ink">{s.name}</h2>
      <p className="mt-1.5 text-[13px] text-muted">
        <span className={cn("font-medium", today.pace >= 0.97 ? "text-ok-ink" : "text-warn-ink")}>{today.headline}</span> · {today.decisions} {today.decisions === 1 ? "decision" : "decisions"} today · {s.area}
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {today.kpis.map((k) => (
          <div key={k.label} className="rounded-[8px] bg-panel-2 px-3 py-2.5">
            <div className="truncate text-[10.5px] text-muted">{k.label}</div>
            <div className="mt-1 flex items-baseline gap-0.5">
              <span className="text-[20px] leading-none font-light tracking-[-0.03em] text-ink tabular">{formatNumber(k.value, k.digits)}</span>
              <span className="text-[10.5px] text-muted">{k.unit}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-[8px] bg-panel-2 px-3 py-2.5 text-[12px] text-ink-2">
        <Icon className="size-4 text-muted" strokeWidth={1.7} />
        <span className="font-medium">{Math.round(wx.temperature.degrees)}°C</span>
        <span className="text-muted">{wx.weatherCondition.description.text} · {wx.relativeHumidity} % RH · {wx.cloudCover} % cloud</span>
      </div>
      <div className="mt-4 text-[10.5px] font-medium tracking-[0.08em] text-faint uppercase">Zones</div>
      <div className="mt-1.5 flex flex-col">
        {s.zones.map((z) => (
          <div key={z.id} className="flex items-center gap-2 border-b border-line py-2 last:border-b-0">
            <span className="size-1.5 rounded-full bg-ok" />
            <span className="text-[12.5px] font-medium text-ink">{z.short}</span>
            <span className="ml-auto truncate text-[11px] text-muted">{z.name}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11.5px] leading-[1.5] text-muted">Summary from this site's edge node. Its full 3D twin isn't part of this demo, which models Kent live.</p>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onBack} className="h-8 rounded-[7px] bg-solid px-3 text-[12px] font-medium text-on-solid hover:bg-solid-hover">
          Back to all sites
        </button>
      </div>
    </motion.div>
  );
}
