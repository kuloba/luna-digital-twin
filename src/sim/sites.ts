import { clockNow } from "@/lib/clock";
import { summarise } from "./cv";
import type { SimState } from "./types";

/**
 * The sites a grower or exec can see from the sky. Kent is the campus this
 * demo models live in 3D; the other two report a site summary from their
 * edge node. Each carries its current weather in the shape of Google's Maps
 * Platform Weather API (currentConditions:lookup), simulated here because the
 * demo has no backend or keys. See `fetchConditions` for the real call.
 */
export type SiteId = "KENT" | "SALINAS" | "LEAMINGTON";

export interface SiteZone {
  id: string;
  short: string;
  name: string;
}

export interface Site {
  id: SiteId;
  name: string;
  short: string;
  region: string;
  crop: string;
  lat: number;
  lon: number;
  /** IANA zone (what a real deployment would format with). */
  tz: string;
  /** Hours ahead of Kent. The demo clock reads as Kent's wall time on any machine, so other sites shift from it. */
  ahead: number;
  area: string;
  /** Kent is the live 3D twin; the others land on a site summary. */
  live: boolean;
  zones: SiteZone[];
}

export const SITES: Site[] = [
  { id: "KENT", name: "Kent CEA Campus", short: "Kent", region: "Kent, WA", crop: "Tomatoes · leafy greens", lat: 47.41157, lon: -122.24609, tz: "America/Los_Angeles", ahead: 0, area: "9 zones · 4.2 ha", live: true, zones: [] },
  {
    id: "SALINAS", name: "Salinas Glasshouse", short: "Salinas", region: "Salinas, CA", crop: "Tomatoes on the vine", lat: 36.6777, lon: -121.6555, tz: "America/Los_Angeles", ahead: 0, area: "4 zones · 9.6 ha", live: false,
    zones: [
      { id: "S-G1", short: "Glasshouse A", name: "Tomato on-the-vine · 3.2 ha" },
      { id: "S-G2", short: "Glasshouse B", name: "Cherry tomato · 3.0 ha" },
      { id: "S-PK", short: "Packhouse", name: "Grading, QA and dispatch" },
      { id: "S-FY", short: "Fertigation yard", name: "Stock tanks and mixing" },
    ],
  },
  {
    id: "LEAMINGTON", name: "Leamington Vertical Farm", short: "Leamington", region: "Leamington, ON", crop: "Leafy greens · herbs", lat: 42.0531, lon: -82.5998, tz: "America/Toronto", ahead: 3, area: "5 zones · 1.1 ha", live: false,
    zones: [
      { id: "L-V1", short: "Grow Hall 1", name: "Leafy greens · 48 towers" },
      { id: "L-V2", short: "Grow Hall 2", name: "Herbs and microgreens · 40 towers" },
      { id: "L-SD", short: "Seeding", name: "Germination and transplant" },
      { id: "L-PK", short: "Harvest and pack", name: "Harvest, QA and pack" },
      { id: "L-CC", short: "Cold chain", name: "Cold rooms and loading" },
    ],
  },
];
export const SITE_BY_ID = Object.fromEntries(SITES.map((s) => [s.id, s])) as Record<SiteId, Site>;

/* ------------------------------------------------------------------ */
/* Weather: Google Maps Platform Weather API shape                     */
/* ------------------------------------------------------------------ */

/** A subset of the Weather API's `weatherCondition.type` enum. */
export type ConditionType = "CLEAR" | "MOSTLY_CLEAR" | "PARTLY_CLOUDY" | "MOSTLY_CLOUDY" | "CLOUDY" | "LIGHT_RAIN" | "RAIN" | "LIGHT_SNOW" | "SNOW";

/** The fields the sky and the card read, as currentConditions:lookup returns them. */
export interface CurrentConditions {
  currentTime: string;
  isDaytime: boolean;
  weatherCondition: { type: ConditionType; description: { text: string } };
  temperature: { degrees: number; unit: "CELSIUS" };
  relativeHumidity: number;
  uvIndex: number;
  precipitation: { probability: { percent: number; type: "RAIN" | "SNOW" | "NONE" }; qpf: { quantity: number; unit: "MILLIMETERS" } };
  wind: { direction: { degrees: number; cardinal: string }; speed: { value: number; unit: "KILOMETERS_PER_HOUR" } };
  visibility: { distance: number; unit: "KILOMETERS" };
  cloudCover: number;
}

