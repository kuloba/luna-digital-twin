import { AnimatePresence, motion } from "motion/react";
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useBarrie } from "@/barrie/store";
import { type ClockMode, clockMode, setClockMode, type SiteKey, TIME_ZONE } from "@/lib/clock";
import { cn } from "@/lib/format";
import { loadWeather, type Moment, momentAt, PLACE, type SkyMode, skyWords, sunTimes, useSky, useSkyMode } from "@/sim/sky";
import { useTwin } from "@/sim/store";
import { useStudio } from "@/studio/state";
import { Segmented } from "./ui";

function iconFor({ weather: w, sun }: Moment): LucideIcon {
  const words = skyWords(w);
  if (words === "Thunderstorm") return CloudLightning;
  if (words.toLowerCase().includes("snow")) return CloudSnow;
  if (words === "Drizzle" || words === "Light rain") return CloudDrizzle;
  if (/rain|shower/i.test(words)) return CloudRain;
  if (words === "Fog") return CloudFog;
  if (words === "Overcast" || words === "Mostly cloudy") return Cloud;
  const up = sun.el > -0.8;
  if (words === "Partly cloudy") return up ? CloudSun : CloudMoon;
  return up ? Sun : Moon;
}

const POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const degrees = (t: number) => `${Math.round(t) || 0} °C`;

export const SKY_TABS: { value: SkyMode; label: string }[] = [
  { value: "real", label: "Sun and weather" },
  { value: "studio", label: "Studio light" },
];
export const CLOCK_TABS: { value: ClockMode; label: string }[] = [
  { value: "demo", label: "Demo day, 10:40" },
  { value: "site", label: "Time at the site" },
];

/** The weather at the site for the moment on view, and the sun and clock the twin is lit by. */
export function SkyChip() {
  const onPage = useStudio((s) => s.panel !== null);
  const at = useBarrie((s) => s.site);
  // The pages are Kent's records, live.
  const site: SiteKey = onPage ? "kent" : at;
  const days = useTwin((s) => s.viewDays);
  const viewDays = onPage || site === "barrie" ? 0 : days;
  const report = useSky((s) => s.reports[site]);
  const failed = useSky((s) => s.failed[site]);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Behind a page the scene is not running, so the readout asks for itself.
    void loadWeather(site);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void loadWeather(site);
      tick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(t);
  }, [site]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setOpen(false), button.current?.focus());
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const m = momentAt(site, viewDays);
  const known = m.source !== "none";
  const Icon = iconFor(m);
  const words = skyWords(m.weather);
  const label = known ? `${words}, ${degrees(m.weather.temp)} in ${PLACE[site].name}` : `Sun and weather in ${PLACE[site].name}`;
  return (
    <div ref={ref} onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)} data-sky-chip className="relative shrink-0">
      <button ref={button} type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open} aria-label={label} title={label} className={cn("flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] whitespace-nowrap text-ink-2 tabular transition-colors hover:bg-panel-3 hover:text-ink", open && "bg-panel-3 text-ink")}>
        <Icon className="size-[17px]" />
        {known ? <span className="max-[1180px]:hidden">{Math.round(m.weather.temp) || 0}°</span> : null}
      </button>
      <AnimatePresence>{open ? <SkyCard m={m} words={words} Icon={Icon} live={viewDays === 0} fetched={report?.fetched} failed={!!failed} /> : null}</AnimatePresence>
    </div>
  );
}

function SkyCard({ m, words, Icon, live, fetched, failed }: { m: Moment; words: string; Icon: LucideIcon; live: boolean; fetched?: number; failed: boolean }) {
  const mode = useSkyMode((s) => s.mode);
  const setMode = useSkyMode((s) => s.set);
  const w = m.weather;
  const { rise, set } = sunTimes(m.site, m.at);
  const local = (t?: number) => (t ? new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE[m.site] }) : "None today");
  const known = m.source !== "none";
  const facts: [string, string][] = [
    ...(known ? [["Wind", `${Math.round(w.wind)} km/h from the ${POINTS[Math.round(w.windFrom / 45) % 8]}`], ["Cloud", `${Math.round(w.cloud * 100)} %`], ...(w.snowDepth >= 0.005 ? [["Snow on the ground", `${Math.round(w.snowDepth * 100)} cm`]] : [])] as [string, string][] : []),
    ["Sunrise", local(rise)],
    ["Sunset", local(set)],
  ];
  const when = !known
    ? fetched
      ? "No weather for this date. The sun still follows the date and time."
      : failed
      ? "The weather can't be reached. The sun still follows the date and time."
      : "Getting the weather"
    : live
      ? m.source === "now"
        ? `Weather now, updated ${local(fetched)}`
        : "The weather can't be reached, so this is the last forecast for this hour."
      : `For the time on the timeline, ${new Date(m.at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "")}`;
  return (
    <motion.div role="dialog" aria-label="Sun and weather" initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.14 }} className="absolute top-12 right-0 w-[320px] origin-top-right p-4 text-left panel">
      <div className="text-[12.5px] font-medium text-ink">{PLACE[m.site].name}</div>
      <div className="mt-2 flex items-center gap-3">
        <Icon className="size-8 text-ink-2" strokeWidth={1.5} />
        <div>
          <div className="text-[22px] leading-tight text-ink tabular">{known ? degrees(w.temp) : "No reading"}</div>
          {known ? <div className="text-[12.5px] text-ink-2">{words}</div> : null}
        </div>
      </div>
      <dl className="mt-3 grid gap-1 text-[12.5px]">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right text-ink tabular">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11.5px] text-muted">{when}</p>
      <div className="my-3 h-px bg-line" />
      {m.site === "kent" ? (
        <>
          <div className="mb-1.5 text-[12.5px] font-medium text-ink">Light the twin with</div>
          <Segmented value={mode} options={SKY_TABS} onChange={setMode} />
        </>
      ) : (
        <p className="text-[12.5px] text-ink-2">This room has no windows, so its light follows the grow lights.</p>
      )}
      <div className="mt-3 mb-1.5 text-[12.5px] font-medium text-ink">Clock</div>
      <Segmented value={clockMode} options={CLOCK_TABS} onChange={setClockMode} />
      <p className="mt-1.5 text-[11.5px] text-muted">Changing the clock reopens the twin.</p>
      <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="mt-2 inline-block text-[11px] text-muted hover:text-ink">
        Weather data by Open-Meteo.com
      </a>
    </motion.div>
  );
}
