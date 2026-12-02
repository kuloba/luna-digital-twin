import { formatKg, formatNumber } from "@/lib/format";
import { summarise } from "./cv";
import { inBand } from "./metrics";
import { ZONE_BY_ID } from "./layout";
import { watchList, type WatchItem } from "./luna";
import type { Asset, Batch, Metric, SimState, ZoneId } from "./types";

/**
 * The brief for one zone. When a grower flies into a room, the panel beside
 * it should talk about that room: its headline, its readings, its alerts,
 * its batches and the tanks that feed it, all composed from live state.
 */

export const zoneAssets = (s: SimState, zone: ZoneId) => Object.values(s.assets).filter((a) => a.zoneId === zone);

/** Batches whose current stage sits on equipment in this zone. */
export function zoneBatches(s: SimState, zone: ZoneId): Batch[] {
  return Object.values(s.batches).filter((b) => {
    const visit = b.route.find((v) => v.status === "ACTIVE");
    return visit?.assetIds.some((id) => s.assets[id]?.zoneId === zone);
  });
}

/** Tanks in the fertigation yard that feed a zone (the yard itself shows all of them). */
export const ZONE_TANKS: Partial<Record<ZoneId, string[]>> = {
  V1: ["TANK-A", "TANK-B", "TANK-ACID", "MIX-01"],
  V2: ["TANK-A", "TANK-B", "TANK-ACID", "MIX-01"],
  GH: ["TANK-A", "TANK-B", "MIX-01", "CO2-01", "BUF-01", "DRAIN-01"],
  PROP: ["RAIN-01", "MIX-01"],
  UTIL: ["RAIN-01", "TANK-A", "TANK-B", "TANK-ACID", "MIX-01", "DRAIN-01", "CO2-01", "BUF-01"],
};

/** The assets whose readings stand for the zone, and the metrics worth a column. */
export const ZONE_READINGS: Record<ZoneId, { ids: string[]; keys: Metric["key"][] }> = {
  PROP: { ids: ["GERM-01", "GERM-02", "GERM-03"], keys: ["temp", "rh", "germination"] },
  V1: { ids: ["V1"], keys: ["temp", "rh", "vpd", "co2", "ppfd", "dli"] },
  V2: { ids: ["V2"], keys: ["temp", "rh", "vpd", "co2", "ppfd", "dli"] },
  GH: { ids: ["G1", "G2", "G3"], keys: ["temp", "rh", "vpd"] },
  HARV: { ids: ["HRV-01", "HRV-02", "CUT-01"], keys: ["throughput", "cycleTime", "load"] },
  QA: { ids: ["QA-01", "QA-02", "QA-03"], keys: ["passRate", "rejectRate", "weightDev"] },
  PACK: { ids: ["WASH-01", "SEAL-01"], keys: ["throughput", "waterTemp", "cycleTime"] },
  COLD: { ids: ["CR-1", "CR-2"], keys: ["temp", "rh", "load"] },
  UTIL: { ids: ["MIX-01", "DRAIN-01", "RAIN-01"], keys: ["level", "ec", "ph"] },
};

/** Watch items from either desk that sit in this zone: the zone view shows everything in the room. */
export function zoneWatch(s: SimState, zone: ZoneId): WatchItem[] {
  const seen = new Set<string>();
  return [...watchList(s, "GROWER"), ...watchList(s, "MANAGER")].filter((w) => {
    if (seen.has(w.assetId) || s.assets[w.assetId]?.zoneId !== zone) return false;
    seen.add(w.assetId);
    return true;
  });
}

