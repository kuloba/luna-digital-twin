import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Cloud, CloudRain, CloudSnow, CloudSun, Sun } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { conditionsAt, demoWeather, forecastAt, hasLiveWeather, refreshLiveWeather, SITES, SITE_BY_ID, siteTime, siteToday, type ConditionType, type CurrentConditions, type SiteId, type SiteToday } from "@/sim/sites";
import { twin, useTwin } from "@/sim/store";
import { skyBridge } from "@/sky/bridge";
import { groundPalette, paintGround } from "@/sky/ground";
import { CREDITS, historyTimes, imageryTier, observed, tierExtents, TIER_ZOOMS, type Observed } from "@/sky/observed";
import { heightFor, SkyRenderer, type SkyParams } from "@/sky/SkyRenderer";
import { todayCards } from "./ExecView";
import { Eyebrow, Num, StatusMark } from "./ui";
import { useWx, WeatherControl, wxAmount } from "./WeatherControl";

/**
 * Sites: the 1,000 ft view. Every site the user can reach is a card in the
 * middle of the screen over a live twin of its weather, on the real ground:
 * Esri satellite imagery under the cloud the GOES satellite sees over the site
 * right now, with the radar mosaic laid over it (the God's Eye View recipe, see
 * observed.ts). Hover a card and the sky becomes that site's sky, its cloud,
 * rain or snow, and on a clear day its ground. Click a card and the camera
 * drops through that weather onto the campus's Today view (Kent, the live 3D
 * twin) or a site summary (the others).
 */

type Phase = "overview" | "descending" | "remote" | "rising";
/** Lets the top bar's altitude switch fly the same descent a card click does. */
export const skyCommands: { descend?: (id: SiteId) => void; /** Scripted checks: stop on the descent's last frame, before the twin takes over. */ holdLanding?: boolean; finish?: () => void } = {};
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

/** Seconds for the drop from above a site's weather to Today's plan view. */
const DESCENT_S = 3.3;
const RISE_S = 3;
/** Height (m) a remote site's summary is shown from. */
const H_REMOTE = 420;

/** Observed weather per site, once it has arrived (the latest scans). */
const OBS: Partial<Record<SiteId, Observed>> = {};
/** Past scans for the weather control's history, by site and step time. */
const HIST = new Map<string, Observed>();
/** The history step on screen (ISO), or undefined for live. */
let histAt: string | undefined;
/** The scans the sky is showing for a site: the history step's when one is picked and has arrived, else the latest. */
const obsFor = (id: SiteId) => (histAt ? (HIST.get(`${id}|${histAt}`) ?? OBS[id]) : OBS[id]);

/**
 * High over Kent, about 170 km up, above the weather, looking out across the real cloud field toward the
 * horizon. The visibility here is the air seen from orbit (the haze is a column a couple of kilometres deep,
 * see the ground shader), so the ground keeps its colour.
 */
const overviewCam = (): Partial<SkyParams> => ({ h: 168000, pitch: 38, vis: 60, grade: 1, twin: 0, radar: wxAmount("radar") });
const overview = (): Partial<SkyParams> => ({ ...weatherAt("KENT"), ...overviewCam() });

/** A Weather API reading as weather for the sky (not where the camera is). */
function weatherFor(c: CurrentConditions): Partial<SkyParams> {
  const cover = c.cloudCover / 100;
  const ptype = c.precipitation.probability.type;
  const wet = c.precipitation.qpf.quantity;
  const precip = ptype !== "NONE";
  // The API gives where the wind comes FROM, clockwise from north; the sky wants where it goes, x east and z south.
  const to = ((c.wind.direction.degrees + 180) * Math.PI) / 180;
  const v = c.wind.speed.value / 3.6;
  return {
    // A clear day still has a few fair-weather cumulus.
    cover: Math.min(0.97, precip ? cover : 0.13 + cover * 0.87),
    dark: Math.min(1, Math.max(0, (cover - 0.45) * 1.7)) * (precip ? 1 : 0.6),
    base: precip ? 1250 : cover > 0.6 ? 1150 : 950,
    thick: precip ? 950 : cover > 0.6 ? 750 : 800,
    scud: precip ? 0.85 : cover > 0.6 ? 0.35 : 0,
    rain: ptype === "RAIN" ? Math.min(1, 0.55 + wet) : 0,
    snow: ptype === "SNOW" ? Math.min(1, 0.6 + wet) : 0,
    vis: c.visibility.distance,
    windX: Math.sin(to) * v,
    windZ: -Math.cos(to) * v,
    deck: 0,
  };
}

