import { create } from "zustand";
import { clockNow, barrieNow, instantAt, TIME_ZONE, type SiteKey } from "@/lib/clock";

const DAY = 86_400_000;

/**
 * The sky over each site: where the sun really is for its latitude, date and
 * the time the twin shows, and the weather there (Open-Meteo, no key).
 *
 * Live, the twin shows the weather as it is right now. On the time bar, past
 * and future moments show the hour's recorded or forecast weather. Without a
 * connection the sun still moves and the sky is a plain, lightly clouded one.
 */
export const PLACE: Record<SiteKey, { name: string; lat: number; lon: number }> = {
  kent: { name: "Kent, Washington", lat: 47.4116, lon: -122.2461 },
  barrie: { name: "Barrie, Ontario", lat: 44.3894, lon: -79.6903 },
};

const RAD = Math.PI / 180;

/** The sun's compass bearing and height above the horizon, in degrees (good to about 0.1°). */
export function sunAt(utc: number, lat: number, lon: number) {
  const n = utc / DAY - 10957.5; // days since J2000
  const L = 280.46 + 0.9856474 * n;
  const g = (357.528 + 0.9856003 * n) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 4e-7 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const sidereal = (280.46062 + 360.98564737 * n + lon) * RAD;
  const h = sidereal - ra;
  const la = lat * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h) * Math.cos(dec), Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.sin(la) * Math.cos(h));
  return { az: (az / RAD + 360) % 360, el: el / RAD };
}

