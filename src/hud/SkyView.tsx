import { AnimatePresence, motion, type MotionValue, useMotionValue, useTransform } from "motion/react";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Cloud, CloudRain, CloudSnow, CloudSun, Sun } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { conditionsAt, demoWeather, forecastAt, hasLiveWeather, refreshLiveWeather, SITES, SITE_BY_ID, siteTime, siteToday, type ConditionType, type SiteId, type SiteToday } from "@/sim/sites";
import { twin, useTwin } from "@/sim/store";
import { skyBridge } from "@/sky/bridge";
import { MAP_CREDITS } from "@/sky/map-style";
import { cubicBezier, OVERVIEW_ZOOM, SiteMap } from "@/sky/SiteMap";
import { historyTimes, weatherField, type WeatherField } from "@/sky/weather-field";
import { todayCards } from "./ExecView";
import { Eyebrow, Num, StatusMark } from "./ui";
import { useWx, WeatherControl, wxAmount } from "./WeatherControl";

/**
 * Sites: every site the user can reach, one at a time, over one real map. The map is the territory (OpenStreetMap
 * cartography in the twin's own palette, with shaded relief) and the weather drawn on it as data: the cloud the
 * GOES satellite sees and the rain the radar sees, contoured into bands. Switch sites and the map flies to that
 * one; open Kent and it zooms straight down onto the campus, which by then is the twin's own top-down picture,
 * south up at Today's scale, so the hand-over to Today is the same picture. Open another site and it comes down
 * over that site's ground to its summary.
 */

type Phase = "overview" | "descending" | "remote" | "rising";
/** Lets the top bar's altitude switch fly the same descent a card click does. */
export const skyCommands: {
  descend?: (id: SiteId) => void;
  /** Scripted checks: stop on the descent's last frame, before the twin takes over. */
  holdLanding?: boolean;
  finish?: () => void;
  /** Scripted checks: slow the dive and the climb down by this factor, to film them frame by frame. */
  slow?: number;
} = {};
const slow = () => skyCommands.slow ?? 1;
export const useSkyUi = create<{ phase: Phase; site?: SiteId; set: (p: Partial<{ phase: Phase; site?: SiteId }>) => void }>((set) => ({ phase: "overview", set: (p) => set(p) }));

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

/** Seconds for the drop from a site's overview to Today's plan view, and for the climb back. */
const DESCENT_S = 3.8;
const RISE_S = 3.2;
/** Seconds to fly from one site to the next. */
const SWITCH_S = 2.6;
/**
 * The dive's easing: it leaves the overview at once (the cards answer the click), covers the long way down
 * quickly, and spends its last couple of seconds settling over the campus, which is already there.
 */
const DIVE_EASE = cubicBezier(0.45, 0, 0.2, 1);

/**
 * The camera, as the site cards feel it: how far it has come down below the overview (zoom levels) and how far
 * the map has turned (degrees, screen-clockwise). The cards hang in the air between the camera and the ground,
 * so as the camera drops through them they spread out past the edges of the frame, faster than the ground
 * grows, and turn partway with the map (all the way reads as dizzy).
 */
export interface CardCamera {
  dz: MotionValue<number>;
  turn: MotionValue<number>;
}

/** The observed weather on the map: the latest field, and past ones for the weather control's history. */
let LIVE: WeatherField | undefined;
const HIST = new Map<string, WeatherField>();

/** Whether what falls at a point is snow: the reading of the nearest site within 500 km. */
function snowAt(lon: number, lat: number) {
  let best: SiteId | undefined;
  let bd = 500 * 500;
  for (const s of SITES) {
    const dx = (lon - s.lon) * 111 * Math.cos((lat * Math.PI) / 180);
    const dy = (lat - s.lat) * 111;
    const d = dx * dx + dy * dy;
    if (d < bd) {
      bd = d;
      best = s.id;
    }
  }
  return !!best && conditionsAt(best).temperature.degrees <= 1;
}

/** Today's plan view: where it centres and its metres per pixel. */
const landing = () => skyBridge.landing?.() ?? { cx: 0, cz: -2, mPerPx: 0.13 };

const amounts = (w = useWx.getState()) => ({ clouds: wxAmount("clouds", w), radar: wxAmount("radar", w), relief: wxAmount("relief", w) });

const nextFrames = (n: number) => new Promise<void>((res) => {
  const f = (k: number) => (k <= 0 ? res() : requestAnimationFrame(() => f(k - 1)));
  f(n);
});

