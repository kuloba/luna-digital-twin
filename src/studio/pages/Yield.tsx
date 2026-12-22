import { useMemo } from "react";
import { Download, LineChart, Scissors } from "lucide-react";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { useTwin } from "@/sim/store";
import { fmtTime } from "@/sim/timetravel";
import { Btn, BarChart, BatchLink, Card, DataTable, Entity, ObjectTitle, Page, SectionTitle, StatStrip, downloadCsv, rowCls, type Column } from "@/studio/kit";
import { csvRows, compartmentForecasts, cropRows, gradeTarget, GLASSHOUSE, isoDay, nextFortnight, ordersByDay, paceShare, pastWeek, siteGradeA, STAGE_SHORT, todayPicture, type CompartmentId, type CropRow, type ForecastDay, type OrderRow } from "@/studio/data/yield";
import { useStudio } from "@/studio/state";

const pct = (x: number) => formatNumber(x * 100, 0);

/** Light fills for the three glasshouse compartments, stacked bottom to top in G1, G2, G3 order. */
const COMP_FILL: Record<CompartmentId, string> = { G1: "bg-select-line", G2: "bg-select/60", G3: "bg-faint" };

/** The harvest plan can be opened for tomorrow to three days out: the first three bars. */
const PLAN_DAYS = 3;

