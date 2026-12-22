import type { TimelineEvent } from "./timetravel";
import type { HeatMetric, Lens, ToolKey, ToolSettingsMap } from "./tools";

/**
 * What the time bar is about when the dock has a tool open: the events worth
 * seeing for that lens or heat map (pests, humidity, ripeness, tanks...).
 * With no particular topic the bar keeps to the most impactful events.
 */

export type Topic = "impact" | "pests" | "ripeness" | "growth" | "yield" | "rh" | "temp" | "vpd" | "co2" | "ppfd" | "robots" | "quality" | "dispatch" | "tanks";

export const TOPIC_LABEL: Record<Topic, string> = {
  impact: "What matters",
  pests: "Pests",
  ripeness: "Ripeness",
  growth: "Growth",
  yield: "Yield",
  rh: "Humidity",
  temp: "Temperature",
  vpd: "VPD",
  co2: "CO₂",
  ppfd: "Light",
  robots: "Robots",
  quality: "Quality",
  dispatch: "Cold chain",
  tanks: "Tanks",
};

/** The topic the open dock tool is showing. */
export function topicOf(tool: ToolKey, settings: ToolSettingsMap): Topic {
  const s = settings[tool] ?? {};
  const lens = (s as { lens?: Lens }).lens;
  const heat = (s as { heat?: HeatMetric | null }).heat;
  switch (tool) {
    case "rows":
      return lens ?? "ripeness";
    case "forecast":
      return lens === "ripeness" ? "ripeness" : "yield";
    case "climate":
      return heat ?? "vpd";
    case "towers":
      return heat ?? "ppfd";
    case "robots":
    case "quality":
    case "dispatch":
    case "tanks":
      return tool;
    default:
      return "impact";
  }
}

/** Words that tie the bar's general events to a topic. */
const KEYWORDS: Record<Topic, RegExp> = {
  impact: /.^/,
  pests: /pest|whitefly|thrips|mite|aphid|beneficial|trap/i,
  ripeness: /ripe|colour|pick|truss/i,
  growth: /growth|stem|truss set|leaf|spac/i,
  yield: /yield|kg|harvest|pick/i,
  rh: /humid|rh\b|condens|dew|botrytis|dehumid/i,
  temp: /°C|temp|heat|cool|frost|warm/i,
  vpd: /vpd|humid|dry|transpir/i,
  co2: /co₂|co2|dosing/i,
  ppfd: /light|ppfd|lamp|led|dli|shade|screen/i,
  robots: /robot|amr|harvester|blade|charge/i,
  quality: /qa|grade|swab|lot|reject|checkweigh/i,
  dispatch: /cold|cr-\d|truck|trk|dispatch|dock|door|load/i,
  tanks: /tank|stock [ab]|dosing|ec\b|ph\b|irrigat|feed/i,
};

export const matchesTopic = (e: TimelineEvent, t: Topic) => t !== "impact" && KEYWORDS[t].test(`${e.title} ${e.note}`);

type Spec = [day: number, hour: number, hours: number, severity: TimelineEvent["severity"], title: string, note: string, assetId: string];