export function SkyView() {
  const sky = useTwin((s) => s.sky);
  const theme = useTwin((s) => s.theme);
  const skin = useTwin((s) => s.skin);
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<SiteMap | undefined>(undefined);
  const [shown, setShown] = useState(sky);
  const [opacity, setOpacity] = useState(sky ? 1 : 0);
  /** The site in focus (undefined is Kent). */
  const [hover, setHover] = useState<SiteId>();
  const { phase, site, set: setUi } = useSkyUi();
  const snap = useRef({ at: -1e9, theme: "" });
  /** A descent or a climb is flying; the focus doesn't move the camera meanwhile. */
  const busy = useRef(false);
  const [liveWx, setLiveWx] = useState(false);
  const [obsAt, setObsAt] = useState<string>();
  const [radarAt, setRadarAt] = useState<string>();
  const wxAt = useWx((w) => w.at);
  const wxPlaying = useWx((w) => w.playing);
  // History steps are fixed while the view is up, so the slider doesn't slide under the pointer.
  const [steps, setSteps] = useState(() => historyTimes());
  const [histLoading, setHistLoading] = useState<number>();
  const histAt = useRef<string | undefined>(undefined);
  const camDz = useMotionValue(0);
  const camTurn = useMotionValue(0);

  /**
   * Have the twin photograph itself for Kent's campus on the map. If the map covers the twin, the twin draws a
   * few frames under it first (its scenery settles in its frame loop), then goes back to sleep.
   */
  const refreshTwin = async (force = false) => {
    if (!mapRef.current) return;
    for (let i = 0; i < 30 && !skyBridge.snapshot; i++) await new Promise((res) => setTimeout(res, 200));
    if (!skyBridge.snapshot) return;
    const th = `${twin().theme}/${twin().skin}`;
    if (!force && snap.current.theme === th && performance.now() - snap.current.at < 90_000) return;
    const covered = twin().sky && twin().skyOpaque;
    if (covered) {
      twin().setSkyOpaque(false);
      await nextFrames(6);
    }
    try {
      const s = await skyBridge.snapshot();
      if (s && mapRef.current) {
        mapRef.current.setTwin(s);
        snap.current = { at: performance.now(), theme: s.theme };
      }
    } catch (err) {
      console.error("Twin snapshot failed:", err);
    } finally {
      if (covered && twin().sky && useSkyUi.getState().phase !== "descending") twin().setSkyOpaque(true);
    }
  };

  /** Live readings for the cards, and the satellite and radar for the map. */
  const loadWeather = async (signal: AbortSignal) => {
    void refreshLiveWeather().then(setLiveWx);
    try {
      const f = await weatherField(signal, undefined, snowAt);
      LIVE = f;
      if (!histAt.current) mapRef.current?.setWeather(f);
      setObsAt(f.cloudsAt);
      setRadarAt(f.radarAt);
    } catch (err) {
      if (!signal.aborted) console.warn("Observed weather unavailable:", err);
    }
  };

  // One map for the life of the app; it only draws while something on it changes.
  useEffect(() => {
    const el = mapEl.current;
    if (!el) return;
    let m: SiteMap;
    try {
      m = new SiteMap(el, twin().theme === "dark", amounts());
    } catch (err) {
      console.error("Sites map unavailable:", err);
      return;
    }
    mapRef.current = m;
    Object.assign(window as object, { __sitesMap: m, __skyCommands: skyCommands });
    const onMove = () => {
      camDz.set(Math.max(0, m.map.getZoom() - OVERVIEW_ZOOM));
      const b = ((((m.map.getBearing() + 180) % 360) + 360) % 360) - 180;
      camTurn.set(-0.6 * b);
    };
    m.map.on("move", onMove);
    let alive = true;
    const ac = new AbortController();
    m.ready(() => {
      // A beat after load when the app opens on the twin, so the twin's first frames aren't held up.
      window.setTimeout(() => {
        if (!alive) return;
        void loadWeather(ac.signal);
        void refreshTwin(true);
      }, twin().sky ? 0 : 1500);
      // Then, quietly, the tiles the dive onto Kent will need, so the ground is drawn the moment it's in view.
      window.setTimeout(() => alive && m.prefetchDescent(landing()), 2500);
    });
    // Readings go stale; the satellite rescans every five minutes.
    const tick = window.setInterval(() => {
      if (twin().sky) void loadWeather(ac.signal);
      else void refreshLiveWeather().then(setLiveWx);
    }, 600_000);
    return () => {
      alive = false;
      ac.abort();
      window.clearInterval(tick);
      m.dispose();
      mapRef.current = undefined;
    };
  }, []);

  // Theme: the map redraws in the other palette, and the twin photographs itself again once it has remounted.
  const firstTheme = useRef(true);
  useEffect(() => {
    mapRef.current?.setTheme(theme === "dark");
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    const t = window.setTimeout(() => void refreshTwin(true), 900);
    return () => window.clearTimeout(t);
  }, [theme, skin]);

  // Rising from the twin: start on Today's plan view exactly (the twin's own picture, at its scale) and climb out.
  useEffect(() => {
    const m = mapRef.current;
    if (sky && !shown) {
      setShown(true);
      setUi({ phase: "rising", site: undefined });
      setHover(undefined);
      if (m) {
        busy.current = true;
        m.resize();
        m.setSites("KENT");
        m.jump(m.landingCam(landing()));
        void refreshTwin();
        // Let the twin's picture settle under the first frame before climbing.
        window.setTimeout(() => m.fly(m.overview("KENT"), RISE_S * 1000 * slow(), () => (busy.current = false), 1.2), 120);
      }
      requestAnimationFrame(() => setOpacity(1));
      const t1 = window.setTimeout(() => twin().setSkyOpaque(true), 450);
      const t2 = window.setTimeout(() => setUi({ phase: "overview" }), RISE_S * 1000 * 0.8);
      return () => (window.clearTimeout(t1), window.clearTimeout(t2));
    }
    if (sky && shown) twin().setSkyOpaque(true);
    // Left some other way than the descent (the altitude switch, the tour): fade out where we are.
    if (!sky && shown && useSkyUi.getState().phase !== "descending") {
      setOpacity(0);
      const t = window.setTimeout(() => {
        setShown(false);
        setUi({ phase: "overview", site: undefined });
        setHover(undefined);
        busy.current = false;
      }, 700);
      return () => window.clearTimeout(t);
    }
  }, [sky]);

  // The focused site: the map flies to it (from site to site it rises and comes back down, like a level select).
  useEffect(() => {
    const m = mapRef.current;
    if (!m || phase !== "overview" || busy.current) return;
    const id = hover ?? "KENT";
    m.setSites(id);
    m.fly(m.overview(id), SWITCH_S * 1000);
  }, [hover, phase]);

  const enter = (id: SiteId) => setHover(id);

  skyCommands.descend = (id: SiteId) => descend(id);
  const descend = (id: SiteId) => {
    const m = mapRef.current;
    const live = SITE_BY_ID[id].live;
    setUi({ phase: "descending", site: id });
    setHover(id);
    if (!m) {
      if (live) void finishLive();
      else setUi({ phase: "remote", site: id });
      return;
    }
    busy.current = true;
    m.setSites(id);
    if (live) {
      // The 3D twin stays asleep through the dive. It wakes at the hand-over, under the map's last frame,
      // which is the same picture standing still, so its first frames cost nothing anyone can see; warming
      // it at the click (as before) cost the dive's first frames 100–150 ms just as the cards set off.
      const cam = m.landingCam(landing());
      m.setLandingZoom(cam.zoom ?? 18.5);
      m.fly(cam, DESCENT_S * 1000 * slow(), () => (skyCommands.holdLanding ? (skyCommands.finish = () => void finishLive()) : void finishLive()), 1.3, DIVE_EASE);
    } else {
      m.fly(
        m.remoteCam(id),
        DESCENT_S * 850 * slow(),
        () => {
          busy.current = false;
          setUi({ phase: "remote", site: id });
        },
        1.3,
        DIVE_EASE,
      );
    }
  };

  /** Hand over to the 3D: the twin wakes in Today's plan view, which is the picture the map is showing, and the map fades off it. */
  const finishLive = async () => {
    twin().setSkyOpaque(false);
    // The twin's labels pop onto it as the map lets go (index.css, arrive-pop).
    const root = document.documentElement;
    root.setAttribute("data-arrive", "");
    window.setTimeout(() => root.removeAttribute("data-arrive"), 1800);
    twin().arriveFromSky();
    // Let the twin draw its first frames of the plan view under the map before uncovering it.
    await nextFrames(3);
    setOpacity(0);
    window.setTimeout(() => {
      setShown(false);
      setUi({ phase: "overview", site: undefined });
      setHover(undefined);
      busy.current = false;
    }, 650);
  };

  const backUp = () => {
    setUi({ phase: "overview", site: undefined });
    setHover(undefined);
    const m = mapRef.current;
    if (m) {
      busy.current = true;
      m.setSites("KENT");
      m.fly(m.overview("KENT"), SWITCH_S * 1000, () => (busy.current = false));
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

  // The weather control's layers go straight to the map's paint.
  useEffect(() => {
    const apply = (w: ReturnType<typeof useWx.getState>) => mapRef.current?.setAmounts(amounts(w));
    apply(useWx.getState());
    return useWx.subscribe(apply);
  }, []);

  // W opens and closes the weather control while the site cards are up.
  useEffect(() => {
    if (!(sky && phase === "overview")) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "w" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      useWx.getState().set({ open: !useWx.getState().open });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sky, phase]);

  // Fresh history steps each time the view comes up.
  useEffect(() => {
    if (sky) setSteps(historyTimes());
    else useWx.getState().set({ at: undefined, playing: false });
  }, [sky]);

  // History: the satellite and radar scans nearest the picked step, then the map shows them.
  useEffect(() => {
    const at = wxAt === undefined ? undefined : steps[wxAt];
    let gone = false;
    const ac = new AbortController();
    histAt.current = at;
    if (!at) {
      setHistLoading(undefined);
      if (LIVE) mapRef.current?.setWeather(LIVE);
      return;
    }
    const have = HIST.get(at);
    if (have) {
      setHistLoading(undefined);
      mapRef.current?.setWeather(have);
      return;
    }
    setHistLoading(wxAt);
    void weatherField(ac.signal, at, snowAt)
      .then((f) => {
        HIST.set(at, f);
        if (!gone && histAt.current === at) mapRef.current?.setWeather(f);
      })
      .catch(() => undefined)
      .finally(() => !gone && setHistLoading(undefined));
    return () => {
      gone = true;
      ac.abort();
    };
  }, [wxAt, steps]);

  // Play: step through the history once its frame is on screen, a beat per step, and come to rest on Live.
  useEffect(() => {
    if (!wxPlaying || histLoading !== undefined) return;
    const t = window.setTimeout(() => {
      const w = useWx.getState();
      if (!w.playing) return;
      const next = (w.at ?? steps.length) + 1;
      w.set(next >= steps.length ? { at: undefined, playing: false } : { at: next });
    }, 900);
    return () => window.clearTimeout(t);
  }, [wxPlaying, wxAt, histLoading, steps]);

  const wxSite = SITE_BY_ID[hover ?? "KENT"];

  const cardsUp = sky && phase === "overview";
  // The cards stay up through the dive (and come back during the climb) so the camera can carry them.
  const cardsShown = sky && (phase === "overview" || phase === "descending" || phase === "rising");
  return (
    <div
      aria-hidden={!shown || undefined}
      className={cn("absolute inset-0 z-[8] bg-canvas", shown ? "pointer-events-auto" : "pointer-events-none invisible")}
      style={{ opacity, transition: `opacity ${opacity ? 380 : 600}ms ease` }}
    >
      <div ref={mapEl} data-sky-canvas className="absolute inset-0 h-full w-full" />
      {/* A soft veil of the page colour behind the headline and the credits keeps them legible over the map. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          opacity: cardsUp ? 1 : 0,
          background:
            "radial-gradient(ellipse 50% 24% at 50% 23%, color-mix(in srgb, var(--color-canvas) 88%, transparent), transparent 100%), radial-gradient(ellipse 22% 10% at 50% 86%, color-mix(in srgb, var(--color-canvas) 80%, transparent), transparent 100%), linear-gradient(to top, color-mix(in srgb, var(--color-canvas) 75%, transparent), transparent 56px)",
        }}
      />
      <AnimatePresence>
        {cardsShown ? <SiteCards key="cards" focus={hover ?? (phase === "descending" ? site : undefined) ?? "KENT"} active={cardsUp} camera={{ dz: camDz, turn: camTurn }} onFocus={enter} onPick={descend} status={<SkyStatus live={liveWx} obsAt={obsAt} />} /> : null}
      </AnimatePresence>
      <AnimatePresence>{phase === "remote" && site ? <RemoteSite key={site} id={site} onBack={backUp} /> : null}</AnimatePresence>
      <AnimatePresence>
        {cardsUp ? <WeatherControl key="wx" siteName={wxSite.short} cloudsAt={obsAt} radarAt={radarAt} observed={!!obsAt} steps={steps} loading={histLoading} now={Date.now()} /> : null}
      </AnimatePresence>
      <SkyFooter live={liveWx} />
    </div>
  );
}

function weatherStatus(live: boolean, obsAt?: string) {
  const at = obsAt ? new Date(obsAt) : undefined;
  const scan = at && !Number.isNaN(at.getTime()) ? `satellite scan ${at.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}` : undefined;
  if (live || hasLiveWeather()) return scan ? `Live weather · ${scan}` : "Live weather";
  if (demoWeather()) return scan ? `Demo readings · live ${scan}` : "Demo weather: the scripted morning";
  return scan ? `Live satellite and radar · readings simulated` : "Readings simulated (live weather unavailable)";
}

/** Where the weather comes from, up under the headline where it can be read. Its layers live in the weather control. */
function SkyStatus({ live, obsAt }: { live: boolean; obsAt?: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
      <span className="flex items-center gap-1.5 rounded-full bg-panel/85 px-3 py-1 text-[12px] font-medium text-ink ring-1 ring-line-2 backdrop-blur-sm ring-inset">
        <span className={cn("size-1.5 rounded-full", live ? "bg-ok" : "bg-faint")} />
        {weatherStatus(live, obsAt)}
      </span>
    </div>
  );
}

/** The credits the map and the data require (OpenStreetMap's ODbL attribution must show wherever its data does). */
function SkyFooter({ live }: { live: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2 flex items-center justify-center px-4">
      <div className="min-w-0 text-center font-mono text-[9.5px] leading-snug text-balance text-ink/60">
        {MAP_CREDITS}
        {live ? " · Readings: Open-Meteo (CC BY 4.0)" : ""}
      </div>
    </div>
  );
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

/** Horizontal step (px) between the focused card and its neighbours, and the neighbours' scale. */
const STEP_X = 318;
const SIDE_SCALE = 0.82;

/**
 * Sites as a level selector: one site in focus at the centre, its neighbours smaller and dimmed either side.
 * Arrow keys, a swipe, a trackpad flick, the arrows or the site pills move the focus; the sky behind follows
 * the focused site. Clicking the focused card (or Enter) drops into it; clicking a neighbour brings it forward.
 */
function SiteCards({ focus, active, camera, onFocus, onPick, status }: { focus: SiteId; active: boolean; camera: CardCamera; onFocus: (id: SiteId) => void; onPick: (id: SiteId) => void; status: ReactNode }) {
  const operator = useTwin((s) => s.operator);
  // The sim ticks every second; the cards only need a fresh read every few seconds. Re-rendering frosted glass
  // once a second cost Safari a visible hitch, so read a snapshot on the card clock instead of subscribing.
  const now = useNow();
  const { days, kent } = useMemo(() => {
    const live = useTwin.getState().live;
    const cards = todayCards(live).filter((c) => c.current < 3);
    return { days: SITES.map((s) => siteToday(s.id, live, s.id === "KENT" ? cards.length : 0)), kent: cards.map((c) => c.title) };
  }, [now]);
  const total = days.reduce((n, d) => n + d.decisions, 0);
  const date = new Date(now);
  const n = SITES.length;
  const idx = Math.max(0, SITES.findIndex((s) => s.id === focus));
  const stepRef = useRef<(d: number) => void>(() => undefined);
  stepRef.current = (d: number) => onFocus(SITES[(idx + d + n) % n].id);
  const pickRef = useRef(() => onPick(focus));
  pickRef.current = () => onPick(focus);
  const activeRef = useRef(active);
  activeRef.current = active;

  // Carried by the camera. The whole layer scales about the centre of the frame (where the camera is
  // heading), a little faster than the ground grows since the cards are nearer the camera, and turns with the
  // map. Within it, the headline and the site pills (further from the centre) are pushed out a little faster
  // still, the neighbours slide off to the sides, and each lets go in turn: the chrome first, the neighbours,
  // then the card you opened, which the camera passes through last.
  const { dz, turn } = camera;
  const layerScale = useTransform(dz, (z) => 2 ** (0.95 * z));
  const fade = (a: number, b: number) => (z: number) => 1 - smooth(a, b, z);
  const chromeOpacity = useTransform(dz, fade(0.02, 0.55));
  const headY = useTransform(dz, (z) => -70 * z);
  const footY = useTransform(dz, (z) => 90 * z);
  const sideOpacity = useTransform(dz, fade(0.05, 0.8));
  const sideSpread = useTransform(dz, (z) => 1 + 0.9 * z);
  const mainOpacity = useTransform(dz, fade(0.25, 1.15));

  // ← → switch sites, Enter opens the focused one (from the site pills too; other buttons keep their own Enter).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !activeRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        stepRef.current(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.key === "Enter" && !(t && t.closest("button") && !t.closest("[role=tab]"))) {
        e.preventDefault();
        pickRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Swipe (touch or a mouse drag) and a horizontal trackpad flick.
  const drag = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);
  const swiped = useRef(false);
  const wheel = useRef({ acc: 0, at: 0 });
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    swiped.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.moved) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - d.y) * 1.5) {
      d.moved = true;
      swiped.current = true;
      stepRef.current(dx < 0 ? 1 : -1);
    }
  };
  const onPointerUp = () => {
    drag.current = undefined;
  };
  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const w = wheel.current;
    const t = performance.now();
    if (t - w.at < 550) return;
    w.acc += e.deltaX;
    if (Math.abs(w.acc) > 70) {
      stepRef.current(w.acc > 0 ? 1 : -1);
      w.acc = 0;
      w.at = t;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.3 } }}
      className={cn("absolute inset-x-0 top-14 bottom-8 flex flex-col items-center justify-center gap-6 overflow-hidden px-6 py-4", !active && "pointer-events-none")}
      // The centre of the frame (the map's centre) is 12 px above this box's own.
      style={{ scale: layerScale, rotate: turn, transformOrigin: "50% calc(50% - 12px)" }}
    >
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }} className="text-center">
        <motion.div style={{ y: headY, opacity: chromeOpacity }}>
        <Eyebrow className="text-ink-2">
          {date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · {SITES.length} sites
        </Eyebrow>
        <h1 className="mt-2 font-display text-[34px] leading-[1.1] font-light tracking-[-0.03em] text-ink min-[1440px]:text-[40px]">
          Good morning, {operator.split(" ")[0]}. <span className="text-ink-2">{total ? `${total} decisions are waiting across your sites.` : "Nothing is waiting for you."}</span>
        </h1>
        {status}
        </motion.div>
      </motion.div>

      <div
        role="listbox"
        aria-label="Sites"
        aria-activedescendant={`site-card-${focus}`}
        className="relative h-[436px] w-full max-w-[1100px] shrink-0 touch-pan-y select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onClickCapture={(e) => {
          // A swipe that ends over a card isn't a click on it.
          if (swiped.current) {
            e.stopPropagation();
            swiped.current = false;
          }
        }}
      >
        {SITES.map((s, i) => {
          let d = (((i - idx) % n) + n) % n;
          if (d > n / 2) d -= n;
          return (
            <SpreadLayer key={s.id} d={d} spread={sideSpread} opacity={d ? sideOpacity : mainOpacity}>
            <motion.div
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              initial={{ opacity: 0, x: d * STEP_X, y: 18, scale: d ? SIDE_SCALE : 1 }}
              animate={{ opacity: Math.abs(d) > 1 ? 0 : 1, x: d * STEP_X, y: 0, scale: d ? SIDE_SCALE : 1 }}
              exit={{ opacity: 0, y: 24, transition: { duration: 0.3, delay: i * 0.03 } }}
              transition={{ type: "spring", stiffness: 260, damping: 32, mass: 0.9, opacity: { duration: 0.35 } }}
              style={{ zIndex: 10 - Math.abs(d) }}
            >
              <SiteCard id={s.id} today={days[i]} titles={s.id === "KENT" ? kent : undefined} focused={d === 0} now={now} onClick={() => (d === 0 ? onPick(s.id) : onFocus(s.id))} />
            </motion.div>
            </SpreadLayer>
          );
        })}
        <CarouselArrow side="left" opacity={chromeOpacity} onClick={() => stepRef.current(-1)} label={`Previous site: ${SITES[(idx - 1 + n) % n].short}`} />
        <CarouselArrow side="right" opacity={chromeOpacity} onClick={() => stepRef.current(1)} label={`Next site: ${SITES[(idx + 1) % n].short}`} />
      </div>

      <motion.div className="flex shrink-0 flex-col items-center gap-2" style={{ y: footY, opacity: chromeOpacity }}>
        <div className="control flex items-center gap-1 p-1" role="tablist" aria-label="Choose a site">
          {SITES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === idx}
              onClick={() => onFocus(s.id)}
              className={cn("flex h-7 items-center gap-1.5 rounded-[6px] px-3 text-[12px] font-medium transition-colors", i === idx ? "bg-solid text-on-solid" : "text-ink-2 hover:bg-panel-3 hover:text-ink")}
            >
              <span className={cn("size-1.5 rounded-full", days[i].pace >= 0.97 ? "bg-ok" : "bg-warn")} />
              {s.short}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-ink-2/80">
          <Kbd>←</Kbd> <Kbd>→</Kbd> to switch · <Kbd>Enter</Kbd> to open
        </div>
      </motion.div>
    </motion.div>
  );
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A card's place in the carousel, pushed outward (and let go) as the camera comes down through the cards. */
function SpreadLayer({ d, spread, opacity, children }: { d: number; spread: MotionValue<number>; opacity: MotionValue<number>; children: ReactNode }) {
  const x = useTransform(spread, (k) => d * STEP_X * (k - 1));
  return (
    <motion.div className="pointer-events-none absolute inset-0" style={{ x, opacity, zIndex: 10 - Math.abs(d) }}>
      {children}
    </motion.div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[4px] bg-panel/80 px-1 py-px font-mono text-[10px] text-ink-2 ring-1 ring-line-2 ring-inset">{children}</kbd>;
}

function CarouselArrow({ side, opacity, onClick, label }: { side: "left" | "right"; opacity: MotionValue<number>; onClick: () => void; label: string }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <motion.button
      style={{ opacity }}
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn("control absolute top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full text-ink-2 transition-colors hover:text-ink", side === "left" ? "left-1/2 -ml-[500px]" : "left-1/2 ml-[460px]")}
    >
      <Icon className="size-5" strokeWidth={1.6} />
    </motion.button>
  );
}