interface WeatherSeed {
  type: ConditionType;
  text: string;
  temp: number;
  rh: number;
  uv: number;
  pop: number;
  ptype: "RAIN" | "SNOW" | "NONE";
  qpf: number;
  windDeg: number;
  windKmh: number;
  vis: number;
  cloud: number;
}

/** What each site's sky is doing on the demo morning (Dec 2): Kent drizzle, Salinas clear, Leamington lake-effect snow. */
const SEEDS: Record<SiteId, WeatherSeed> = {
  KENT: { type: "LIGHT_RAIN", text: "Light rain", temp: 7, rh: 89, uv: 0, pop: 80, ptype: "RAIN", qpf: 0.6, windDeg: 190, windKmh: 14, vis: 9, cloud: 92 },
  SALINAS: { type: "CLEAR", text: "Sunny", temp: 17, rh: 54, uv: 3, pop: 0, ptype: "NONE", qpf: 0, windDeg: 310, windKmh: 9, vis: 16, cloud: 6 },
  LEAMINGTON: { type: "LIGHT_SNOW", text: "Light snow", temp: -2, rh: 84, uv: 0, pop: 70, ptype: "SNOW", qpf: 0.4, windDeg: 250, windKmh: 24, vis: 6, cloud: 84 },
};

const CARDINALS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const cardinal = (deg: number) => CARDINALS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

/* ------------------------------------------------------------------ */
/* Live readings                                                        */
/* ------------------------------------------------------------------ */

/**
 * Real current conditions per site, from Open-Meteo (keyless, CC BY 4.0), read through the app's own
 * /api/wx rewrite so no ad blocker or CORS rule sits between the demo and the weather. Kept in the
 * Weather API shape above, so the sky and the cards don't care where a reading came from. `?wx=demo`
 * keeps the scripted demo morning instead.
 */
const live: Partial<Record<SiteId, CurrentConditions>> = {};
const liveDays: Partial<Record<SiteId, DayForecast[]>> = {};
let liveAt = 0;
export const demoWeather = () => typeof location !== "undefined" && new URLSearchParams(location.search).get("wx") === "demo";
/** True once real readings have arrived for every site. */
export const hasLiveWeather = () => SITES.every((s) => live[s.id]);