/** Sunrise and sunset (real instants) on the site's day around `utc`; undefined where the sun does not cross. */
export function sunTimes(site: SiteKey, at: number) {
  const { lat, lon } = PLACE[site];
  const d = new Date(at);
  const noon = instantAt(site, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime());
  const cross = (a: number, b: number) => {
    const up = (t: number) => sunAt(t, lat, lon).el > -0.833;
    if (up(a) === up(b)) return undefined;
    const from = up(a);
    for (let i = 0; i < 12; i++) {
      const m = (a + b) / 2;
      if (up(m) === from) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  return { rise: cross(noon - DAY / 2, noon), set: cross(noon, noon + DAY / 2) };
}

/* Weather -------------------------------------------------------------- */

export interface Weather {
  /** °C, 0..1, mm and cm over the hour, metres of lying snow, WMO code, km/h, degrees the wind comes from, metres. */
  temp: number;
  cloud: number;
  precip: number;
  snowfall: number;
  snowDepth: number;
  code: number;
  wind: number;
  windFrom: number;
  visibility: number;
}

const PLAIN: Weather = { temp: 8, cloud: 0.35, precip: 0, snowfall: 0, snowDepth: 0, code: 2, wind: 8, windFrom: 210, visibility: 20000 };

interface Report {
  fetched: number;
  now: Weather;
  /** Hourly, `from` a real instant. */
  from: number;
  /** null where the service had no reading. */
  hours: (Weather | null)[];
}

interface SkyState {
  reports: Partial<Record<SiteKey, Report>>;
  /** The last try did not get through. */
  failed: Partial<Record<SiteKey, boolean>>;
}
export const useSky = create<SkyState>(() => ({ reports: {}, failed: {} }));

const FIELDS = ["temperature_2m", "cloud_cover", "precipitation", "snowfall", "snow_depth", "weather_code", "wind_speed_10m", "wind_direction_10m", "visibility"] as const;
type Raw = Partial<Record<(typeof FIELDS)[number], number | null>>;

function toWeather(r: Raw, base: Weather = PLAIN): Weather {
  const n = (v: number | null | undefined, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or);
  return {
    temp: n(r.temperature_2m, base.temp),
    cloud: Math.min(1, Math.max(0, n(r.cloud_cover, base.cloud * 100) / 100)),
    precip: Math.max(0, n(r.precipitation, 0)),
    snowfall: Math.max(0, n(r.snowfall, 0)),
    snowDepth: Math.max(0, n(r.snow_depth, base.snowDepth)),
    code: n(r.weather_code, base.code),
    wind: Math.max(0, n(r.wind_speed_10m, base.wind)),
    windFrom: n(r.wind_direction_10m, base.windFrom),
    visibility: Math.max(0, n(r.visibility, base.visibility)),
  };
}

/** Null unless the readings people are shown are really there; the rest have harmless defaults. */
const readable = (r: Raw) => [r.temperature_2m, r.cloud_cover, r.weather_code].every((v) => typeof v === "number" && Number.isFinite(v));

/** A saved report from an older version, or a damaged one, is not used. */
function sound(r: Report | null): r is Report {
  const ok = (w?: Weather | null) => !!w && [w.temp, w.cloud, w.precip, w.snowfall, w.snowDepth, w.code, w.wind, w.windFrom, w.visibility].every(Number.isFinite);
  return !!r && Number.isFinite(r.fetched) && Number.isFinite(r.from) && ok(r.now) && Array.isArray(r.hours) && r.hours.every((w) => w === null || ok(w));
}

const FRESH = 15 * 60_000;
/** After a failed try, wait this long: every visitor shares one service. */
const RETRY = 5 * 60_000;
/** Older than this, the last reading is no longer "now". */
export const STALE = 3_600_000;
const KEEP = 12 * 3_600_000;
const cacheKey = (site: SiteKey) => `luna.wx.v1.${site}`;
const busy = new Set<SiteKey>();
const tried = new Map<SiteKey, number>();

/** Fetches a site's weather if what we have is older than a quarter of an hour. */
export async function loadWeather(site: SiteKey) {
  const st = useSky.getState();
  let have = st.reports[site];
  if (!have) {
    try {
      const saved = JSON.parse(window.localStorage.getItem(cacheKey(site)) ?? "null") as Report | null;
      if (sound(saved) && Date.now() - saved.fetched < KEEP) {
        have = saved;
        useSky.setState((s) => ({ reports: { ...s.reports, [site]: saved } }));
      }
    } catch {
      // A cache that can't be read is no cache.
    }
  }
  if (busy.has(site) || (have && Date.now() - have.fetched < FRESH) || Date.now() - (tried.get(site) ?? 0) < RETRY) return;
  busy.add(site);
  const { lat, lon } = PLACE[site];
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: FIELDS.join(","),
    hourly: FIELDS.join(","),
    past_days: "28",
    forecast_days: "14",
    timeformat: "unixtime",
    timezone: TIME_ZONE[site],
  });
  try {
    const ask = async (base: string) => {
      const res = await fetch(`${base}/v1/forecast?${q}`, { signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error(String(res.status));
      return res;
    };
    // Our own address is cached for everyone. It shares its allowance with other
    // sites on the same host, so when it is refused, ask the service directly.
    const res = await ask("/api/wx").catch(() => ask("https://api.open-meteo.com"));
    const j = (await res.json()) as { current: Raw; hourly: { time: number[] } & Record<string, (number | null)[]> };
    if (!readable(j.current)) throw new Error("no reading");
    const hours = j.hourly.time.map((_, i) => {
      const raw = Object.fromEntries(FIELDS.map((f) => [f, j.hourly[f]?.[i]])) as Raw;
      return readable(raw) ? toWeather(raw) : null;
    });
    const report: Report = { fetched: Date.now(), now: toWeather(j.current), from: j.hourly.time[0] * 1000, hours };
    useSky.setState((s) => ({ reports: { ...s.reports, [site]: report }, failed: { ...s.failed, [site]: false } }));
    try {
      window.localStorage.setItem(cacheKey(site), JSON.stringify(report));
    } catch {
      // No room: it is fetched again next time.
    }
  } catch {
    tried.set(site, Date.now());
    useSky.setState((s) => ({ failed: { ...s.failed, [site]: true } }));
  } finally {
    busy.delete(site);
  }
}

const HOUR = 3_600_000;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** The twin's own forecast has a clear, mild day three days out (src/sim/timetravel.ts), so the sky does too. */
const SCRIPTED_CLEAR_DAY = 3;

export interface Moment {
  site: SiteKey;
  /** The time on screen. */
  at: number;
  /** The real instant the site's clock shows that time. */
  utc: number;
  sun: { az: number; el: number };
  weather: Weather;
  source: "now" | "hour" | "none";
}

/** Sun and weather for the moment on view. */
export function momentAt(site: SiteKey, viewDays: number): Moment {
  const at = (site === "barrie" ? barrieNow() : clockNow()) + viewDays * DAY;
  const utc = instantAt(site, at);
  const sun = sunAt(utc, PLACE[site].lat, PLACE[site].lon);
  const r = useSky.getState().reports[site];
  if (!r) return { site, at, utc, sun, weather: PLAIN, source: "none" };
  const live = Math.abs(viewDays) < 0.02;
  if (live && Date.now() - r.fetched < STALE) return { site, at, utc, sun, weather: r.now, source: "now" };
  if (site === "kent" && !live) {
    const day = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(clockNow()).setHours(0, 0, 0, 0)) / DAY);
    if (day === SCRIPTED_CLEAR_DAY) return { site, at, utc, sun, weather: { ...PLAIN, temp: 14, cloud: 0.03, code: 0 }, source: "hour" };
  }
  // Cut off for over an hour: the last forecast for this hour stands in for a reading.
  const h = ((live ? Date.now() : utc) - r.from) / HOUR;
  const i = Math.floor(h);
  const a = r.hours[i], b = r.hours[i + 1] ?? a;
  if (!a || !b) return { site, at, utc, sun, weather: PLAIN, source: "none" };
  const k = h - i;
  const w = { ...(k < 0.5 ? a : b) };
  for (const f of ["temp", "cloud", "precip", "snowfall", "snowDepth", "wind", "visibility"] as const) w[f] = mix(a[f], b[f], k);
  return { site, at, utc, sun, weather: w, source: "hour" };
}