/** Yield: forecast against plan. Today against the paced plan, the next 14 days of glasshouse picks, orders against what will be ready, and grade A by crop. */
export default function Yield() {
  // The untravelled live state: this forecast should not move when the time bar is scrubbed.
  const live = useTwin((s) => s.live);
  const now = clockNow();

  const today = useMemo(() => todayPicture(live, now), [live, now]);
  const past = useMemo(() => pastWeek(live, now), [live, now]);
  const fwd = useMemo(() => nextFortnight(live, now), [live, now]);
  const fc = useMemo(() => compartmentForecasts(live), [live]);
  const crops = useMemo(() => cropRows(live, fc), [live, fc]);
  const orders = useMemo(() => ordersByDay(live, now), [live, now]);

  const target = gradeTarget(live);
  const siteGrade = siteGradeA(live);
  const readyKg7d = fc.reduce((a, c) => a + c.readyKg7d, 0);
  const pastKg = past.reduce((a, d) => a + d.kg, 0);
  const pastPlan = past.reduce((a, d) => a + d.plan, 0);
  const next14 = fc.reduce((a, c) => a + c.total14, 0);
  const cases = orders.reduce((a, o) => a + o.cases, 0);

  // Verdict and the one risk, both from the numbers above.
  const ahead = today.vsPlan >= 0;
  const headline = today.vsPlan >= -0.02
    ? `On plan today. Picking is ${pct(Math.abs(today.vsPlan))} % ${ahead ? "ahead of" : "behind"} the paced plan.`
    : today.vsPlan > -0.1
      ? `Slightly behind plan today, ${pct(Math.abs(today.vsPlan))} % short of the paced plan.`
      : `Behind plan today, ${pct(Math.abs(today.vsPlan))} % short of the paced plan.`;
  const worstCrop = crops.filter((c) => c.gradeA != null && c.gradeA < target).sort((a, b) => (a.gradeA ?? 0) - (b.gradeA ?? 0))[0];
  const risk = worstCrop
    ? `${worstCrop.name} Grade A is ${worstCrop.gradeA!.toFixed(1)} %, under the ${target} % target${siteGrade >= target ? `. The site average of ${siteGrade.toFixed(1)} % hides it` : ""}.`
    : pastKg < pastPlan * 0.98
      ? `The past week is ${pct(pastKg / pastPlan)} % of plan.`
      : "No grade or weekly risk above the line.";

  const cropOf = (id: CompartmentId) => (fc.find((c) => c.id === id)?.crop === "CUCUMBER" ? "mini cucumber" : "tomato");

  const exportCsv = () => downloadCsv(`yield-${isoDay(now)}`, csvRows(live, now));

  const orderCols: Column<OrderRow>[] = [
    { key: "order", header: "Order", width: 110, render: (o) => <span className="font-mono text-[13px] text-ink">{o.id}</span> },
    { key: "customer", header: "Customer", render: (o) => <span className="block max-w-[220px] truncate">{o.customer}</span> },
    {
      key: "batches",
      header: "Batches",
      render: (o) => (
        <span className="flex flex-wrap gap-x-3 gap-y-1" onKeyDown={(e) => e.stopPropagation()}>
          {o.batches.map((b) => (
            <BatchLink key={b.id} id={b.id} />
          ))}
        </span>
      ),
    },
    {
      key: "stage",
      header: "Stage",
      render: (o) => <span className="text-muted">{[...new Set(o.batches.map((b) => STAGE_SHORT[b.stage] ?? b.stage))].join(" · ")}</span>,
    },
    { key: "truck", header: "Truck", render: (o) => (
      // The truck is its own link: keep the click from also opening the order.
      <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <Entity id={o.truckId} />
      </span>
    ) },
    { key: "cases", header: "Cases", align: "right", sort: (o) => o.cases, render: (o) => formatNumber(o.cases) },
  ];

  const cropCols: Column<CropRow>[] = [
    { key: "crop", header: "Crop", render: (c) => <span className="text-ink">{c.name}</span>, sort: (c) => c.name },
    {
      key: "comps",
      header: "Compartments",
      render: (c) => (
        <span className="flex gap-3">
          {c.comps.map((id) => (
            <Entity key={id} id={id} />
          ))}
        </span>
      ),
    },
    { key: "ready", header: "Ready now, kg", align: "right", sort: (c) => c.readyNowKg, render: (c) => formatNumber(c.readyNowKg) },
    { key: "forecast", header: "Forecast, kg", align: "right", sort: (c) => c.forecastKg, render: (c) => formatNumber(c.forecastKg) },
    { key: "share", header: "Share, %", align: "right", sort: (c) => c.share, render: (c) => formatNumber(c.share * 100, 0) },
    {
      key: "grade",
      header: "Grade A, %",
      align: "right",
      sort: (c) => c.gradeA ?? -1,
      render: (c) =>
        c.gradeA == null ? (
          <span className="text-faint">None</span>
        ) : (
          <span className={c.gradeA < target ? "text-warn-ink" : "text-ink"}>{c.gradeA.toFixed(1)}</span>
        ),
    },
  ];

  return (
    <Page
      icon={<LineChart className="size-5" />}
      title="Yield"
      meta="Forecast against plan"
     
      footer={
        <>
          <span className="text-[12.5px] text-muted">Figures as of {fmtTime(now)}</span>
          <Btn kind="quiet" className="ml-auto" icon={<Download />} onClick={exportCsv}>
            Export CSV
          </Btn>
        </>
      }
    >
      <div className="flex w-full max-w-[1080px] flex-col gap-8 px-6 py-6">
        <header className="flex flex-col gap-2">
          <ObjectTitle>{headline}</ObjectTitle>
          <p className="text-[14px] leading-[1.6] text-ink-2">
            The one risk: {risk}
          </p>
        </header>

        <StatStrip
          items={[
            { label: `Picked by ${fmtTime(now)}`, value: formatNumber(today.picked), unit: "kg", hint: `Paced plan ${formatNumber(today.paced)} kg` },
            { label: "Full-day plan", value: formatNumber(today.plan), unit: "kg", hint: `${pct(paceShare(now))} % of the day in by now` },
            { label: "Ready in 7 days", value: formatNumber(readyKg7d), unit: "kg", hint: "Glasshouse, G1 to G3" },
            { label: "Grade A", value: siteGrade.toFixed(1), unit: "%", tone: siteGrade >= target ? "neutral" : "warn", hint: `Target ${target} %` },
          ]}
        />

        <section className="flex flex-col">
          <SectionTitle right={<span className="font-mono text-[13px] tabular-nums text-muted">{formatNumber(pastKg)} of {formatNumber(pastPlan)} kg · {pct(pastKg / pastPlan)} %</span>}>
            Past 7 days
          </SectionTitle>
          <BarChart bars={past.map((d) => ({ label: d.label, value: Math.round(d.kg), compare: d.plan }))} unit="kg" height={190} />
        </section>

        <section className="flex flex-col">
          <SectionTitle
            right={
              <Btn kind="primary" icon={<Scissors />} onClick={() => useStudio.getState().open("harvest", fwd[0].date)}>
                Open harvest plan
              </Btn>
            }
          >
            Next 14 days
          </SectionTitle>
          <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
            {GLASSHOUSE.map((id) => (
              <span key={id} className="flex items-center gap-1.5">
                <span className={cn("size-2.5 rounded-sm", COMP_FILL[id])} />
                {id}, {cropOf(id)}
              </span>
            ))}
          </div>
          <PickBars days={fwd} />
          <p className="mt-3 text-[12.5px] text-muted">Select one of the next {PLAN_DAYS} days to open its harvest plan.</p>
        </section>

        <section className="flex flex-col">
          <SectionTitle right={<span className="font-mono text-[13px] tabular-nums text-muted">{orders.length} orders · {formatNumber(cases)} cases</span>}>Promised against ready</SectionTitle>
          <Card className="flex flex-col">
            <DataTable
              columns={orderCols}
              rows={orders}
              rowKey={(o) => o.id}
              groupBy={(o) => o.dayLabel}
              onRow={(o) => useStudio.getState().open("dispatch", o.id)}
              empty="No orders booked."
            />
          </Card>
          <p className="mt-3 max-w-[64ch] text-[12.5px] leading-[1.6] text-muted">
            No glasshouse order is booked. {formatNumber(next14)} kg of tomato and cucumber is at pick colour or ripens to it within 14 days.
          </p>
        </section>

        <section className="flex flex-col">
          <SectionTitle>By crop</SectionTitle>
          <Card className="flex flex-col">
            <DataTable columns={cropCols} rows={crops} rowKey={(c) => c.crop} empty="No glasshouse crop." />
          </Card>
          <p className="mt-3 max-w-[64ch] text-[12.5px] text-muted">
            Forecast is fruit already at pick colour plus the next 14 days. Grade A target {target} %, weighted by batch forecast kg.
          </p>
        </section>
      </div>
    </Page>
  );
}

