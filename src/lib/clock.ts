/**
 * The twin's clock.
 *
 *   demo   opens at 10:40 and runs in real time from there, so the day reads
 *          the same whenever it is viewed: harvest under way, the 14:00 truck
 *          loading, the morning brief.
 *   site   the real time of day at the site, wherever the viewer is.
 *
 * Everything on screen reads this one clock, the sun included. Changing it
 * reopens the app, because the day's records are laid out around it.
 */
export type ClockMode = "demo" | "site";
export type SiteKey = "kent" | "barrie";

export const TIME_ZONE: Record<SiteKey, string> = { kent: "America/Los_Angeles", barrie: "America/Toronto" };

const KEY = "luna.clock";
const OPEN_AT_MIN = 10 * 60 + 40;
const MIN = 60_000;

function read(): ClockMode {
  try {
    const q = new URLSearchParams(window.location.search).get("clock");
    if (q === "demo" || q === "site") return q;
    return window.localStorage.getItem(KEY) === "site" ? "site" : "demo";
  } catch {
    return "demo";
  }
}

export const clockMode = read();

export function setClockMode(mode: ClockMode) {
  if (mode === clockMode) return;
  try {
    window.localStorage.setItem(KEY, mode);
  } catch {
    // Private windows: the address below still carries it.
  }
  const u = new URL(window.location.href);
  if (u.searchParams.has("clock")) u.searchParams.set("clock", mode);
  window.history.replaceState(window.history.state, "", u);
  window.location.reload();
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** Minutes a time zone is ahead of UTC at an instant. */
function zoneOffset(tz: string, at: number) {
  let f = formats.get(tz);
  if (!f) formats.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, +x.value]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at / MIN) * MIN) / MIN);
}

const viewerOffset = (at: number) => -new Date(at).getTimezoneOffset();

const start = new Date();
const demoShift = (OPEN_AT_MIN - (start.getHours() * 60 + start.getMinutes())) * MIN - start.getSeconds() * 1000;

/** How far to move the real time so that it reads, in the viewer's own zone, as the site's wall clock. Looked up afresh each minute, so clock changes on either side come out right. */
const shifts = new Map<SiteKey, { minute: number; by: number }>();
function siteShift(site: SiteKey, now: number) {
  const minute = Math.floor(now / MIN);
  let s = shifts.get(site);
  if (s?.minute !== minute) {
    const wall = new Date(minute * MIN + zoneOffset(TIME_ZONE[site], now) * MIN);
    const shown = new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(), wall.getUTCHours(), wall.getUTCMinutes()).getTime();
    shifts.set(site, (s = { minute, by: shown - minute * MIN }));
  }
  return s.by;
}

const nowAt = (site: SiteKey) => {
  const now = Date.now();
  return now + (clockMode === "demo" ? demoShift : siteShift(site, now));
};

export const clockNow = () => nowAt("kent");
/** Barrie's clock. The demo day opens at 10:40 there too; on real time it is three hours ahead of Kent. */
export const barrieNow = () => nowAt("barrie");

/** The real instant at which the site's wall clock shows what `at` shows on screen (screen times are written in the viewer's own zone). */
export function instantAt(site: SiteKey, at: number) {
  const wall = at + viewerOffset(at) * MIN;
  const guess = wall - zoneOffset(TIME_ZONE[site], wall) * MIN;
  return wall - zoneOffset(TIME_ZONE[site], guess) * MIN;
}
