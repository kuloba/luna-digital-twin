import { Cpu, Download, Pause, Play, Wrench } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatAgo, formatClock, formatNumber } from "@/lib/format";
import { CLIMATE_REGIONS, sensorReadings, type ClimateSensor, type SensorReading } from "@/sim/climate-field";
import { edgeTotals, summarise } from "@/sim/cv";
import { useTwin } from "@/sim/store";
import type { SimState } from "@/sim/types";
import { Bar, Btn, Card, Chip, downloadCsv, DataTable, LinkBtn, openEntity, Page, SearchField, SectionTitle, Select, StatStrip, Tabs, type Column, type Tone } from "@/studio/kit";
import {
  CAMERAS,
  CONNECTIONS,
  LATE_SYNC_MS,
  NEIGHBOUR_LIMIT,
  PLACE_LABEL,
  PLACE_ORDER,
  SENSORS,
  SENSOR_TOTAL,
  STALE_AFTER_MS,
  calibrationDays,
  calibrationDue,
  dayFromToday,
  lastHeardAt,
  mountLabel,
  placeOf,
  type Connection,
} from "@/studio/data/systems";
import { openTaskLike, useOps } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

/*
 * Connected systems: can the twin be trusted? Every climate sensor with its
 * reading, when it was last heard and when it is next calibrated; the LUNA
 * scout bots and the edge node that reads their photos; and the systems the
 * twin would take data from.
 */

type Tab = "sensors" | "cameras" | "connections";
type Filter = "all" | "attention" | "stale" | "overdue" | "neighbours";

const PAUSE_KEY = "luna.systems.v1";
const MIN = 60_000;

interface Row {
  sensor: ClimateSensor;
  temp: number | null;
  rh: number | null;
  co2: number | null;
  /** Air temperature minus the average of the four nearest sensors in the same place, °C. */
  diff: number | null;
  heard: number;
  stale: boolean;
  calDays: number;
  overdue: boolean;
  off: boolean;
  /** Sort key: stale first, then off its neighbours, then overdue, then fine. */
  rank: number;
}

const d2 = (a: ClimateSensor, b: ClimateSensor) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const signed = (d: number) => `${d > 0 ? "+" : ""}${d.toFixed(1)}`;

function buildRows(sim: SimState): Row[] {
  const now = clockNow();
  const byId = (m: "temp" | "rh" | "co2") => {
    const map = new Map<string, number>();
    for (const r of CLIMATE_REGIONS) for (const x of sensorReadings(sim, r.id, m) ?? []) map.set(x.sensor.id, x.value);
    return map;
  };
  const T = byId("temp");
  const H = byId("rh");
  const C = byId("co2");
  const readings: SensorReading[] = CLIMATE_REGIONS.flatMap((r) => sensorReadings(sim, r.id, "temp") ?? []);
  const diffs = new Map<string, number>();
  for (const r of readings) {
    const near = readings
      .filter((o) => o.sensor.source === r.sensor.source && o.sensor.id !== r.sensor.id)
      .sort((a, b) => d2(a.sensor, r.sensor) - d2(b.sensor, r.sensor))
      .slice(0, 4);
    if (!near.length) continue;
    diffs.set(r.sensor.id, r.value - near.reduce((s, o) => s + o.value, 0) / near.length);
  }
  return SENSORS.map((sensor) => {
    const heard = lastHeardAt(sensor.id);
    const stale = now - heard > STALE_AFTER_MS;
    const diff = diffs.get(sensor.id) ?? null;
    const calDays = calibrationDays(sensor.id);
    const overdue = calDays < 0;
    const off = diff != null && Math.abs(diff) >= NEIGHBOUR_LIMIT;
    return {
      sensor,
      temp: T.get(sensor.id) ?? null,
      rh: H.get(sensor.id) ?? null,
      co2: C.get(sensor.id) ?? null,
      diff,
      heard,
      stale,
      calDays,
      overdue,
      off,
      rank: stale ? 0 : off ? 1 : overdue ? 2 : 3,
    };
  });
}