/** WMO weather code to the Weather API's condition type. */
function wmo(code: number, cloud: number): { type: ConditionType; text: string; ptype: "RAIN" | "SNOW" | "NONE" } {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return code === 71 || code === 85 ? { type: "LIGHT_SNOW", text: "Light snow", ptype: "SNOW" } : { type: "SNOW", text: "Snow", ptype: "SNOW" };
  if ((code >= 51 && code <= 57) || code === 61 || code === 80) return { type: "LIGHT_RAIN", text: code < 60 ? "Drizzle" : "Light rain", ptype: "RAIN" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return { type: "RAIN", text: code >= 95 ? "Thunderstorm" : "Rain", ptype: "RAIN" };
  if (code === 45 || code === 48) return { type: "CLOUDY", text: "Fog", ptype: "NONE" };
  if (cloud >= 88) return { type: "CLOUDY", text: "Cloudy", ptype: "NONE" };
  if (cloud >= 65) return { type: "MOSTLY_CLOUDY", text: "Mostly cloudy", ptype: "NONE" };
  if (cloud >= 30) return { type: "PARTLY_CLOUDY", text: "Partly cloudy", ptype: "NONE" };
  if (cloud >= 10) return { type: "MOSTLY_CLEAR", text: "Mostly clear", ptype: "NONE" };
  return { type: "CLEAR", text: "Clear", ptype: "NONE" };
}

/** Fetch every site's current conditions in one request. Resolves true if they arrived. Re-reads at most every ten minutes. */
export async function refreshLiveWeather(force = false): Promise<boolean> {
  if (demoWeather()) return false;
  if (!force && performance.now() - liveAt < 600_000 && hasLiveWeather()) return true;
  const q = new URLSearchParams({
    latitude: SITES.map((s) => s.lat).join(","),
    longitude: SITES.map((s) => s.lon).join(","),
    current: "temperature_2m,relative_humidity_2m,is_day,precipitation,rain,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility,uv_index",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    forecast_days: "7",
    timezone: "auto",
  });
  try {
    const r = await fetch(`/api/wx/v1/forecast?${q}`);
    if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
    const body = await r.json();
    const rows = (Array.isArray(body) ? body : [body]) as { current: Record<string, number | string>; daily?: Record<string, (number | string | null)[]> }[];
    rows.forEach((row, i) => {
      const s = SITES[i];
      const c = row.current;
      if (!s || !c) return;
      const d = row.daily;
      if (d?.time?.length) {
        liveDays[s.id] = d.time.map((t, k) => {
          const code = Number(d.weather_code?.[k]) || 0;
          const w = wmo(code, CODE_CLOUD[code] ?? 90);
          return { date: String(t), type: w.type, text: w.text, hi: Math.round(Number(d.temperature_2m_max?.[k])), lo: Math.round(Number(d.temperature_2m_min?.[k])), pop: Math.round(Number(d.precipitation_probability_max?.[k]) || 0) };
        });
      }
      const n = (k: string) => Number(c[k]) || 0;
      const w = wmo(n("weather_code"), n("cloud_cover"));
      live[s.id] = {
        currentTime: new Date(String(c.time)).toISOString(),
        isDaytime: n("is_day") === 1,
        weatherCondition: { type: w.type, description: { text: w.text } },
        temperature: { degrees: Math.round(n("temperature_2m") * 10) / 10, unit: "CELSIUS" },
        relativeHumidity: Math.round(n("relative_humidity_2m")),
        uvIndex: Math.round(n("uv_index")),
        precipitation: { probability: { percent: w.ptype === "NONE" ? 0 : 100, type: w.ptype }, qpf: { quantity: n("precipitation"), unit: "MILLIMETERS" } },
        wind: { direction: { degrees: n("wind_direction_10m"), cardinal: cardinal(n("wind_direction_10m")) }, speed: { value: Math.round(n("wind_speed_10m")), unit: "KILOMETERS_PER_HOUR" } },
        visibility: { distance: Math.round(Math.min(40, n("visibility") / 1000) * 10) / 10 || 10, unit: "KILOMETERS" },
        cloudCover: Math.round(n("cloud_cover")),
      };
    });
    liveAt = performance.now();
    return hasLiveWeather();
  } catch (err) {
    console.warn("Live weather unavailable, using the demo morning:", err);
    return false;
  }
}

/** One day of a site's forecast. `date` is the site's local calendar day (YYYY-MM-DD). */
export interface DayForecast {
  date: string;
  type: ConditionType;
  text: string;
  hi: number;
  lo: number;
  /** Chance of precipitation, %. */
  pop: number;
}

/** WMO sky codes 0–3 carry the cloud amount; anything wetter is cloudy. */
const CODE_CLOUD: Record<number, number> = { 0: 0, 1: 20, 2: 50, 3: 95 };

/** The demo week per site, after its seed morning. */
const DEMO_WEEK: Record<SiteId, ConditionType[]> = {
  KENT: ["LIGHT_RAIN", "RAIN", "MOSTLY_CLOUDY", "PARTLY_CLOUDY", "LIGHT_RAIN", "CLOUDY", "PARTLY_CLOUDY"],
  SALINAS: ["CLEAR", "CLEAR", "MOSTLY_CLEAR", "PARTLY_CLOUDY", "CLEAR", "CLEAR", "MOSTLY_CLEAR"],
  LEAMINGTON: ["LIGHT_SNOW", "SNOW", "CLOUDY", "MOSTLY_CLOUDY", "LIGHT_SNOW", "PARTLY_CLOUDY", "CLOUDY"],
};
const TEXT: Record<ConditionType, string> = { CLEAR: "Sunny", MOSTLY_CLEAR: "Mostly sunny", PARTLY_CLOUDY: "Partly cloudy", MOSTLY_CLOUDY: "Mostly cloudy", CLOUDY: "Cloudy", LIGHT_RAIN: "Light rain", RAIN: "Rain", LIGHT_SNOW: "Light snow", SNOW: "Snow" };

/** The next seven days at a site: the live forecast when there is one, otherwise the demo week. */
export function forecastAt(id: SiteId, t = clockNow()): DayForecast[] {
  if (!demoWeather() && liveDays[id]?.length) return liveDays[id]!;
  const seed = SEEDS[id];
  const day0 = new Date(t);
  return DEMO_WEEK[id].map((type, k) => {
    const d = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + k);
    const swing = Math.round(2.5 * Math.sin(k * 1.3 + id.length));
    const wet = type.includes("RAIN") || type.includes("SNOW");
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return { date, type, text: TEXT[type], hi: Math.round(seed.temp + 3 + swing), lo: Math.round(seed.temp - 4 + swing), pop: wet ? 60 + ((k * 13) % 30) : (k * 7) % 15 };
  });
}