/**
 * Next 14 days of glasshouse picks, stacked by compartment. The first three days (tomorrow to +3) open the harvest
 * plan for that day; the rest are read-only.
 */
function PickBars({ days }: { days: ForecastDay[] }) {
  const top = Math.max(1, ...days.map((d) => d.total)) * 1.12;
  return (
    <div className="flex gap-2">
      {days.map((d, i) => {
        const open = i < PLAN_DAYS;
        const inner = (
          <>
            <span className="mb-1 text-center font-mono text-[12px] tabular-nums text-ink-2">{formatNumber(Math.round(d.total))}</span>
            <span className="flex w-full flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${(d.total / top) * 100}%` }}>
              {GLASSHOUSE.map((id) => (
                <span key={id} className={cn("w-full", COMP_FILL[id])} style={{ height: d.total > 0 ? `${(d.byComp[id] / d.total) * 100}%` : "0%" }} />
              ))}
            </span>
          </>
        );
        return (
          <div key={d.date} className="flex min-w-0 flex-1 flex-col">
            {open ? (
              <button
                type="button"
                onClick={() => useStudio.getState().open("harvest", d.date)}
                aria-label={`Open the harvest plan for ${d.label}: ${formatNumber(Math.round(d.total))} kg`}
                className={cn(rowCls(), "flex h-[200px] w-full flex-col justify-end px-1")}
              >
                {inner}
              </button>
            ) : (
              <div aria-label={`${d.label}: ${formatNumber(Math.round(d.total))} kg`} className="flex h-[200px] w-full flex-col justify-end px-1">
                {inner}
              </div>
            )}
            <span className={cn("mt-2 text-center text-[11.5px]", open ? "text-ink-2" : "text-faint")}>{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}