/** Notable moments per topic, in days from today (negative: recorded). */
const SPECS: Partial<Record<Topic, Spec[]>> = {
  pests: [
    [-11, 22, 0, "WARNING", "Whitefly hotspot found · G2 row 7", "Scout bot night scan, 31 adults per sticky card.", "G2-R07"],
    [-10, 9, 0, "INFO", "Encarsia released · G2 rows 5–9", "12,000 wasps; the usual follow-up.", "G2"],
    [-4, 23, 0, "INFO", "Whitefly back under threshold · G2", "Cards down to 6 per week.", "G2"],
    [-2, 22, 0, "WARNING", "Thrips on the rise · G1 trap line", "Blue cards up 40 % in a week.", "G1"],
    [2, 22, 0, "WARNING", "Thrips pressure forecast to peak · G1", "Warm nights favour them; release Amblyseius before Friday.", "G1"],
    [6, 9, 0, "INFO", "Scheduled beneficials drop · all compartments", "Standing weekly release.", "GH"],
  ],
  ripeness: [
    [-6, 7, 0, "INFO", "G1 colour-up ahead of plan", "Cameras: 14 % more trusses at stage 4+.", "G1"],
    [-1, 7, 0, "WARNING", "G2 ripening 0.3 trusses behind", "Light-limited week; picks pushed a day.", "G2"],
    [1, 7, 0, "INFO", "Peak ripe count · G1", "About 5.4 t ripe within 7 days.", "G1"],
    [4, 7, 0, "WARNING", "Ripe glut forecast · G1 + G3 same day", "Crew short by 2 pickers on Saturday.", "G3"],
  ],
  growth: [
    [-9, 12, 0, "INFO", "Stem growth 21 cm/week · G1", "On recipe.", "G1"],
    [-3, 12, 0, "WARNING", "Head thinning · G2 rows 2–4", "Low light; raise day temperature 0.5 °C.", "G2"],
    [3, 12, 0, "INFO", "Lowering and deleafing pass · G1", "Crew pass, about 2 days.", "G1"],
  ],
  yield: [
    [-7, 18, 0, "INFO", "Week 49 harvest 6.1 t · 4 % over plan", "Best week this quarter.", "GH"],
    [-2, 18, 0, "WARNING", "G2 yield 8 % under forecast", "Fewer, smaller fruit after the dull week.", "G2"],
    [5, 18, 0, "INFO", "Week 51 forecast 5.8 t", "Yield model, 88 % sure.", "GH"],
  ],
  rh: [
    [-3, 4, 3, "WARNING", "Dew point within 1 °C at dawn · G3", "Pipe heat raised early; no condensation logged.", "G3"],
    [2, 3, 5, "WARNING", "Humid night forecast · glasshouse", "Fog outside; plan a minimum pipe and a vent gap.", "GH"],
  ],
  temp: [
    [-8, 15, 3, "WARNING", "V2 ran 1.8 °C warm · afternoon", "HVAC-V2 at full; lights dimmed 10 %.", "V2"],
    [-1, 2, 2, "WARNING", "G1 night 2.1 °C under setpoint", "Pipe heating caught up by morning.", "G1"],
    [3, 14, 4, "WARNING", "Clear-sky heat forecast · glasshouse", "Screens to 30 % from 11:00.", "GH"],
  ],
  vpd: [
    [-5, 14, 4, "WARNING", "VPD above 1.4 kPa · G3 afternoon", "Misting ran 3 cycles.", "G3"],
    [3, 13, 5, "WARNING", "Dry afternoon forecast · VPD 1.5 kPa", "Clear sky; screens and misting planned.", "GH"],
  ],
  co2: [
    [-6, 11, 0, "INFO", "CO₂ tank refilled · 18 t", "Delivery on time.", "CO2-01"],
    [-2, 12, 3, "WARNING", "CO₂ fell to 520 ppm · vents wide", "Dosing capped while vents over 40 %.", "GH"],
    [2, 9, 1, "INFO", "CO₂ delivery", "Scheduled.", "CO2-01"],
  ],
  ppfd: [
    [-4, 6, 0, "WARNING", "Lamp bank fault · V1 rack C", "6 % of LEDs dark for 5 h; fixed same day.", "V1"],
    [-1, 12, 0, "INFO", "DLI 14.2 mol · lowest this month · glasshouse", "Dull day; supplementary light on 2 h longer.", "GH"],
    [3, 11, 4, "INFO", "Shade screen 30 % · clear sky", "Planned.", "GH"],
  ],
  robots: [
    [-6, 10, 0, "WARNING", "HRV-02 blade wear · swapped", "Cut quality dipped 3 % before the swap.", "HRV-02"],
    [-2, 14, 1, "WARNING", "AMR-03 stuck at G2 rail end · 48 min", "Bumper cleared by crew.", "AMR-03"],
    [1, 6, 2, "INFO", "Fleet firmware update · overnight", "All AMRs, staggered.", "AMR-01"],
    [4, 9, 0, "INFO", "HRV-01 service due", "500 blade hours.", "HRV-01"],
  ],
  quality: [
    [-5, 11, 0, "WARNING", "Lot LET-1112 · 4 % rejects for tipburn", "Graded down; cause traced to V2 warm afternoon.", "QA-02"],
    [-1, 15, 0, "INFO", "Micro swabs clear · all lines", "Weekly panel.", "QA-03"],
    [1, 10, 0, "INFO", "Customer audit · Cascade Fresh", "Paperwork ready.", "QA-01"],
  ],
  dispatch: [
    [-3, 9, 0, "INFO", "TRK-1 left 12 min early", "All 610 cases loaded.", "TRK-1"],
    [0.5, 14, 0, "INFO", "TRK-2 loads Cascade Fresh order", "1,240 cases.", "TRK-2"],
    [3, 11, 0, "WARNING", "Dock 2 door seal due for replacement", "Leak adds 0.4 °C to CR-2 at loading.", "CR-2"],
  ],
  tanks: [
    [-9, 8, 0, "INFO", "Stock A refilled", "Back to 96 %.", "TANK-A"],
    [-4, 13, 2, "WARNING", "EC drifted 0.3 high · irrigation mix", "Sensor recalibrated.", "MIX-01"],
    [2, 9, 0, "INFO", "Acid tank top-up", "Planned.", "TANK-ACID"],
  ],
};