/** What a remote site's edge node reports as waiting (the demo models Kent's decisions in full). */
const REMOTE_DECISIONS: Partial<Record<SiteId, string[]>> = {
  SALINAS: ["Shade screens at 30 % past noon"],
  LEAMINGTON: ["Tower 31 pump pressure low", "Snow load on the seeding house"],
};

/**
 * A site, read top to bottom in a couple of seconds: is it on plan (one big number and a bar), the three numbers
 * that matter today, what is waiting, the way in, and then, quietly at the foot, the weather there now.
 */
function SiteCard({ id, today, titles, focused, now, onClick }: { id: SiteId; today: SiteToday; titles?: string[]; focused: boolean; now: number; onClick: () => void }) {
  const s = SITE_BY_ID[id];
  const wx = conditionsAt(id, now);
  const day = forecastAt(id, now)[0];
  const ahead = today.pace >= 0.97;
  const delta = (today.pace - 1) * 100;
  // With live weather, the snow call only stands when it is actually snowing there.
  const decisions = (titles ?? (REMOTE_DECISIONS[id] ?? []).map((t) => (t.startsWith("Snow load") && wx.precipitation.probability.type !== "SNOW" ? "Lamp hours over budget this week" : t))).slice(0, 2);
  const Icon = ICONS[wx.weatherCondition.type];
  return (
    <button
      type="button"
      id={`site-card-${id}`}
      role="option"
      aria-selected={focused}
      tabIndex={focused ? 0 : -1}
      onClick={onClick}
      aria-label={focused ? `${s.name}: ${today.headline}, ${today.decisions} decisions. Open` : `Show ${s.name}`}
      className={cn(
        "group pointer-events-auto relative flex w-[360px] flex-col text-left panel outline-none transition-[opacity,box-shadow] duration-300 focus-visible:ring-2 focus-visible:ring-select",
        focused ? "ring-1 ring-white/80 dark:ring-white/20" : "cursor-pointer opacity-55 hover:opacity-80",
      )}
    >
      <div className="flex items-start gap-2.5 px-5 pt-4">
        <StatusMark mark={ahead ? "ok" : "warn"} size={9} className="mt-[6px]" title={today.headline} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] leading-tight font-semibold text-ink">{s.name}</div>
          <div className="mt-0.5 truncate text-[11.5px] text-faint">
            {s.region} · {siteTime(id, now)} · {s.crop}
          </div>
        </div>
        {s.live ? (
          <span className="mt-px shrink-0 rounded-full bg-luna-soft px-1.5 py-px font-mono text-[9.5px] text-luna-ink">LIVE 3D</span>
        ) : (
          <span className="mt-px shrink-0 rounded-full bg-panel-3 px-1.5 py-px font-mono text-[9.5px] text-muted ring-1 ring-line-2 ring-inset">EDGE</span>
        )}
      </div>

      <div className="px-5 pt-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <div className="text-[11.5px] font-medium text-muted">Harvest pace vs plan</div>
            <div className="mt-1 flex items-baseline gap-1">
              <Num value={today.pace * 100} digits={0} className="text-[52px] leading-none font-light tracking-[-0.05em] text-ink" />
              <span className="text-[15px] font-light text-muted">%</span>
            </div>
          </div>
          <div className="pb-1.5 text-right">
            <div className={cn("text-[13px] font-medium", ahead ? "text-ok-ink" : "text-warn-ink")}>{today.headline}</div>
            <div className={cn("mt-0.5 font-mono text-[11px] font-medium tabular", delta >= 0 ? "text-ok" : "text-crit")}>
              {delta >= 0 ? "▲" : "▼"} {formatNumber(Math.abs(delta), 0)}%
            </div>
          </div>
        </div>
        <PlanBar pace={today.pace} ok={ahead} />
      </div>

      <div className="mx-5 mt-4 grid grid-cols-3 border-t border-line pt-3">
        {today.kpis.map((k, j) => (
          <div key={k.label} className={cn("min-w-0", j > 0 && "border-l border-line pl-3")}>
            <div className="truncate text-[10.5px] font-medium text-muted">{k.label}</div>
            <div className="mt-1 flex items-baseline gap-0.5 whitespace-nowrap">
              <span className="text-[21px] leading-none font-light tracking-[-0.03em] text-ink tabular">{formatNumber(k.value, k.digits)}</span>
              <span className="text-[10.5px] text-muted">{k.unit}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="mx-5 mt-3.5 flex flex-col gap-1.5 border-t border-line pt-3">
        {decisions.map((t, j) => (
          <div key={t} className="flex items-center gap-2">
            <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-solid font-mono text-[10px] font-semibold text-on-solid">{j + 1}</span>
            <span className="truncate text-[12.5px] text-ink-2">{t}</span>
          </div>
        ))}
        {!today.decisions ? <div className="text-[12.5px] text-muted">Nothing waiting</div> : null}
      </div>

      <div className="flex items-center gap-2 px-5 pt-3.5 pb-4">
        <span className="text-[11.5px] text-muted">
          {today.decisions} {today.decisions === 1 ? "decision" : "decisions"} today
          {today.decisions > decisions.length ? ` · ${today.decisions - decisions.length} more inside` : ""}
        </span>
        <span className={cn("ml-auto flex h-7 items-center gap-1 rounded-[6px] px-2.5 text-[11.5px] font-medium ring-1 ring-inset transition-colors", focused ? "bg-solid text-on-solid ring-transparent" : "text-ink-2 ring-line-2")}>
          {s.live ? "Open Today" : "Open summary"} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>

      {/* The weather, at the foot of the card: one line, the sky behind carries the rest. */}
      <div className="flex items-center gap-2 rounded-b-[inherit] border-t border-line bg-panel-2/60 px-5 py-2.5 text-[12px]" title={`${wx.weatherCondition.description.text}, ${wx.relativeHumidity}% RH, wind ${wx.wind.direction.cardinal} ${wx.wind.speed.value} km/h`}>
        <Icon className="size-4 shrink-0 text-ink-2" strokeWidth={1.6} />
        <span className="font-medium text-ink tabular">{Math.round(wx.temperature.degrees)}°</span>
        <span className="truncate text-ink-2">{wx.weatherCondition.description.text}</span>
        {day ? (
          <span className="ml-auto shrink-0 text-muted tabular">
            H {day.hi}° · L {day.lo}°
          </span>
        ) : null}
      </div>
    </button>
  );
}

/** Plan pace as the product's thin progress bar, with a tick at plan (100 %) on a 0–120 % scale. */
function PlanBar({ pace, ok }: { pace: number; ok: boolean }) {
  const f = Math.min(1, Math.max(0, pace / 1.2));
  return (
    <div className="relative mt-2.5 h-1 rounded-full bg-panel-4">
      <div className={cn("absolute inset-y-0 left-0 rounded-full transition-[width] duration-700", ok ? "bg-ok" : "bg-warn")} style={{ width: `${f * 100}%` }} />
      <div className="absolute -top-1 -bottom-1 w-px bg-ink/50" style={{ left: `${(1 / 1.2) * 100}%` }} title="Plan" />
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