const lower = (t: string) => (t.charAt(0).toLowerCase() + t.slice(1)).replace(/ · /g, ", ");
const num = (m?: Metric) => (m ? formatNumber(m.value, m.precision) : "—");
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** One sentence that answers "what's going on in here", with chips for the things it names. */
export function zoneHeadline(s: SimState, zone: ZoneId): string {
  const a = (id: string) => s.assets[id] as Asset | undefined;
  switch (zone) {
    case "V1":
    case "V2": {
      const room = a(zone)!;
      const towers = zoneAssets(s, zone).filter((t) => t.kind === "TOWER");
      const growing = towers.filter((t) => t.status === "ACTIVE").length;
      const idle = towers.length - growing;
      const vpd = room.metrics.vpd!;
      const hvac = a(`HVAC-${zone}`)!;
      return `${growing} of ${towers.length} towers growing${idle ? `, ${idle} being sanitised` : ""}. VPD **${num(vpd)} kPa**, ${inBand(vpd) ? "in band" : `outside its ${formatNumber(vpd.low, 2)}–${formatNumber(vpd.high, 2)} band`}. [[HVAC-${zone}]] ${lower(hvac.activity)}.`;
    }
    case "PROP": {
      const seeder = a("SEED-01")!;
      const germ = ["GERM-01", "GERM-02", "GERM-03"].map((id) => a(id)!.metrics.germination!.value);
      return `[[SEED-01]] has sown **${formatNumber(Number(seeder.detail?.sownToday ?? 0))} cells** today and is on ${String(seeder.detail?.nextBatch ?? "").split(" · ")[0] ? `[[${String(seeder.detail?.nextBatch).split(" · ")[0]}]]` : "the next batch"}. Germination averages **${formatNumber(avg(germ), 1)} %** across three chambers.`;
    }
    case "GH": {
      const g1 = summarise(Object.values(s.cv.G1.plants), "TOMATO");
      const g2 = summarise(Object.values(s.cv.G2.plants), "TOMATO");
      const g3 = summarise(Object.values(s.cv.G3.plants), "CUCUMBER");
      const pests = [g1, g2, g3].reduce((n, x) => n + x.pestPlants, 0);
      return `Cameras see **${formatNumber(g1.plants + g2.plants + g3.plants)} plants** across [[G1]], [[G2]] and [[G3]]. In the next 7 days **${formatKg(g1.readyKg7d + g2.readyKg7d)}** of tomatoes ripen and **${formatKg(g3.readyKg7d)}** of cucumbers reach pick size${pests ? `; ${formatNumber(pests)} plants show pest pressure` : ""}.`;
    }
    case "HARV": {
      const amrs = Object.values(s.assets).filter((r) => r.kind === "AMR");
      const moving = amrs.filter((r) => r.status === "ACTIVE").length;
      const h1 = a("HRV-01")!;
      const h2 = a("HRV-02")!;
      const act = (t: string) => lower(t).replace(/, ([A-Z]{3}-\d{4})\b/, " [[$1]]");
      return `[[HRV-01]] ${act(h1.activity)}; [[HRV-02]] ${act(h2.activity)}. ${moving} of ${amrs.length} AMRs moving, line at **${formatNumber(s.kpis.traysPerHour)} trays/h**.`;
    }
    case "QA": {
      const pass = a("QA-02")!.metrics.passRate!;
      const swab = a("QA-03")!;
      return `Grade-A pass **${num(pass)} %** on [[LET-1119]]. ${swab.detail?.pending ?? 0} pathogen swabs pending, next result at ${swab.detail?.nextResult ?? "—"}; ${lower(String(swab.detail?.lastPositive ?? ""))}.`;
    }
    case "PACK": {
      const seal = a("SEAL-01")!;
      return `[[SEAL-01]] has packed **${formatNumber(Number(seal.detail?.packedToday ?? 0))}** ${String(seal.detail?.format ?? "units")} today. [[WASH-01]] ${lower(a("WASH-01")!.activity)}, sanitiser ${a("WASH-01")!.detail?.sanitiser ?? "—"}.`;
    }
    case "COLD": {
      const rooms = ["CR-1", "CR-2"].map((id) => `[[${id}]] ${a(id)!.detail?.pallets}/${a(id)!.detail?.capacity} pallets at ${num(a(id)!.metrics.temp)} °C`);
      const trucks = ["TRK-1", "TRK-2", "TRK-3"].map((id) => `[[${id}]] ${a(id)!.activity.replace("Loading · ", "")}`);
      return `${rooms.join(", ")}. Trucks loading: ${trucks.join(", ")}.`;
    }
    case "UTIL": {
      const tanks = zoneAssets(s, "UTIL").filter((t) => t.detail?.daysLeft !== undefined).sort((x, y) => Number(x.detail!.daysLeft) - Number(y.detail!.daysLeft));
      const low = tanks[0];
      return `Eight tanks feed the site. Shortest runway: [[${low.id}]] at **${low.detail!.daysLeft} days**. [[MIX-01]] ${lower(a("MIX-01")!.activity)}.`;
    }
  }
}

export interface ZoneSummary {
  name: string;
  short: string;
  headline: string;
  running: number;
  idle: number;
  watch: number;
  alerts: number;
}

export function zoneSummary(s: SimState, zone: ZoneId): ZoneSummary {
  const z = ZONE_BY_ID[zone];
  const assets = zoneAssets(s, zone).filter((a) => a.kind !== "ROW");
  return {
    name: z.name,
    short: z.short,
    headline: zoneHeadline(s, zone),
    running: assets.filter((a) => a.status === "ACTIVE" || a.status === "OK").length,
    idle: assets.filter((a) => a.status === "IDLE" || a.status === "CHARGING").length,
    watch: assets.filter((a) => a.status === "WATCH" || a.status === "ALERT" || a.status === "OFFLINE").length,
    alerts: s.alerts.filter((x) => x.zoneId === zone && x.status === "OPEN").length,
  };
}