/**
 * A site's weather for the sky: the reading (live or the demo morning) for the air, and when the satellite has
 * reported, its cloud field and the radar for where the cloud and the precipitation actually are.
 */
function weatherAt(id: SiteId): Partial<SkyParams> {
  const c = conditionsAt(id);
  const w = weatherFor(c);
  const ob = obsFor(id);
  if (!ob) return { ...w, obs: 0 };
  const cover = Math.max(c.cloudCover / 100, ob.here.cover);
  const p = ob.here.precip;
  const snow = c.temperature.degrees <= 1;
  return {
    ...w,
    obs: 1,
    dark: Math.max(w.dark ?? 0, Math.min(1, Math.max(0, (cover - 0.45) * 1.7)) * (p > 0.1 ? 1 : 0.6)),
    thick: Math.max(w.thick ?? 800, 900 + ob.here.cover * 900),
    scud: p > 0.1 ? Math.max(w.scud ?? 0, 0.7) : w.scud,
    rain: p > 0.1 && !snow ? Math.max(w.rain ?? 0, 0.4 + p * 0.6) : w.rain,
    snow: p > 0.1 && snow ? Math.max(w.snow ?? 0, 0.45 + p * 0.55) : w.snow,
  };
}

/** Where a site sits under its weather: Kent is centred where Today's plan view frames it. */
function siteCentre(id: SiteId) {
  if (id !== "KENT") return { tx: 0, tz: 0 };
  const l = landing();
  return { tx: l.cx, tz: l.cz };
}

/** Hovering a site: its weather and ground, from the same height as the overview (no zoom). */
function hoverFor(id: SiteId): Partial<SkyParams> {
  return { ...weatherAt(id), ...overviewCam(), ...siteCentre(id) };
}