/** The extra events a topic brings to the bar. */
export function topicEvents(t: Topic, now: number): TimelineEvent[] {
  const mid = new Date(now);
  mid.setHours(0, 0, 0, 0);
  return (SPECS[t] ?? []).map(([day, hour, hours, severity, title, note, assetId], i) => {
    const d = (mid.getTime() + Math.trunc(day) * 86_400_000 + hour * 3_600_000 - now) / 86_400_000;
    const end = d + hours / 24;
    return { id: `tp-${t}-${i}`, d, end, peak: d + (end - d) * 0.4, severity, kind: end < 0 ? "history" : severity === "INFO" ? "planned" : "forecast", title, note, assetId };
  });
}

/* ------------------------------------------------------------------ */
/* What kind of thing happened                                          */
/* ------------------------------------------------------------------ */

export type EvType = "sow" | "growth" | "pest" | "temp" | "humidity" | "light" | "co2" | "water" | "task" | "harvest" | "quality" | "cold" | "ship" | "robot" | "scan";

export const EV_TYPE_LABEL: Record<EvType, string> = {
  sow: "Sowing",
  growth: "Growth",
  pest: "Pest",
  temp: "Temperature",
  humidity: "Humidity",
  light: "Light",
  co2: "CO₂",
  water: "Water and feed",
  task: "Task",
  harvest: "Harvest",
  quality: "Quality",
  cold: "Cold chain",
  ship: "Dispatch",
  robot: "Robot",
  scan: "Camera scan",
};

const LIFE_TYPE: Record<string, EvType> = {
  sow: "sow", germ: "growth", transplant: "task", set: "growth", pick1: "harvest", pest: "pest", deleaf1: "task", deleaf2: "task", climate: "temp", peak: "harvest",
  space: "task", tipburn: "humidity", cvscan: "scan", harvest: "harvest", qa: "quality", pack: "cold", ship: "ship", scan: "scan",
};

const TYPE_WORDS: [EvType, RegExp][] = [
  ["pest", /pest|whitefly|thrips|mite|aphid|beneficial|encarsia|trap/i],
  ["humidity", /humid|condens|dew|botrytis|dehumid|tipburn|fog/i],
  ["cold", /cold|cr-\d|door|core temp/i],
  ["temp", /°C|temp|heat|cool|frost|warm|night .* under/i],
  ["light", /light|ppfd|lamp|led|dli|shade|screen/i],
  ["co2", /co₂|co2/i],
  ["water", /tank|stock [ab]|dosing|\bec\b|\bph\b|irrigat|feed|acid/i],
  ["robot", /robot|amr|harvester|blade|firmware|hrv-/i],
  ["quality", /\bqa\b|grade|swab|lot |reject|audit|checkweigh/i],
  ["ship", /truck|trk-|dispatch|loads|loading|left .* early/i],
  ["harvest", /harvest|pick|ripe|yield|glut|kg/i],
  ["growth", /growth|stem|truss|head thinning|germinat|emergence|propagation|canopy/i],
  ["scan", /scan|camera/i],
];

/** The kind of thing an event is about, for its icon. */
export function evType(e: TimelineEvent): EvType {
  if (e.id.startsWith("bm-")) {
    const k = e.id.split("-").pop()!;
    if (LIFE_TYPE[k] && k !== "scan") return LIFE_TYPE[k];
  }
  if (e.id.startsWith("pl-")) return /harvest|pick|cut/i.test(e.title) ? "harvest" : /scan/i.test(e.title) ? "scan" : /load|depart/i.test(e.title) ? "ship" : "task";
  const text = `${e.title} ${e.note}`;
  return TYPE_WORDS.find(([, re]) => re.test(text))?.[0] ?? "task";
}

/** How much an event deserves a place on the bar when there isn't room for everything (higher wins). */
export function importance(e: TimelineEvent): number {
  const sev = e.severity === "CRITICAL" ? 4 : e.severity === "WARNING" ? 3 : 1;
  if (e.id.startsWith("bm-")) {
    const k = e.id.split("-").pop()!;
    if (["sow", "transplant", "harvest", "qa", "ship"].includes(k)) return Math.max(sev, 2.5);
    if (["set", "pick1", "peak", "pack"].includes(k)) return Math.max(sev, 1.5);
    if (k === "scan") return 0.5;
  }
  if (e.id.startsWith("pl-")) return 0.3;
  if (e.id.startsWith("al-")) return sev + 0.5;
  return sev;
}
