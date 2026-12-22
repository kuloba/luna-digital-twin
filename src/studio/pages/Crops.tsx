import { ChevronLeft, ChevronRight, Download, Route, Sprout, ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useEffect, useState } from "react";
import { Bar, Btn, Entity, EmptyState, Page, SearchField, Select, Tabs, downloadCsv } from "@/studio/kit";
import { cn, formatNumber } from "@/lib/format";
import { clockNow } from "@/lib/clock";
import { twin, useTwin } from "@/sim/store";
import { STAGES, type Batch, type SimState } from "@/sim/types";
import { useStudio } from "@/studio/state";
import type { PageProps } from "@/studio/registry";
import { CropDetail } from "@/studio/pages/CropDetail";
import {
  activeVisit,
  cycleShare,
  defaultOrder,
  dayLabel,
  dispatchMs,
  placeIds,
  reasonFor,
  stageIndex,
  stageLabel,
} from "@/studio/data/crops";

/**
 * Crops: every batch, seed to truck. The list groups batches by stage; a click (or `param`, a batch id)
 * opens the batch: five facets, with previous and next in the footer.
 */

type SortKey = "batch" | "where" | "day" | "forecast" | "grade" | "dispatch";
type Dir = 1 | -1;

const SORT: Record<SortKey, (b: Batch) => number | string> = {
  batch: (b) => b.code,
  where: (b) => `${String(stageIndex(b.stage)).padStart(2, "0")}-${placeIds(activeVisit(b))[0] ?? ""}`,
  day: (b) => cycleShare(b),
  forecast: (b) => b.forecastKg,
  grade: (b) => b.gradeA,
  dispatch: (b) => dispatchMs(b),
};

const HEALTH_LABEL: Record<Batch["health"], string> = { HEALTHY: "Healthy", WATCH: "Watch", AT_RISK: "At risk" };

const matches = (b: Batch, q: string) => {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [b.code, b.cropName, b.variety, stageLabel(b.stage), b.order?.customer ?? "", b.order?.id ?? ""].some((s) => s.toLowerCase().includes(t));
};