/** The site's current conditions: the live reading when there is one, otherwise the demo morning. */
export function conditionsAt(id: SiteId, t = clockNow()): CurrentConditions {
  return (!demoWeather() && live[id]) || simulatedAt(id, t);
}

/**
 * The simulated reading: each seed breathes slowly with the demo clock (a few
 * percent of cloud, a degree, a gust) so the sky never looks frozen.
 */
export function simulatedAt(id: SiteId, t = clockNow()): CurrentConditions {
  const s = SEEDS[id];
  const k = t / 600_000; // ten-minute rhythm
  const w1 = Math.sin(k + id.length);
  const w2 = Math.sin(k * 2.3 + id.length * 1.7);
  const cloud = Math.max(0, Math.min(100, Math.round(s.cloud + (s.cloud > 50 ? 4 : 3) * w1)));
  return {
    currentTime: new Date(t).toISOString(),
    isDaytime: true,
    weatherCondition: { type: s.type, description: { text: s.text } },
    temperature: { degrees: Math.round((s.temp + 0.6 * w2) * 10) / 10, unit: "CELSIUS" },
    relativeHumidity: Math.round(s.rh + 2 * w1),
    uvIndex: s.uv,
    precipitation: { probability: { percent: s.pop, type: s.ptype }, qpf: { quantity: Math.max(0, Math.round((s.qpf + 0.15 * w2) * 100) / 100), unit: "MILLIMETERS" } },
    wind: { direction: { degrees: s.windDeg, cardinal: cardinal(s.windDeg) }, speed: { value: Math.round(s.windKmh + 3 * w2), unit: "KILOMETERS_PER_HOUR" } },
    visibility: { distance: s.vis, unit: "KILOMETERS" },
    cloudCover: cloud,
  };
}

/**
 * How a real deployment would read it: one GET per site from the edge or the
 * backend (never the browser, which would expose the key), cached for ten
 * minutes, the same shape as `conditionsAt`.
 *
 *   GET https://weather.googleapis.com/v1/currentConditions:lookup
 *       ?key=API_KEY&location.latitude=47.41&location.longitude=-122.25
 *
 * The hourly forecast (forecast/hours:lookup) would feed the sky's next few
 * hours the same way. Not called in this demo.
 */