/** Today's plan view as a sky camera: straight down, from the height that shows the twin at its own scale. */
function landing() {
  const l = skyBridge.landing?.() ?? { cx: 0, cz: -2, mPerPx: 0.13 };
  const cssH = (document.querySelector("[data-sky-canvas]") as HTMLCanvasElement | null)?.clientHeight || window.innerHeight;
  return { cx: l.cx, cz: l.cz, h: heightFor(l.mPerPx, cssH) };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const nextFrames = (n: number) => new Promise<void>((res) => {
  const f = (k: number) => (k <= 0 ? res() : requestAnimationFrame(() => f(k - 1)));
  f(n);
});

/**
 * Fly the camera: height on a log scale (each layer of air takes about the same time to pass), the rest eased.
 * `extra` adds weather that rides along with the move.
 */
function fly(r: SkyRenderer, to: { h: number; pitch: number; tx: number; tz: number }, seconds: number, done?: () => void, extra?: (k: number, h: number) => Partial<SkyParams>) {
  const from = { h: r.cur.h, pitch: r.cur.pitch, tx: r.cur.tx, tz: r.cur.tz };
  let e = 0;
  r.onFrame = (dt) => {
    e += dt;
    const u = Math.min(1, e / seconds);
    const k = ease(u);
    // Level out over the target a little before arriving, so the last part of a drop is straight down.
    const kp = ease(Math.min(1, u * 1.18));
    const h = Math.exp(Math.log(from.h) + (Math.log(to.h) - Math.log(from.h)) * k);
    const cam = { h, pitch: from.pitch + (to.pitch - from.pitch) * kp, tx: from.tx + (to.tx - from.tx) * kp, tz: from.tz + (to.tz - from.tz) * kp };
    r.set({ ...cam, ...extra?.(k, h) }, { immediate: true });
    if (u >= 1) {
      r.onFrame = undefined;
      done?.();
    }
  };
}

export function SkyView() {
  const sky = useTwin((s) => s.sky);
  const theme = useTwin((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<SkyRenderer | undefined>(undefined);
  const [shown, setShown] = useState(sky);
  const [opacity, setOpacity] = useState(sky ? 1 : 0);
  const [hover, setHover] = useState<SiteId>();
  const { phase, site, set: setUi } = useSkyUi();
  const leaveTimer = useRef<number | undefined>(undefined);
  const snap = useRef({ at: -1e9, theme: "" });
  const hoverRef = useRef<SiteId | undefined>(undefined);
  hoverRef.current = hover;
  const [liveWx, setLiveWx] = useState(false);
  const [obsAt, setObsAt] = useState<string>();
  const [radarAt, setRadarAt] = useState<string>();
  const wxAt = useWx((w) => w.at);
  const wxPlaying = useWx((w) => w.playing);
  // History steps are fixed while the view is up, so the slider doesn't slide under the pointer.
  const [steps, setSteps] = useState(() => historyTimes());
  const [histLoading, setHistLoading] = useState<number>();

  /**
   * Have the twin photograph itself for Kent's ground. If the sky covers the twin, the twin draws a few frames
   * under it first (its scenery settles in its frame loop), then goes back to sleep.
   */
  const refreshTwin = async (force = false) => {
    const r = renderer.current;
    if (!r) return;
    for (let i = 0; i < 30 && !skyBridge.snapshot; i++) await new Promise((res) => setTimeout(res, 200));
    if (!skyBridge.snapshot) return;
    const th = twin().theme;
    if (!force && snap.current.theme === th && performance.now() - snap.current.at < 90_000) return;
    const covered = twin().sky && twin().skyOpaque;
    if (covered) {
      twin().setSkyOpaque(false);
      await nextFrames(6);
    }
    try {
      const s = await skyBridge.snapshot();
      if (s && renderer.current) {
        renderer.current.setTwinGround("KENT", s);
        snap.current = { at: performance.now(), theme: s.theme };
      }
    } catch (err) {
      console.error("Twin snapshot failed:", err);
    } finally {
      if (covered && twin().sky && useSkyUi.getState().phase !== "descending") twin().setSkyOpaque(true);
    }
  };

  /**
   * The real world under each site: live readings, the satellite's cloud field and the radar, then the imagery,
   * Kent first and coarse tiers first, so something sensible is on screen at every moment.
   */
  const loadWorld = async (signal: AbortSignal) => {
    const apply = () => {
      const r = renderer.current;
      if (!r || r.onFrame || useSkyUi.getState().phase !== "overview") return;
      const h = hoverRef.current;
      r.set(h ? hoverFor(h) : { ...overview(), ...siteCentre("KENT") });
    };
    void refreshLiveWeather().then((ok) => {
      setLiveWx(ok);
      apply();
    });
    void Promise.all(
      SITES.map(async (s) => {
        try {
          const ob = await observed(s, signal);
          OBS[s.id] = ob;
          if (!histAt) renderer.current?.setObserved(s.id, ob);
          setObsAt((t) => t ?? ob.cloudsAt);
          setRadarAt((t) => t ?? ob.radarAt);
        } catch (err) {
          if (!signal.aborted) console.warn(`Observed weather unavailable for ${s.short}:`, err);
        }
      }),
    ).then(apply);
    // The overview's tiers (to z12) for every site first, coarse to fine, then the descent's finer ones.
    const split = TIER_ZOOMS.findIndex((z) => z > 12);
    const failed = new Set<SiteId>();
    for (const [from, to] of [[0, split], [split, TIER_ZOOMS.length]])
      for (const s of SITES) {
        if (failed.has(s.id)) continue;
        const ext = tierExtents(s.lat);
        for (let k = from; k < to; k++) {
          if (signal.aborted) return;
          try {
            const c = await imageryTier(s, TIER_ZOOMS[k], signal);
            renderer.current?.setImageryTier(s.id, k, c, ext[k]);
          } catch (err) {
            if (signal.aborted) return;
            console.warn(`Imagery unavailable for ${s.short}:`, err);
            failed.add(s.id);
            break;
          }
        }
      }
  };

  /** The remote sites' grounds, painted in the twin's map style: a stand-in until the satellite loads. */
  const paintAll = async (dark: boolean) => {
    for (const s of SITES) {
      const r = renderer.current;
      if (!r) return;
      const c = await paintGround(s.id, dark);
      renderer.current?.addGround(s.id, c);
      await new Promise((res) => window.setTimeout(res, 30));
    }
  };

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
    Object.assign(window as object, { __sky: r, __skyCommands: skyCommands });
    const dark = twin().theme === "dark";
    r.setPalette(paletteFor(dark));
    for (const s of SITES) r.addSite(s.id);
    r.set({ ...overview(), ...siteCentre("KENT"), night: dark ? 1 : 0 }, { immediate: true });
    let alive = true;
    const ac = new AbortController();
    // A beat after load, so the twin's first frames aren't held up.
    window.setTimeout(async () => {
      if (!alive) return;
      void loadWorld(ac.signal);
      await paintAll(dark);
      if (alive) await refreshTwin(true);
    }, twin().sky ? 0 : 1500);
    // Live readings go stale; the satellite rescans every five minutes.
    const tick = window.setInterval(() => {
      void refreshLiveWeather().then(setLiveWx);
      if (!twin().sky) return;
      for (const s of SITES)
        void observed(s, ac.signal)
          .then((ob) => {
            OBS[s.id] = ob;
            if (!histAt) renderer.current?.setObserved(s.id, ob);
            setObsAt(ob.cloudsAt);
            setRadarAt(ob.radarAt);
          })
          .catch(() => undefined);
    }, 600_000);
    return () => {
      alive = false;
      ac.abort();
      window.clearInterval(tick);
      r.dispose();
      renderer.current = undefined;
    };
  }, []);

  // Theme: regrade the sky, repaint the remote grounds, and have the twin photograph itself again once it has remounted.
  const firstTheme = useRef(true);
  useEffect(() => {
    const r = renderer.current;
    if (!r) return;
    const dark = theme === "dark";
    r.set({ night: dark ? 1 : 0 }, { immediate: !shown });
    r.setPalette(paletteFor(dark));
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    void paintAll(dark);
    const t = window.setTimeout(() => void refreshTwin(true), 900);
    return () => window.clearTimeout(t);
  }, [theme]);

  // Rising from the twin: start exactly where Today's plan view is, under Kent's weather, and climb back above the cloud.
  useEffect(() => {
    const r = renderer.current;
    if (sky && !shown) {
      setShown(true);
      setUi({ phase: "rising", site: undefined });
      setHover(undefined);
      if (r) {
        const l = landing();
        r.set({ ...weatherAt("KENT"), tx: l.cx, tz: l.cz, h: l.h, pitch: 90, grade: 0, twin: 1, radar: 0 }, { immediate: true });
        r.showGround("KENT", true);
        r.tau = 1.4;
        r.start();
        // The deck clears and the cloud sea forms while the camera climbs; the weather takes the ground back as it goes.
        const ov = overview();
        r.set({ ...ov, tx: l.cx, tz: l.cz, h: l.h, pitch: 90, grade: 0, twin: 1, radar: 0 });
        fly(r, { h: ov.h!, pitch: ov.pitch!, tx: l.cx, tz: l.cz }, RISE_S, () => r.set({ ...overview(), tx: l.cx, tz: l.cz }), (_k, h) => ({ grade: clamp01((h - l.h) / 650), twin: 1 - clamp01((h - l.h) / 700), radar: ov.radar! * clamp01((h - 1600) / 1600) }));
        void refreshTwin();
      }
      requestAnimationFrame(() => setOpacity(1));
      const t1 = window.setTimeout(() => twin().setSkyOpaque(true), 450);
      const t2 = window.setTimeout(() => setUi({ phase: "overview" }), RISE_S * 1000 * 0.75);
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

  // Hovering a card brings that site's weather (and ground) under the camera, at the overview's height.
  useEffect(() => {
    const r = renderer.current;
    if (!r || phase !== "overview") return;
    if (r.onFrame) return;
    r.tau = 0.8;
    if (hover) {
      r.set(hoverFor(hover));
      r.showGround(hover);
    } else {
      r.set({ ...overview(), ...siteCentre("KENT") });
      r.showGround("KENT");
    }
  }, [hover, phase]);

  // The weather keeps breathing while a site is in view.
  useEffect(() => {
    const id = phase === "remote" ? site : (hover ?? "KENT");
    if (!id || (phase !== "remote" && phase !== "overview")) return;
    const t = window.setInterval(() => renderer.current && !renderer.current.onFrame && renderer.current.set(weatherAt(id)), 5000);
    return () => window.clearInterval(t);
  }, [hover, site, phase]);

  const enter = (id: SiteId) => {
    window.clearTimeout(leaveTimer.current);
    setHover(id);
  };

  skyCommands.descend = (id: SiteId) => descend(id);
  const descend = (id: SiteId) => {
    const r = renderer.current;
    const live = SITE_BY_ID[id].live;
    setUi({ phase: "descending", site: id });
    setHover(id);
    if (!r) {
      if (live) void finishLive();
      else setUi({ phase: "remote", site: id });
      return;
    }
    // Warm the 3D twin for a few frames under the still-opaque sky, so its first-frame cost lands on the
    // click, high above the clouds, and not at the handoff. Then pause it again until the handoff.
    if (live) {
      twin().setSkyOpaque(false);
      window.setTimeout(() => {
        if (useSkyUi.getState().phase === "descending") twin().setSkyOpaque(true);
      }, 220);
    }
    const w = weatherAt(id);
    r.tau = 0.6;
    r.set({ ...w, radar: 0 });
    r.showGround(id);
    if (live) {
      const l = landing();
      // The weather lets go of the ground over the last few hundred metres: at the bottom it is the twin, as is.
      fly(r, { h: l.h, pitch: 90, tx: l.cx, tz: l.cz }, DESCENT_S, () => (skyCommands.holdLanding ? (skyCommands.finish = () => void finishLive()) : void finishLive()), (_k, h) => ({ grade: clamp01((h - l.h) / 650) ** 0.8, twin: 1 - clamp01((h - l.h) / 700) }));
    } else {
      fly(r, { h: H_REMOTE, pitch: 72, tx: 0, tz: 0 }, DESCENT_S * 0.85, () => setUi({ phase: "remote", site: id }), (_k, h) => ({ grade: 0.55 + 0.45 * clamp01((h - H_REMOTE) / 900) }));
    }
  };

  /** Hand over to the 3D: the twin wakes in Today's plan view, which is the picture the sky is showing, and the sky fades off it. */
  const finishLive = async () => {
    twin().setSkyOpaque(false);
    twin().arriveFromSky();
    // Let the twin draw its first frames of the plan view under the sky before uncovering it.
    await nextFrames(3);
    setOpacity(0);
    window.setTimeout(() => {
      renderer.current?.stop();
      if (renderer.current) renderer.current.onFrame = undefined;
      setShown(false);
      setUi({ phase: "overview", site: undefined });
      setHover(undefined);
    }, 650);
  };

  const backUp = () => {
    const r = renderer.current;
    setUi({ phase: "overview", site: undefined });
    setHover(undefined);
    if (r) {
      r.tau = 0.9;
      r.onFrame = undefined;
      r.set({ ...overview(), ...siteCentre("KENT") });
      r.showGround("KENT");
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

  // The weather control's layers: clouds, rain and snow and haze go straight to the renderer; the radar rides
  // with the camera's params (the descent and the climb fade it).
  useEffect(() => {
    const apply = (w: ReturnType<typeof useWx.getState>) => {
      const r = renderer.current;
      if (!r) return;
      r.controls = { clouds: wxAmount("clouds", w), precip: wxAmount("precip", w), haze: wxAmount("haze", w) };
      if (!r.onFrame && useSkyUi.getState().phase === "overview") r.set({ radar: wxAmount("radar", w) });
    };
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

  // History: the satellite and radar scans nearest the picked step, for every site, then the sky follows them.
  useEffect(() => {
    const at = wxAt === undefined ? undefined : steps[wxAt];
    let gone = false;
    const ac = new AbortController();
    const show = () => {
      histAt = at;
      const r = renderer.current;
      if (!r) return;
      for (const s of SITES) {
        const ob = obsFor(s.id);
        if (ob) r.setObserved(s.id, ob);
      }
      if (!r.onFrame && useSkyUi.getState().phase === "overview") {
        const h = hoverRef.current;
        r.set(h ? weatherAt(h) : weatherAt("KENT"));
      }
    };
    if (!at) {
      setHistLoading(undefined);
      show();
      return;
    }
    const want = SITES.filter((s) => !HIST.has(`${s.id}|${at}`));
    if (!want.length) {
      setHistLoading(undefined);
      show();
      return;
    }
    setHistLoading(wxAt);
    void Promise.all(
      want.map((s) =>
        observed(s, ac.signal, at)
          .then((ob) => void HIST.set(`${s.id}|${at}`, ob))
          .catch(() => undefined),
      ),
    ).then(() => {
      if (gone) return;
      setHistLoading(undefined);
      show();
    });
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
  const wxNow = conditionsAt(wxSite.id);
  const wxFalling = wxNow.precipitation.probability.type === "SNOW" ? "snow" : wxNow.precipitation.probability.type === "RAIN" ? "rain" : undefined;

  const cardsUp = sky && phase === "overview";
  return (
    <div
      aria-hidden={!shown || undefined}
      className={cn("absolute inset-0 z-[8]", shown ? "pointer-events-auto" : "pointer-events-none invisible")}
      style={{ opacity, transition: `opacity ${opacity ? 380 : 600}ms ease` }}
    >
      <canvas ref={canvasRef} data-sky-canvas className="absolute inset-0 h-full w-full" />
      {/* The true-colour ground is busy under type: a soft veil of the page colour behind the headline and the
          credits keeps them legible without washing the whole view (plain gradients, no backdrop blur). */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          opacity: cardsUp ? 1 : 0,
          background:
            "radial-gradient(ellipse 52% 26% at 50% 25%, color-mix(in srgb, var(--color-canvas) 72%, transparent), transparent 100%), linear-gradient(to top, color-mix(in srgb, var(--color-canvas) 70%, transparent), transparent 56px)",
        }}
      />
      <AnimatePresence>{cardsUp ? <SiteCards key="cards" focus={hover ?? "KENT"} onFocus={enter} onPick={descend} status={<SkyStatus live={liveWx} obsAt={obsAt} />} /> : null}</AnimatePresence>
      <AnimatePresence>{phase === "remote" && site ? <RemoteSite key={site} id={site} onBack={backUp} /> : null}</AnimatePresence>
      <AnimatePresence>
        {cardsUp ? (
          <WeatherControl
            key="wx"
            siteName={wxSite.short}
            cloudsAt={obsAt}
            radarAt={radarAt}
            falling={wxFalling}
            visKm={wxNow.visibility.distance}
            observed={!!obsAt}
            steps={steps}
            loading={histLoading}
            now={Date.now()}
          />
        ) : null}
      </AnimatePresence>
      <SkyFooter live={liveWx} />
    </div>
  );
}

function weatherStatus(live: boolean, obsAt?: string) {
  const at = obsAt ? new Date(obsAt) : undefined;
  return live
    ? `Live weather${at && !Number.isNaN(at.getTime()) ? ` · satellite scan ${at.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}` : ""}`
    : demoWeather()
      ? "Demo weather: the scripted morning"
      : hasLiveWeather()
        ? "Live weather"
        : "Readings simulated (live weather unavailable)";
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

/** The credits the imagery and data require (Esri asks for "Powered by Esri" and its service credit wherever World Imagery shows). */
function SkyFooter({ live }: { live: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2 flex items-center justify-center px-4">
      <div className="min-w-0 text-center font-mono text-[9.5px] leading-snug text-balance text-ink/60">
        {CREDITS.esri} · {CREDITS.noaa}
        {live ? ` · ${CREDITS.meteo}` : ""}
      </div>
    </div>
  );
}

/** The sky's far ground in the twin's map palette. */
function paletteFor(dark: boolean) {
  const p = groundPalette(dark);
  return { bg: p.bg, patchA: p.field, patchB: p.green, patchC: p.paved, road: p.minor };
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
function SiteCards({ focus, onFocus, onPick, status }: { focus: SiteId; onFocus: (id: SiteId) => void; onPick: (id: SiteId) => void; status: ReactNode }) {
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

  // ← → switch sites, Enter opens the focused one (a focused button already opens on Enter by itself).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        stepRef.current(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.key === "Enter" && !(t && t.closest("button"))) {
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
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }} className="absolute inset-x-0 top-14 bottom-8 flex flex-col items-center justify-center gap-6 overflow-hidden px-6 py-4">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }} className="text-center">
        <Eyebrow className="text-ink-2">
          {date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · {SITES.length} sites
        </Eyebrow>
        <h1 className="mt-2 font-display text-[34px] leading-[1.1] font-light tracking-[-0.03em] text-ink min-[1440px]:text-[40px]">
          Good morning, {operator.split(" ")[0]}. <span className="text-ink-2">{total ? `${total} decisions are waiting across your sites.` : "Nothing is waiting for you."}</span>
        </h1>
        {status}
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
            <motion.div
              key={s.id}
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              initial={{ opacity: 0, x: d * STEP_X, y: 18, scale: d ? SIDE_SCALE : 1 }}
              animate={{ opacity: Math.abs(d) > 1 ? 0 : 1, x: d * STEP_X, y: 0, scale: d ? SIDE_SCALE : 1 }}
              exit={{ opacity: 0, y: 24, transition: { duration: 0.3, delay: i * 0.03 } }}
              transition={{ type: "spring", stiffness: 260, damping: 32, mass: 0.9, opacity: { duration: 0.35 } }}
              style={{ zIndex: 10 - Math.abs(d) }}
            >
              <SiteCard id={s.id} today={days[i]} titles={s.id === "KENT" ? kent : undefined} focused={d === 0} now={now} onClick={() => (d === 0 ? onPick(s.id) : onFocus(s.id))} />
            </motion.div>
          );
        })}
        <CarouselArrow side="left" onClick={() => stepRef.current(-1)} label={`Previous site: ${SITES[(idx - 1 + n) % n].short}`} />
        <CarouselArrow side="right" onClick={() => stepRef.current(1)} label={`Next site: ${SITES[(idx + 1) % n].short}`} />
      </div>

      <div className="flex shrink-0 flex-col items-center gap-2">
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
      </div>
    </motion.div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[4px] bg-panel/80 px-1 py-px font-mono text-[10px] text-ink-2 ring-1 ring-line-2 ring-inset">{children}</kbd>;
}

function CarouselArrow({ side, onClick, label }: { side: "left" | "right"; onClick: () => void; label: string }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn("control absolute top-1/2 z-20 grid size-10 -translate-y-1/2 place-items-center rounded-full text-ink-2 transition-colors hover:text-ink", side === "left" ? "left-1/2 -ml-[500px]" : "left-1/2 ml-[460px]")}
    >
      <Icon className="size-5" strokeWidth={1.6} />
    </button>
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
