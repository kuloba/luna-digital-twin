import { Download, Droplets, Factory, Lightbulb, Refrigerator, Snowflake, Sun, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { formatNumber } from "@/lib/format";
import { useTwin } from "@/sim/store";
import { BAND_HOURS, BAND_LABEL, CANOPY_PER_TOWER_M2, EXAMPLE_TARIFF, GLASS_AREA_M2, GLASS_COMPARTMENTS, GLASS_KW, GLASS_PPFD, GLASS_WINDOW, LED_EFFICACY, TYPICAL_DAY_KWH, USES, USE_LABEL, dayModel, glassShift, heatSeries, hourLabel, litWindow, type Band, type Tariff, type Use } from "@/studio/data/energy";
import { BarChart, Btn, Entity, GroupHead, LineChart, ListRow, Page, SectionTitle, StatStrip, downloadCsv, type BarDatum } from "@/studio/kit";
import { useOps } from "@/studio/ops";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

const ICON: Record<Use, ReactNode> = {
  glass: <Sun />,
  lights: <Lightbulb />,
  cooling: <Snowflake />,
  cold: <Refrigerator />,
  pumps: <Droplets />,
  line: <Factory />,
};

const n0 = (v: number) => formatNumber(v, 0);
const n1 = (v: number) => formatNumber(v, 1);
const dollars = (v: number) => `$${formatNumber(v, 0)}`;
const DRAFT_PREFIX = "Move glasshouse lights to ";

/** Parses the three rate fields; anything that is not a positive number falls back to the example. */
function parseRates(raw: Record<Band, string>): Tariff {
  const pick = (k: Band) => {
    const x = Number(raw[k]);
    return raw[k].trim() !== "" && Number.isFinite(x) && x >= 0 ? x : EXAMPLE_TARIFF[k];
  };
  return { peak: pick("peak"), mid: pick("mid"), off: pick("off") };
}

/** Energy: how much, where, when, and what to shift. Every live figure comes from the sim (see data/energy.ts). */
export default function Energy({ onClose }: PageProps) {
  const sim = useTwin((s) => s.sim);
  const now = clockNow();
  const [raw, setRaw] = useState<Record<Band, string>>({ peak: String(EXAMPLE_TARIFF.peak), mid: String(EXAMPLE_TARIFF.mid), off: String(EXAMPLE_TARIFF.off) });
  const queued = useOps((st) => st.tasks.some((t) => t.source === "plan" && t.status !== "done" && t.title.startsWith(DRAFT_PREFIX)));
  const tariff = parseRates(raw);

  const day = dayModel(sim, tariff, now);
  const lit = litWindow(sim);
  const heat = heatSeries(sim, now, lit);
  const kwhPerKg = sim.kpis.yieldTodayKg > 0 ? sim.kpis.energyKwh / sim.kpis.yieldTodayKg : 0;
  const typicalPerKg = TYPICAL_DAY_KWH / sim.kpis.yieldPlanKg;
  const level = sim.assets["BUF-01"]?.metrics.level?.value ?? 0;

  const shift = glassShift(tariff);
  const glassPct = Math.round(day.shareByUse[USES.indexOf("glass")] * 100);
  const costliest = day.costliestHour;
  const usesSorted = USES.map((u, i) => ({ u, kwh: day.todayByUse[i], share: day.shareByUse[i] })).sort((a, b) => b.kwh - a.kwh);

  const bars: BarDatum[] = day.rows.map((r) => ({ label: String(r.h).padStart(2, "0"), value: r.today ?? 0, compare: r.typical }));

  const addDraft = () => {
    const d = new Date(clockNow());
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    useOps.getState().addTask({
      title: `${DRAFT_PREFIX}${shift.label}`,
      kind: "crop work",
      target: "GH",
      dueAt: d.getTime(),
      estMin: 30,
      source: "plan",
      note: `Glasshouse lights on ${shift.label}, instead of ${hourLabel(GLASS_WINDOW[0])} to ${hourLabel(GLASS_WINDOW[1])}. The same ${n0(shift.litHours)} hours of light. Saves ${dollars(shift.saving)} a day on the example tariff.`,
    });
  };

  const exportDay = () => {
    downloadCsv(
      "energy-today",
      [["Hour", "Today kWh", "Typical day kWh", "Today cost $"], ...day.rows.map((r) => [hourLabel(r.h), r.today == null ? "" : n1(r.today), n1(r.typical), r.todayCost == null ? "" : formatNumber(r.todayCost, 2)])],
    );
  };

  const rate = (k: Band) => (
    <label key={k} className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-ink-2">{BAND_LABEL[k]}</span>
      <span className="flex h-9 items-center gap-2 rounded-[10px] bg-panel px-3 ring-1 ring-line-2 ring-inset focus-within:ring-select-line">
        <span className="text-[13px] text-muted">$</span>
        <input
          inputMode="decimal"
          aria-label={`${BAND_LABEL[k]} rate, dollars per kWh`}
          value={raw[k]}
          onChange={(e) => setRaw((r) => ({ ...r, [k]: e.target.value }))}
          className="min-w-0 flex-1 bg-transparent font-mono text-[13px] tabular-nums text-ink outline-none"
        />
        <span className="text-[12px] text-muted">per kWh</span>
      </span>
      <span className="text-[11.5px] text-muted">{BAND_HOURS[k]}</span>
    </label>
  );

  return (
    <Page
      icon={<Zap className="size-5" />}
      title="Energy"
      meta="Power, heat and CO₂"
      onClose={onClose}
      right={
        <Btn kind="quiet" onClick={exportDay} icon={<Download />}>
          Download day
        </Btn>
      }
    >
      <div className="flex flex-col gap-6 px-6 py-5">
        <div>
          <p className="text-[15px] leading-relaxed text-ink">
            {shift.saving > 0 ? (
              <>
                Move the glasshouse lights off the {hourLabel(16)} to {hourLabel(20)} peak to save <span className="font-mono tabular-nums">{dollars(shift.saving)}</span> a day.
              </>
            ) : (
              "No light shift saves money on this tariff."
            )}
          </p>
          <p className="mt-1.5 text-[13px] text-muted">Glasshouse lights are {glassPct} % of today's power.</p>
        </div>

        <StatStrip
          items={[
            { label: "Used since midnight", value: n0(day.todayTotal), unit: "kWh" },
            { label: "Per kg harvested", value: n1(kwhPerKg), unit: "kWh/kg", hint: `Typical day ${n1(typicalPerKg)}` },
            { label: "Cost so far", value: dollars(day.costSoFar), hint: "Example tariff" },
            { label: "Heat stored", value: n1(heat.nowMwh), unit: "MWh", hint: `${n0(level)} % full` },
          ]}
        />

        <div className="grid gap-8 xl:grid-cols-2">
          {/* Left: where, and when, against a typical day */}
          <div className="flex min-w-0 flex-col gap-6">
            <section>
              <SectionTitle>Where it goes</SectionTitle>
              <GroupHead label="Today" figure={`${n0(day.todayTotal)} kWh`} />
              <div className="flex flex-col">
                {usesSorted.map(({ u, kwh, share }) => (
                  <ListRow key={u} leading={ICON[u]} title={USE_LABEL[u]} value={`${n0(kwh)} kWh`} meter={share} />
                ))}
              </div>
              <details className="mt-3 text-[12.5px] text-muted">
                <summary className="cursor-pointer rounded-[6px] py-1 text-ink-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-select-line">How these are worked out</summary>
                <ul className="mt-2 flex flex-col gap-2 leading-relaxed">
                  <li>
                    The total is the site's electric reading since midnight. Each use takes its share of the loads running now, applied to that total.
                  </li>
                  <li>
                    Glasshouse lights: {GLASS_COMPARTMENTS} compartments × {n0(GLASS_AREA_M2)} m² × {n0(GLASS_PPFD)} µmol/m²/s at {n1(LED_EFFICACY)} µmol/J, which is {n0(GLASS_KW)} kW when on. Lit {hourLabel(GLASS_WINDOW[0])} to {hourLabel(GLASS_WINDOW[1])}, 18 h, a daily light sum of {n1((GLASS_PPFD * 18 * 3600) / 1e6)} mol/m² (assumed: a dark December day, so the lamps carry the whole light sum).
                  </li>
                  <li>
                    LEDs: live PPFD on each tower with a batch, times {n1(CANOPY_PER_TOWER_M2)} m² of canopy per tower, over {n1(LED_EFFICACY)} µmol/J fixture efficacy (assumed). Lit {hourLabel(lit[0])} to {hourLabel(lit[1])} in V1 and V2.
                  </li>
                  <li>
                    Cooling: <Entity id="HVAC-V1" /> and <Entity id="HVAC-V2" /> metered power, plus three glasshouse fan sets at 3.5 kW (assumed).
                  </li>
                  <li>
                    Cold rooms: <Entity id="CR-1" /> and <Entity id="CR-2" /> by floor area at 0.03 kW per m² (assumed).
                  </li>
                  <li>
                    Pumps: <Entity id="MIX-01" /> outflow at 35 m head and 50 % efficient, the dosing pumps at 6 m head, and the drain UV at 1.2 kW (assumed).
                  </li>
                  <li>
                    Line: each machine's typical draw when running (assumed), <Entity id="AMR-01" label="10 tray movers" /> at 0.4 kW each, and the <Entity id="EDGE-01" label="LUNA edge node" /> as metered.
                  </li>
                </ul>
              </details>
            </section>

            <section>
              <SectionTitle>Today against a typical day</SectionTitle>
              <BarChart bars={bars} unit="kWh" height={220} />
              <p className="mt-3 text-[13px] text-ink-2">
                {day.vsTypicalPct >= 0 ? "Ahead of" : "Behind"} a typical day by{" "}
                <span className="font-mono tabular-nums">{n0(Math.abs(day.vsTypicalPct))} %</span> at this hour, when a typical day has used{" "}
                <span className="font-mono tabular-nums">{n0(day.typicalAtNow)} kWh</span>.
              </p>
              <p className="mt-1.5 text-[13px] text-muted">
                Per kg: <span className="font-mono tabular-nums text-ink-2">{n1(kwhPerKg)} kWh</span> today, a typical day at plan (
                <span className="font-mono tabular-nums">{n0(sim.kpis.yieldPlanKg)} kg</span>) <span className="font-mono tabular-nums text-ink-2">{n1(typicalPerKg)} kWh</span>.
              </p>
            </section>

            <details className="group">
              <summary className="flex cursor-pointer list-none items-end justify-between gap-3 pb-2.5 outline-none focus-visible:ring-2 focus-visible:ring-select-line">
                <h3 className="studio-serif text-[22px] leading-tight tracking-[-0.01em] text-ink">Example tariff</h3>
                <span className="pb-1 text-[12.5px] text-muted group-open:hidden">Change the rates</span>
              </summary>
              <div className="grid grid-cols-3 gap-3">{(["peak", "mid", "off"] as Band[]).map(rate)}</div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-[12px] text-muted">An example rate, not a real tariff. Replace it with your own.</p>
                <Btn kind="ghost" onClick={() => setRaw({ peak: String(EXAMPLE_TARIFF.peak), mid: String(EXAMPLE_TARIFF.mid), off: String(EXAMPLE_TARIFF.off) })}>
                  Reset
                </Btn>
              </div>
              <p className="mt-3 text-[12.5px] text-muted">
                CO₂ dosing is gas, not kWh, so it is not in the split. <Entity id="CO2-01" label="CO₂-01" /> doses <span className="font-mono tabular-nums text-ink-2">42 kg/h</span>.
              </p>
            </details>
          </div>

          {/* Right: heat, then the peak and what to shift */}
          <div className="flex min-w-0 flex-col gap-6">
            <section>
              <SectionTitle>Heat buffer, next 24 hours</SectionTitle>
              <LineChart series={[{ id: "heat", label: "Stored heat", values: heat.mwh }]} labels={heat.labels} unit="MWh" height={200} />
              <dl className="mt-3 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2 text-[13px]">
                <dt className="text-muted">Stored now</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {n1(heat.nowMwh)} MWh, {n0(level)} % full
                </dd>
                <dt className="text-muted">Full at</dt>
                <dd className="text-ink">{heat.fullAt ? `${heat.fullAt}, after which CHP heat is spare` : "Not full in the next 24 hours"}</dd>
                <dt className="text-muted">Lowest</dt>
                <dd className="text-ink">
                  <span className="font-mono tabular-nums">
                    {n1(heat.low.mwh)} MWh, {n0((heat.low.mwh / heat.fullMwh) * 100)} %
                  </span>{" "}
                  at {heat.low.at}, never below zero
                </dd>
              </dl>
            </section>

            <section>
              <SectionTitle>Peak and what to shift</SectionTitle>
              <p className="text-[13px] text-ink-2">
                The costliest hour on a typical day is <span className="font-mono tabular-nums">{hourLabel(costliest)} to {hourLabel(costliest + 1)}</span>. Peak hours cost{" "}
                <span className="font-mono tabular-nums">{dollars(day.peakWindowCostTypical)}</span> on a typical day.
              </p>
              <div className="mt-3 flex flex-col gap-3 rounded-[12px] bg-panel p-4 ring-1 ring-line">
                <div>
                  <h4 className="studio-serif text-[18px] leading-tight text-ink">Glasshouse lights: {shift.label}</h4>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                    The same {n0(shift.litHours)} hours of light, moved to the cheapest window. {n0(shift.peakKwhMoved)} kWh a day leaves the peak. Cooling and the crop response are not modelled.
                  </p>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[22px] tabular-nums text-ink">{dollars(shift.saving)}</span>
                  <span className="text-[12.5px] text-muted">a day, on the example tariff</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {queued ? (
                    <>
                      <span className="text-[13px] text-ok-ink">Added to tasks</span>
                      <Btn kind="quiet" onClick={() => useStudio.getState().open("tasks")}>
                        Open tasks
                      </Btn>
                    </>
                  ) : (
                    <Btn kind="primary" onClick={addDraft}>
                      Add to tasks
                    </Btn>
                  )}
                  <Btn kind="ghost" onClick={() => useStudio.getState().open("recipes")}>
                    Climate recipes
                  </Btn>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </Page>
  );
}