const dueText = (days: number) => {
  if (days < 0) return `Overdue ${-days} ${-days === 1 ? "day" : "days"}`;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Date(dayFromToday(days)).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

function loadPaused(): Record<string, number> {
  try {
    const raw = globalThis.localStorage?.getItem(PAUSE_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as { paused?: Record<string, number> };
    return o && typeof o.paused === "object" && o.paused ? o.paused : {};
  } catch {
    return {};
  }
}

/** A place, sensor or unit named on the page: opens it in the twin. */
function Go({ id, label, className }: { id: string; label?: string; className?: string }) {
  return (
    <LinkBtn title="Show in the twin" onClick={() => openEntity(id)} className={className}>
      {label ?? id}
    </LinkBtn>
  );
}

export default function Systems({ param }: PageProps) {
  const sim = useTwin((s) => s.live);
  const [tab, setTab] = usePageState<Tab>("systems.tab", "sensors");
  const [q, setQ] = usePageState("systems.search", "");
  const [filter, setFilter] = usePageState<Filter>("systems.filter", "all");
  // The picked sensor is in the address, and kept for when you come back from the menu.
  const [selected, setSelected] = usePageState<string | null>("systems.sensor", null);
  const [paused, setPaused] = useState<Record<string, number>>(loadPaused);
  const [tests, setTests] = useState<Record<string, string>>({});
  const tasks = useOps((s) => s.tasks);
  const addTask = useOps((s) => s.addTask);

  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(PAUSE_KEY, JSON.stringify({ v: 1, paused }));
    } catch {
      /* private mode: the choice lasts for the session */
    }
  }, [paused]);

  const now = clockNow();
  const rows = useMemo(() => buildRows(sim), [sim]);
  const stale = rows.filter((r) => r.stale);
  const overdue = rows.filter((r) => r.overdue).length;
  const off = rows.filter((r) => r.off).length;
  const late: Connection[] = CONNECTIONS.filter((c) => !paused[c.id] && c.lastSyncMin * MIN > LATE_SYNC_MS);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (filter === "attention" && r.rank > 2) return false;
        if (filter === "stale" && !r.stale) return false;
        if (filter === "overdue" && !r.overdue) return false;
        if (filter === "neighbours" && !r.off) return false;
        if (!needle) return true;
        return [r.sensor.id, PLACE_LABEL[placeOf(r.sensor)] ?? "", mountLabel(r.sensor)].some((t) => t.toLowerCase().includes(needle));
      })
      .sort((a, b) => a.rank - b.rank);
  }, [rows, q, filter]);

  const groups = PLACE_ORDER.map((place) => {
    const all = rows.filter((r) => placeOf(r.sensor) === place);
    const list = visible.filter((r) => placeOf(r.sensor) === place);
    return { place, all, list };
  }).filter((g) => g.list.length);

  const sel = rows.find((r) => r.sensor.id === selected) ?? null;
  const taskTitle = sel ? `Calibrate sensor ${sel.sensor.id}` : "";
  const task = sel ? openTaskLike({ title: taskTitle, target: sel.sensor.source }, tasks) : undefined;
  useEffect(() => {
    if (param) setSelected(SENSORS.some((s) => s.id === param) ? param : null);
  }, [param, setSelected]);
  const pick = (id: string) => {
    const next = id === selected ? null : id;
    setSelected(next);
    useStudio.getState().swap(next ?? undefined);
  };

  const exportSensors = () =>
    downloadCsv(`sensors-${new Date(now).toISOString().slice(0, 10)}.csv`, [
      ["Sensor", "Place", "Mounted", "Air temp (°C)", "Humidity (%)", "CO₂ (ppm)", "Against neighbours (°C)", "Last heard", "Calibration due", "Status"],
      ...visible.map((r) => [
        r.sensor.id,
        PLACE_LABEL[placeOf(r.sensor)] ?? placeOf(r.sensor),
        mountLabel(r.sensor),
        r.temp?.toFixed(1),
        r.rh?.toFixed(0),
        r.co2?.toFixed(0),
        r.diff != null ? signed(r.diff) : "",
        formatAgo(r.heard, now),
        dueText(r.calDays),
        r.stale ? "Stale" : r.off ? "Off its neighbours" : r.overdue ? "Calibration overdue" : "OK",
      ]),
    ]);

  const footer = tab === "sensors" && sel ? (
    <>
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">
        <span className="font-mono">{sel.sensor.id}</span>
        <span className="text-muted"> · {mountLabel(sel.sensor)}</span>
      </span>
      <Btn onClick={() => openEntity(sel.sensor.source)}>Show in the twin</Btn>
      {task ? (
        <Btn kind="quiet" onClick={() => useStudio.getState().open("tasks", task.id)}>
          Open task
        </Btn>
      ) : (
        <Btn
          kind="primary"
          icon={<Wrench />}
          onClick={() =>
            addTask({
              title: taskTitle,
              kind: "maintenance",
              target: sel.sensor.source,
              crew: "technical",
              assignee: "dev",
              dueAt: calibrationDue(sel.sensor.id),
              estMin: 20,
              source: "plan",
              note: `Check ${sel.sensor.id} against the reference probe.`,
            })
          }
        >
          Create calibration task
        </Btn>
      )}
    </>
  ) : tab === "sensors" ? (
    <span className="text-[13px] text-muted">Select a sensor to show it in the twin or book its calibration.</span>
  ) : undefined;

  return (
    <Page
      flush
      icon={<Cpu className="size-5" />}
      title="Connected systems"
      meta="Sensors, controllers, edge"
      footer={footer}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 px-6 pt-6">
          <p className="text-[15px] leading-6 text-ink">
            <span className="tabular-nums">{SENSOR_TOTAL - stale.length}</span> of <span className="tabular-nums">{SENSOR_TOTAL}</span> sensors reporting.
            {stale.length ? (
              <>
                {" "}
                <span className="text-crit-ink">
                  {stale.length} stale:{" "}
                  {stale.map((r, i) => (
                    <span key={r.sensor.id}>
                      {i ? ", " : ""}
                      <Go id={r.sensor.source} label={r.sensor.id} className="font-mono" />
                    </span>
                  ))}
                  .
                </span>
              </>
            ) : null}
            {late.map((c) => (
              <span key={c.id}>
                {" "}
                {c.name} last synced {formatAgo(now - c.lastSyncMin * MIN, now)}.
              </span>
            ))}
          </p>
          {overdue || off ? (
            <p className="mt-0.5 text-[13px] text-muted">
              {[overdue ? `${overdue} calibration${overdue === 1 ? "" : "s"} overdue` : "", off ? `${off} to check against their neighbours` : ""].filter(Boolean).join(". ")}.
            </p>
          ) : null}
          <div className="mt-4">
            <Tabs
              label="Systems view"
              value={tab}
              onChange={setTab}
              options={[
                { id: "sensors", label: "Sensors" },
                { id: "cameras", label: "Cameras" },
                { id: "connections", label: "Connections" },
              ]}
            />
          </div>
        </div>

        {tab === "sensors" ? (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-6 pt-3 pb-3">
              <SearchField value={q} onChange={setQ} placeholder="Find a sensor or place" label="Find a sensor" />
              <Select
                label="Show"
                value={filter}
                onChange={(v) => setFilter(v as Filter)}
                options={[
                  { value: "all", label: "All sensors" },
                  { value: "attention", label: "Needs a look" },
                  { value: "stale", label: "Stale" },
                  { value: "overdue", label: "Calibration overdue" },
                  { value: "neighbours", label: "Off their neighbours" },
                ]}
              />
              <span className="ml-auto" />
              <Btn kind="ghost" icon={<Download />} onClick={exportSensors}>
                Export CSV
              </Btn>
            </div>
            <Card className="mx-6 mb-6 flex min-h-0 flex-1 flex-col">
              <div className="scroll-thin min-h-0 flex-1 overflow-auto">
              <table className="w-full border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr>
                    {["Sensor", "Mounted", "Air temp (°C)", "Against neighbours (°C)", "Last heard", "Calibration due", "Status"].map((h, i) => (
                      <th
                        key={h}
                        scope="col"
                        className={cn(
                          "sticky top-0 z-10 border-b border-line bg-panel px-3 py-2 text-[11.5px] font-medium whitespace-nowrap text-muted",
                          i >= 2 && i <= 5 ? "text-right" : "text-left",
                        )}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!groups.length ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-12 text-center text-[13px] text-muted">
                        No sensors match.
                      </td>
                    </tr>
                  ) : null}
                  {groups.map((g) => {
                    const reporting = g.all.filter((r) => !r.stale).length;
                    const check = g.all.filter((r) => !r.stale && r.rank > 0 && r.rank <= 2).length;
                    return (
                      <FragmentGroup key={g.place} label={<Go id={g.place} label={PLACE_LABEL[g.place]} className="text-[12px] font-medium text-ink-2" />} figure={`${reporting} of ${g.all.length} reporting${check ? ` · ${check} to check` : ""}`}>
                        {g.list.map((r) => {
                          const on = r.sensor.id === selected;
                          const tone: Tone = r.stale ? "crit" : r.off ? "warn" : r.overdue ? "warn" : "neutral";
                          return (
                            <tr
                              key={r.sensor.id}
                              tabIndex={0}
                              aria-current={on || undefined}
                              onClick={() => pick(r.sensor.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  pick(r.sensor.id);
                                }
                              }}
                              className={cn("cursor-pointer outline-none transition-colors hover:bg-panel-3 focus-visible:ring-2 focus-visible:ring-select-line focus-visible:ring-inset", on && "bg-select-soft")}
                            >
                              <td className="h-10 border-b border-line px-3 align-middle font-mono text-ink">{r.sensor.id}</td>
                              <td className="h-10 border-b border-line px-3 align-middle text-muted">{mountLabel(r.sensor)}</td>
                              <td className={cn("h-10 border-b border-line px-3 text-right align-middle font-mono tabular-nums", r.stale ? "text-muted" : "text-ink")}>
                                {r.temp != null ? r.temp.toFixed(1) : ""}
                              </td>
                              <td className={cn("h-10 border-b border-line px-3 text-right align-middle font-mono tabular-nums", r.off ? "text-warn-ink" : "text-muted")}>
                                {r.diff != null ? signed(r.diff) : ""}
                              </td>
                              <td className={cn("h-10 border-b border-line px-3 text-right align-middle whitespace-nowrap", r.stale ? "text-crit-ink" : "text-muted")}>
                                {formatAgo(r.heard, now)}
                              </td>
                              <td className={cn("h-10 border-b border-line px-3 text-right align-middle whitespace-nowrap", r.overdue ? "text-warn-ink" : "text-muted")}>
                                {dueText(r.calDays)}
                              </td>
                              <td className="h-10 border-b border-line px-3 align-middle">
                                {r.stale ? <Chip tone="crit">Stale</Chip> : r.off ? <Chip tone={tone}>Off its neighbours</Chip> : null}
                              </td>
                            </tr>
                          );
                        })}
                      </FragmentGroup>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </Card>
          </>
        ) : null}

        {tab === "cameras" ? <Cameras sim={sim} /> : null}
        {tab === "connections" ? (
          <Connections now={now} paused={paused} setPaused={setPaused} tests={tests} setTests={setTests} />
        ) : null}
      </div>
    </Page>
  );
}

/** A place heading with its figure, then the rows of that place. */
function FragmentGroup({ label, figure, children }: { label: ReactNode; figure: string; children: ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={7} className="px-3 pt-4 pb-1.5">
          <div className="flex items-baseline justify-between gap-3">
            {label}
            <span className="text-[12px] whitespace-nowrap tabular text-muted">{figure}</span>
          </div>
        </td>
      </tr>
      {children}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Cameras                                                             */
/* ------------------------------------------------------------------ */

function Cameras({ sim }: { sim: SimState }) {
  const now = clockNow();
  // Scanning starts at 05:00, as in the edge node's uplink figures.
  const scanStart = new Date(now).setHours(5, 0, 0, 0);
  const cams = useMemo(
    () =>
      CAMERAS.map((cam) => {
        const comp = sim.cv[cam.compartment];
        const plants = Object.values(comp.plants);
        const fresh = plants.filter((p) => p.scannedAt >= scanStart).length;
        const oldest = plants.reduce((m, p) => Math.min(m, p.scannedAt), Infinity);
        return {
          cam,
          coverage: fresh / Math.max(1, plants.length),
          lastPass: oldest,
          passes: comp.passes,
          images: comp.imagesToday,
          sentMb: summarise(plants, comp.crop, comp.imagesToday).syncedMb,
        };
      }),
    [sim, now, scanStart],
  );
  const edge = edgeTotals(sim.cv);
  const node = sim.assets["EDGE-01"];
  const throughput = node?.metrics.throughput?.value ?? 0;
  const power = node?.metrics.power?.value ?? 0;
  const ratio = edge.rawGb * 1024 / Math.max(0.001, edge.syncedMb);
  const lowCoverage = cams.filter((c) => c.coverage < 0.9).length;

  type CamRow = (typeof cams)[number];
  const columns: Column<CamRow>[] = [
    { key: "cam", header: "Scout bot", sort: (r) => r.cam.id, render: (r) => <Go id={r.cam.id} label={r.cam.name} /> },
    { key: "pass", header: "Oldest plant scan", align: "right", sort: (r) => r.lastPass, render: (r) => formatClock(r.lastPass) },
    { key: "passes", header: "Passes today", align: "right", sort: (r) => r.passes, render: (r) => formatNumber(r.passes) },
    {
      key: "cover",
      header: "Plants seen today",
      sort: (r) => r.coverage,
      render: (r) => (
        <span className="flex items-center justify-end gap-3">
          <Bar value={r.coverage} />
          <span className="w-12 text-right font-mono tabular-nums">{(r.coverage * 100).toFixed(0)} %</span>
        </span>
      ),
    },
    { key: "images", header: "Images today", align: "right", sort: (r) => r.images, render: (r) => formatNumber(r.images) },
    { key: "mb", header: "Plant state sent (MB)", align: "right", sort: (r) => r.sentMb, render: (r) => formatNumber(r.sentMb, 2) },
  ];

  const exportCams = () =>
    downloadCsv(`scout-bots-${new Date(now).toISOString().slice(0, 10)}.csv`, [
      ["Scout bot", "Oldest plant scan", "Passes today", "Plants seen today (%)", "Images today", "Plant state sent (MB)"],
      ...cams.map((c) => [c.cam.name, formatClock(c.lastPass), c.passes, (c.coverage * 100).toFixed(0), c.images, c.sentMb.toFixed(2)]),
    ]);

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto px-6 pb-6">
      <div className="flex items-center justify-between gap-3 pt-3 pb-3">
        <p className="text-[13px] text-muted">
          {lowCoverage
            ? `${lowCoverage} of ${CAMERAS.length} scout bots have seen under 90 % of their plants today.`
            : `All ${CAMERAS.length} scout bots have seen at least 90 % of their plants today.`}
        </p>
        <Btn kind="ghost" icon={<Download />} onClick={exportCams}>
          Export CSV
        </Btn>
      </div>
      <Card>
        <DataTable columns={columns} rows={cams} rowKey={(r) => r.cam.id} />
      </Card>

      <div className="pt-6">
        <SectionTitle right={<Go id="EDGE-01" label="EDGE-01" className="font-mono text-[13px]" />}>Edge node</SectionTitle>
      </div>
      <StatStrip
        items={[
          { label: "Images read on the edge", value: formatNumber(edge.images) },
          { label: "Plant state sent", value: formatNumber(edge.syncedMb, 1), unit: "MB", hint: `${formatNumber(ratio)}× less than the photos` },
          { label: "Photos kept on site", value: formatNumber(edge.rawGb, 1), unit: "GB" },
          { label: "Inference", value: formatNumber(throughput), unit: "img/s", hint: `Band ${node?.metrics.throughput?.low ?? 0}–${node?.metrics.throughput?.high ?? 0}` },
          { label: "Power", value: formatNumber(power), unit: "W" },
        ]}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Connections                                                         */
/* ------------------------------------------------------------------ */

function Connections({
  now,
  paused,
  setPaused,
  tests,
  setTests,
}: {
  now: number;
  paused: Record<string, number>;
  setPaused: (p: Record<string, number>) => void;
  tests: Record<string, string>;
  setTests: (t: Record<string, string>) => void;
}) {
  const state = (c: Connection): { label: string; tone: Tone; at: number } => {
    if (paused[c.id]) return { label: "Paused", tone: "neutral", at: paused[c.id] };
    const at = now - c.lastSyncMin * MIN;
    if (now - at > LATE_SYNC_MS) return { label: "Late", tone: "warn", at };
    return { label: "Connected", tone: "neutral", at };
  };

  const exportConns = () =>
    downloadCsv(`connections-${new Date(now).toISOString().slice(0, 10)}.csv`, [
      ["Connection", "Supplies", "State", "Last sync"],
      ...CONNECTIONS.map((c) => {
        const s = state(c);
        return [c.name, c.supplies, s.label, s.label === "Paused" ? `Paused at ${formatClock(s.at)}` : formatAgo(s.at, now)];
      }),
    ]);

  const toggle = (c: Connection) => {
    const next = { ...paused };
    if (next[c.id]) delete next[c.id];
    else next[c.id] = now;
    setPaused(next);
  };

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto px-6 pb-6">
      <div className="flex items-start justify-between gap-6 pt-3 pb-1">
        <p className="max-w-[640px] text-[13px] leading-5 text-muted">
          Example connections. They show how each system would feed the twin. None is wired to a live system yet.
        </p>
        <Btn kind="ghost" icon={<Download />} onClick={exportConns}>
          Export CSV
        </Btn>
      </div>
      <Card className="mt-2 px-4">
      <ul className="divide-y divide-line">
        {CONNECTIONS.map((c) => {
          const s = state(c);
          const isPaused = !!paused[c.id];
          const test = tests[c.id];
          return (
            <li key={c.id} className="flex flex-col gap-2 py-4">
              <div className="flex items-center gap-3">
                <span className="text-[14px] font-medium text-ink">{c.name}</span>
                <Chip tone={s.tone}>{s.label}</Chip>
                <span className={cn("ml-auto whitespace-nowrap text-[12.5px]", s.tone === "warn" ? "text-warn-ink" : "text-muted")}>
                  {isPaused ? `Paused at ${formatClock(s.at)}` : s.label === "Late" ? `Last sync ${formatAgo(s.at, now)}` : `Synced ${formatAgo(s.at, now)}`}
                </span>
              </div>
              <p className="text-[12.5px] text-muted">Supplies: {c.supplies}</p>
              <div className="flex items-center gap-2">
                <Btn
                  disabled={isPaused}
                  title={isPaused ? "Resume the connection to test it" : undefined}
                  icon={<Wrench />}
                  onClick={() => setTests({ ...tests, [c.id]: `Read ${c.testReads} in ${c.testMs} ms at ${formatClock(now)}. Test only, nothing was changed.` })}
                >
                  Test connection
                </Btn>
                <Btn icon={isPaused ? <Play /> : <Pause />} onClick={() => toggle(c)}>
                  {isPaused ? "Resume" : "Pause"}
                </Btn>
                {test && !isPaused ? <span className="min-w-0 truncate text-[12.5px] text-ink-2">{test}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>
      </Card>
    </div>
  );
}