export async function fetchConditions(site: Site, apiKey: string): Promise<CurrentConditions> {
  const u = new URL("https://weather.googleapis.com/v1/currentConditions:lookup");
  u.searchParams.set("key", apiKey);
  u.searchParams.set("location.latitude", String(site.lat));
  u.searchParams.set("location.longitude", String(site.lon));
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Weather API ${r.status}`);
  return (await r.json()) as CurrentConditions;
}

/** What the grower cares about in the weather: how much light gets into the house, and what the climate system is fighting. */
export function growNote(c: CurrentConditions) {
  const sun = 1 - c.cloudCover / 100;
  const wm2 = Math.round(60 + 520 * sun * sun); // rough December mid-morning global radiation
  const lamps = wm2 < 250;
  if (c.precipitation.probability.type === "SNOW") return { wm2, text: `${wm2} W/m² outside · snow load watch, lamps on` };
  if (lamps) return { wm2, text: `${wm2} W/m² outside · supplemental lamps on` };
  return { wm2, text: `${wm2} W/m² outside · shade screens 30 %` };
}

/* ------------------------------------------------------------------ */
/* Today, per site                                                      */
/* ------------------------------------------------------------------ */

export interface SiteToday {
  headline: string;
  decisions: number;
  /** Harvest pace against plan, 0–1+. */
  pace: number;
  kpis: { label: string; value: number; unit: string; digits: number; note: string; tone: "ok" | "warn" | "luna" }[];
}

function paceShare(t: number, id: SiteId) {
  const d = new Date(t + SITE_BY_ID[id].ahead * 3_600_000);
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.min(1, Math.max(0.18, (h - 5) / 12));
}

/** Kent's numbers come straight off the live twin; the remote sites roll their edge summaries forward with the clock. */
export function siteToday(id: SiteId, sim: SimState, decisions: number): SiteToday {
  const t = clockNow();
  if (id === "KENT") {
    const k = sim.kpis;
    const pace = k.yieldTodayKg / (k.yieldPlanKg * paceShare(t, "KENT"));
    const ready = summarise(Object.values(sim.cv.G1.plants), "TOMATO").readyKg7d + summarise(Object.values(sim.cv.G2.plants), "TOMATO").readyKg7d;
    return {
      headline: "On plan",
      decisions,
      pace,
      kpis: [
        { label: "Harvested today", value: k.yieldTodayKg, unit: "kg", digits: 0, note: `${Math.round(pace * 100)} % of plan pace`, tone: pace >= 0.97 ? "ok" : "warn" },
        { label: "Ready · 7 days", value: ready / 1000, unit: "t", digits: 1, note: "From camera ripeness", tone: "luna" },
        { label: "On-time dispatch", value: k.onTimeDispatch, unit: "%", digits: 1, note: "3 trucks today", tone: k.onTimeDispatch >= 97 ? "ok" : "warn" },
      ],
    };
  }
  // Remote sites: a steady harvest rate since the shift started, with a little texture.
  const share = paceShare(t, id);
  if (id === "SALINAS") {
    const plan = 7400;
    const pace = 1.02 + 0.01 * Math.sin(t / 900_000);
    return {
      headline: "Ahead of plan",
      decisions: 1,
      pace,
      kpis: [
        { label: "Harvested today", value: plan * share * pace, unit: "kg", digits: 0, note: `${Math.round(pace * 100)} % of plan pace`, tone: "ok" },
        { label: "Ready · 7 days", value: 41.6, unit: "t", digits: 1, note: "From camera ripeness", tone: "luna" },
        { label: "Grade-A", value: 93.1, unit: "%", digits: 1, note: "Packhouse QA today", tone: "ok" },
      ],
    };
  }
  const plan = 1900;
  const pace = 0.91 + 0.008 * Math.sin(t / 700_000);
  return {
    headline: "Behind plan",
    decisions: 2,
    pace,
    kpis: [
      { label: "Harvested today", value: plan * share * pace, unit: "kg", digits: 0, note: `${Math.round(pace * 100)} % of plan pace`, tone: "warn" },
      { label: "Ready · 7 days", value: 9.8, unit: "t", digits: 1, note: "Greens at cut weight", tone: "luna" },
      { label: "Active towers", value: 84, unit: "/ 88", digits: 0, note: "4 down for cleaning", tone: "ok" },
    ],
  };
}

/** Local wall time at a site, from the demo clock. */
export function siteTime(id: SiteId, t = clockNow()) {
  return new Date(t + SITE_BY_ID[id].ahead * 3_600_000).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}