const isoDay = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export default function Crops({ param, onClose }: PageProps) {
  const sim = useTwin((s) => s.sim);
  const [picked, setPicked] = useState<string | null>(param ?? null);
  useEffect(() => {
    if (param) setPicked(param);
  }, [param]);

  const [q, setQ] = useState("");
  const [stage, setStage] = useState("all");
  const [look, setLook] = useState<"all" | "look">("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: Dir } | null>(null);

  const all = Object.values(sim.batches).sort(defaultOrder);
  const batch = picked ? sim.batches[picked] : undefined;

  if (batch) {
    return <Detail batch={batch} sim={sim} all={all} onBack={() => setPicked(null)} onOpen={setPicked} onClose={onClose} />;
  }

  const needing = all.filter((b) => b.health !== "HEALTHY").length;
  const shown = all.filter((b) => (look === "all" || b.health !== "HEALTHY") && (stage === "all" || b.stage === stage) && matches(b, q));
  const cmp = sort ? (a: Batch, b: Batch) => {
    const f = SORT[sort.key];
    const x = f(a);
    const y = f(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
  } : defaultOrder;
  const groups = STAGES.map((s) => ({ stage: s, list: shown.filter((b) => b.stage === s.key).sort(cmp) })).filter((g) => g.list.length);

  const toggle = (key: SortKey) => setSort((s) => (s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  const exportCsv = () => {
    const head = ["Batch", "Crop", "Variety", "Stage", "Where", "Day of cycle", "Cycle days", "Forecast kg", "Grade A %", "Health", "Reason", "Ready or dispatch", "Order", "Customer"];
    const rows = groups.flatMap((g) =>
      g.list.map((b) => [
        b.code,
        b.cropName,
        b.variety,
        stageLabel(b.stage),
        placeIds(activeVisit(b)).join(" "),
        b.cycleDay,
        b.cycleDays,
        Math.round(b.forecastKg),
        +(b.gradeA * 100).toFixed(1),
        HEALTH_LABEL[b.health],
        reasonFor(b) ?? "",
        dayLabel(dispatchMs(b)),
        b.order?.id ?? "",
        b.order?.customer ?? "",
      ]),
    );
    downloadCsv(`batches-${isoDay(clockNow())}`, [head, ...rows]);
  };

  return (
    <Page icon={<Sprout className="size-5" />} title="Crops" meta="Every batch, from sowing to truck" onClose={onClose} flush>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-3">
        <div className="w-[260px]">
          <SearchField value={q} onChange={setQ} placeholder="Find a batch, crop or customer" label="Find a batch" />
        </div>
        <Select label="Stage" value={stage} onChange={setStage} options={[{ value: "all", label: "All stages" }, ...STAGES.map((s) => ({ value: s.key, label: stageLabel(s.key) }))]} className="w-[220px]" />
        <Tabs
          label="Health filter"
          value={look}
          onChange={setLook}
          options={[
            { id: "all", label: "All", count: all.length },
            { id: "look", label: "Needs a look", count: needing },
          ]}
        />
        <div className="ml-auto">
          <Btn kind="quiet" icon={<Download />} onClick={exportCsv} disabled={!groups.length}>
            Export CSV
          </Btn>
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <Th label="Batch" k="batch" sort={sort} onSort={toggle} edge="first" />
              <Th label="Where" k="where" sort={sort} onSort={toggle} />
              <Th label="Day of cycle" k="day" sort={sort} onSort={toggle} width={210} />
              <Th label="Forecast, kg" k="forecast" sort={sort} onSort={toggle} align="right" width={120} />
              <Th label="Grade A, %" k="grade" sort={sort} onSort={toggle} align="right" width={110} />
              <Th label="Ready or dispatch" k="dispatch" sort={sort} onSort={toggle} width={190} edge="last" />
            </tr>
          </thead>
          <tbody>
            {!groups.length ? (
              <tr>
                <td colSpan={6} className="p-0">
                  <EmptyState
                    title="No batches match"
                    body="Try another word, or show every batch."
                    action={
                      <Btn
                        kind="quiet"
                        onClick={() => {
                          setQ("");
                          setStage("all");
                          setLook("all");
                        }}
                      >
                        Clear filters
                      </Btn>
                    }
                  />
                </td>
              </tr>
            ) : null}
            {groups.map((g) => (
              <StageGroup key={g.stage.key} label={stageLabel(g.stage.key)} list={g.list} sim={sim} onOpen={setPicked} />
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  );
}

function Th({ label, k, sort, onSort, align = "left", width, edge }: { label: string; k: SortKey; sort: { key: SortKey; dir: Dir } | null; onSort: (k: SortKey) => void; align?: "left" | "right"; width?: number; edge?: "first" | "last" }) {
  const active = sort?.key === k;
  const Arrow = !active ? ArrowUpDown : sort!.dir === 1 ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      style={{ width }}
      aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : "none"}
      className={cn("sticky top-0 z-10 border-b border-line bg-panel py-2 text-[11.5px] font-medium whitespace-nowrap text-muted", edgePad(edge), align === "right" ? "text-right" : "text-left")}
    >
      <button type="button" onClick={() => onSort(k)} className={cn("inline-flex h-7 items-center gap-1 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-select-line", active && "text-ink")}>
        {label}
        <Arrow className={cn("size-3", active ? "text-select-ink" : "text-faint")} />
      </button>
    </th>
  );
}

/** Table cells sit 24 px in from each edge of the table, the same inset as the toolbar above it. */
const edgePad = (edge?: "first" | "last") => (edge === "first" ? "pl-6 pr-3" : edge === "last" ? "pl-3 pr-6" : "px-3");

function StageGroup({ label, list, sim, onOpen }: { label: string; list: Batch[]; sim: SimState; onOpen: (id: string) => void }) {
  const kg = list.reduce((a, b) => a + b.forecastKg, 0);
  return (
    <>
      <tr>
        <td colSpan={6} className="px-6 pt-4 pb-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[11px] font-medium tracking-[0.06em] text-faint uppercase">{label}</span>
            <span className="font-mono text-[12px] whitespace-nowrap tabular-nums text-muted">
              {list.length} {list.length === 1 ? "batch" : "batches"} · {formatNumber(kg)} kg
            </span>
          </div>
        </td>
      </tr>
      {list.map((b) => (
        <BatchRow key={b.id} b={b} sim={sim} onOpen={() => onOpen(b.id)} />
      ))}
    </>
  );
}

function BatchRow({ b, sim, onOpen }: { b: Batch; sim: SimState; onOpen: () => void }) {
  const visit = activeVisit(b);
  const reason = reasonFor(b);
  const gradePct = b.gradeA * 100;
  const cell = "h-12 border-b border-line px-3 align-middle";
  const first = cn(cell, "pl-6");
  const last = cn(cell, "pr-6");
  const places = placeIds(visit).slice(0, 2);
  return (
    <tr
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onOpen();
        }
      }}
      aria-label={`Open ${b.code}, ${b.cropName}`}
      className="cursor-pointer outline-none transition-colors hover:bg-panel-3 focus-visible:bg-panel-3 focus-visible:ring-2 focus-visible:ring-select-line focus-visible:ring-inset"
    >
      <td className={first}>
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-[13px] text-ink">{b.code}</span>
          <span className="truncate text-[13px] text-muted">{b.cropName}</span>
        </div>
        {reason ? <div className={cn("mt-0.5 max-w-[46ch] truncate text-[11.5px]", b.health === "AT_RISK" ? "text-crit-ink" : "text-warn-ink")}>{reason}</div> : null}
      </td>
      <td className={cell} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <span className="flex items-center gap-x-1.5 whitespace-nowrap text-[13px]">
          {places.map((id, i) => (
            <span key={id} className="flex items-center gap-1.5">
              {i > 0 ? <span className="text-faint">·</span> : null}
              <Entity id={id} label={sim.assets[id]?.name ?? id} />
            </span>
          ))}
        </span>
      </td>
      <td className={cell}>
        <div className="flex items-center gap-3">
          <Bar value={cycleShare(b)} />
          <span className="font-mono text-[12.5px] whitespace-nowrap tabular-nums text-ink-2">
            {b.cycleDay} of {b.cycleDays}
          </span>
        </div>
      </td>
      <td className={cn(cell, "text-right font-mono tabular-nums text-ink")}>{formatNumber(b.forecastKg)}</td>
      <td className={cn(cell, "text-right font-mono tabular-nums text-ink")}>{formatNumber(gradePct, 1)}</td>
      <td className={cn(last, "whitespace-nowrap text-ink-2")}>{dayLabel(dispatchMs(b))}</td>
    </tr>
  );
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function Detail({ batch, sim, all, onBack, onOpen, onClose }: { batch: Batch; sim: SimState; all: Batch[]; onBack: () => void; onOpen: (id: string) => void; onClose: () => void }) {
  // Previous and next run through every batch in season order (stage, then code), so the footer never depends on the filters.
  const i = all.findIndex((b) => b.id === batch.id);
  const prev = i > 0 ? all[i - 1] : undefined;
  const next = i >= 0 && i < all.length - 1 ? all[i + 1] : undefined;

  const trace = () => {
    useStudio.getState().open(null);
    twin().selectBatch(batch.id, { trace: true, fly: true });
  };

  return (
    <Page
      icon={<Sprout className="size-5" />}
      title={batch.code}
      meta={`${batch.cropName} · ${batch.variety} · ${stageLabel(batch.stage)}`}
      onClose={onClose}
      right={
        <Btn kind="quiet" icon={<Route />} onClick={trace}>
          Trace in the twin
        </Btn>
      }
      footer={
        <>
          <Btn kind="quiet" icon={<ChevronLeft />} disabled={!prev} onClick={() => prev && onOpen(prev.id)}>
            {prev ? prev.code : "Previous batch"}
          </Btn>
          <span className="flex-1 text-center font-mono text-[12px] text-muted tabular-nums">{i >= 0 ? `${i + 1} of ${all.length}` : ""}</span>
          <Btn kind="quiet" icon={<ChevronRight />} disabled={!next} onClick={() => next && onOpen(next.id)} className="flex-row-reverse">
            {next ? next.code : "Next batch"}
          </Btn>
        </>
      }
    >
      <CropDetail batch={batch} sim={sim} onBack={onBack} />
    </Page>
  );
}