/** What falls and lies, 0..1, read from the weather. */
export function effects(w: Weather) {
  const snowing = w.snowfall > 0 || (w.code >= 71 && w.code <= 77) || w.code === 85 || w.code === 86;
  const raining = !snowing && (w.precip > 0.02 || (w.code >= 51 && w.code <= 67) || (w.code >= 80 && w.code <= 82) || w.code >= 95);
  const fog = w.code === 45 || w.code === 48 ? 1 : Math.max(0, 1 - w.visibility / 4000);
  const fall = Math.min(1, 0.35 + Math.sqrt(Math.max(w.precip, 0)) * 0.35);
  return {
    rain: raining ? fall : 0,
    snow: snowing ? Math.max(0.35, fall) : 0,
    /** Wet ground; it dries at once when the rain stops, which reads clearer than a guess at evaporation. */
    wet: raining ? Math.min(1, 0.6 + fall * 0.4) : fog * 0.35,
    lying: Math.min(1, w.snowDepth / 0.08 + (snowing ? 0.25 : 0)),
    fog,
  };
}

/** The sky in a word or two. */
export function skyWords(w: Weather) {
  const c = w.code;
  if (c >= 95) return "Thunderstorm";
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return c === 75 || c === 86 ? "Heavy snow" : "Snow";
  if (c === 66 || c === 67 || c === 56 || c === 57) return "Freezing rain";
  if (c >= 80 && c <= 82) return "Showers";
  if (c >= 61 && c <= 65) return c === 65 ? "Heavy rain" : c === 61 ? "Light rain" : "Rain";
  if (c >= 51 && c <= 55) return "Drizzle";
  if (c === 45 || c === 48) return "Fog";
  return w.cloud > 0.85 ? "Overcast" : w.cloud > 0.55 ? "Mostly cloudy" : w.cloud > 0.2 ? "Partly cloudy" : "Clear";
}

/* How the twin is lit --------------------------------------------------- */

/** real: sun and weather. studio: the look's own steady light. */
export type SkyMode = "real" | "studio";
const MODE_KEY = "luna.sky";
const readMode = (): SkyMode => {
  try {
    const q = new URLSearchParams(window.location.search).get("sky");
    if (q === "studio" || q === "real") return q;
    return window.localStorage.getItem(MODE_KEY) === "studio" ? "studio" : "real";
  } catch {
    return "real";
  }
};
export const useSkyMode = create<{ mode: SkyMode; set(m: SkyMode): void }>((set) => ({
  mode: readMode(),
  set(mode) {
    try {
      window.localStorage.setItem(MODE_KEY, mode);
    } catch {
      // It holds for this visit.
    }
    set({ mode });
  },
}));
