import { ArrowRight, Camera, Cpu, Image as ImageIcon, Radio, Wifi, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn, formatAgo, formatKg, formatNumber } from "@/lib/format";
import { CUCUMBER_STAGES, edgeRates, FRUIT_KG, harvestForecast, PICK_RIPENESS, PLANTS_PER_ROW, RIPEN_PER_DAY, RIPENESS_STAGES, rowYield, stageIndex, summarise, type CvSummary } from "@/sim/cv";
import { CV_LENSES, twin, useTwin, type CvLens } from "@/sim/store";
import type { CompartmentCv, Plant } from "@/sim/types";
import { CompartmentForecast } from "./Forecast";
import { CucumberParts, FruitIcon, TomatoParts } from "./fruit-icons";
import { EntityChip } from "./RichText";
import { Num, Section, StatusMark } from "./ui";
import { clockNow } from "@/lib/clock";
import { currentSkin } from "@/lib/theme";

/**
 * Inspector bodies built from computer-vision plant state. Nothing here is a
 * photograph: every mark is drawn from the few hundred bytes per plant that
 * the edge node syncs after inference.
 */

const stagesFor = (crop: CompartmentCv["crop"]) => (crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES);

/* ------------------------------------------------------------------ */
/* Ripeness / size distribution                                       */
/* ------------------------------------------------------------------ */

export function StageBar({ sum, crop, legend = true }: { sum: CvSummary; crop: CompartmentCv["crop"]; legend?: boolean }) {
  const stages = stagesFor(crop);
  const total = sum.stages.reduce((a, b) => a + b, 0) || 1;
  return (
    <div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full ring-1 ring-black/5">
        {sum.stages.map((v, i) => (
          <div key={i} className="h-full transition-[width] duration-700" style={{ width: `${(v / total) * 100}%`, background: stages[i].color }} />
        ))}
      </div>
      {legend ? (
        <div className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1">
          {stages.map((st, i) => (
            <div key={st.label} className="flex items-center gap-1.5 text-[10.5px] text-muted">
              <FruitIcon crop={crop} color={st.color} size={13} className="shrink-0" />
              <span className="truncate">{st.label}</span>
              <span className="ml-auto font-mono text-faint tabular">{formatNumber((sum.stages[i] / total) * 100)}%</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[7px] bg-panel-2 px-2.5 py-2">
      <span className="text-[10.5px] text-muted">{label}</span>
      <span className="flex items-baseline gap-1">
        <span className="font-mono text-[15px] font-medium tracking-[-0.02em] text-ink tabular">{value}</span>
        {unit ? <span className="text-[10px] text-muted">{unit}</span> : null}
      </span>
      {sub ? <span className="text-[10px] text-faint">{sub}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Compartment                                                        */
/* ------------------------------------------------------------------ */

export function CompartmentVision({ compId }: { compId: string }) {
  const comp = useTwin((s) => s.sim.cv[compId]);
  const lens = useTwin((s) => s.cvLens);
  const setLens = useTwin((s) => s.setCvLens);
  const sum = useMemo(() => summarise(Object.values(comp.plants), comp.crop, comp.imagesToday), [comp]);
  const rows = useMemo(() => comp.rows.map((r) => ({ row: r, y: rowYield(comp, r), pests: r.plantIds.filter((id) => (comp.plants[id].seen.pestLevel ?? 0) > 0.08).length })), [comp]);
  const maxY = Math.max(...rows.map((r) => r.y), 0.01);
  const minY = Math.min(...rows.map((r) => r.y));
  const tomato = comp.crop === "TOMATO";
  return (
    <>
      <Section
        title={
          <span className="flex items-center gap-1.5">
            <Camera className="size-3.5 text-luna-ink" /> Crop vision · {tomato ? "tomatoes" : "cucumbers"}
          </span>
        }
        action={<span className="text-[10.5px] text-faint">last pass {formatAgo(sum.lastScan)}</span>}
      >
        <div className="rounded-[8px] bg-panel-2 p-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[10.5px] text-muted">Ready to pick · next 7 days</div>
              <div className="flex items-baseline gap-1">
                <Num value={sum.readyKg7d / 1000} digits={2} className="text-[30px] leading-none font-light tracking-[-0.035em] tabular text-ink" />
                <span className="text-[11px] text-muted">t</span>
              </div>
            </div>
            <div className="text-right text-[10.5px] leading-[1.45] text-muted">
              <div>
                <span className="font-mono text-ink-2">{formatNumber(sum.fruits)}</span> fruit counted
              </div>
              <div>
                <span className="font-mono text-ink-2">{formatNumber(sum.plants)}</span> plants imaged
              </div>
            </div>
          </div>
          <div className="mt-3">
            <StageBar sum={sum} crop={comp.crop} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat label={tomato ? "Trusses / plant" : "Fruit / plant"} value={formatNumber(tomato ? sum.trusses / Math.max(1, sum.plants) : sum.fruits / Math.max(1, sum.plants), 1)} />
          <Stat label="Head height" value={formatNumber(sum.avgHeight, 2)} unit="m" />
          <Stat label="Stem Ø" value={formatNumber(sum.avgStem, 1)} unit="mm" />
        </div>
        {sum.pests.length ? (
          <button type="button" onClick={() => setLens("pests")} className="flex items-center gap-2 rounded-[7px] bg-warn-soft px-3 py-2 text-left text-[11.5px] text-luna-ink ring-1 ring-warn-line ring-inset">
            <StatusMark mark="warn" size={7} />
            <span className="flex-1">
              {sum.pests.map((p) => `${p.kind} · ${formatNumber(p.plants)} plants`).join("  ·  ")}
            </span>
            <span className="font-medium">{lens === "pests" ? "Showing" : "Show"} →</span>
          </button>
        ) : null}
      </Section>

      <Section title="Harvest forecast · 14 days" action={<span className="text-[10.5px] text-faint">from camera ripeness</span>}>
        <CompartmentForecast compId={compId} />
      </Section>

      <Section title="Rows · ready kg/m² next 7 d" action={<span className="text-[10.5px] text-faint">click a row</span>}>
        <div className="flex h-[92px] items-end gap-1.5 rounded-[8px] bg-panel-2 px-2.5 pt-3 pb-2">
          {rows.map(({ row, y, pests }) => (
            <button
              key={row.id}
              type="button"
              title={`${row.id} · ${formatNumber(y, 2)} kg/m²`}
              onClick={() => twin().select(row.id, { fly: true })}
              onMouseEnter={() => twin().hover(row.id)}
              onMouseLeave={() => twin().hover(undefined)}
              className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
            >
              {pests ? <StatusMark mark="warn" size={7} /> : null}
              <span className="w-full rounded-t-[4px] bg-[#7fb48c] transition-all group-hover:bg-[#2f9e5b]" style={{ height: `${24 + ((y - minY) / Math.max(0.001, maxY - minY)) * 76}%` }} />
              <span className="font-mono text-[9px] text-faint">{row.index + 1}</span>
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Row                                                                */
/* ------------------------------------------------------------------ */

export function RowVision({ rowId, compId }: { rowId: string; compId: string }) {
  const comp = useTwin((s) => s.sim.cv[compId]);
  const plantId = useTwin((s) => s.plantId);
  const lens = useTwin((s) => s.cvLens);
  const setLens = useTwin((s) => s.setCvLens);
  const row = comp.rows.find((r) => r.id === rowId)!;
  const plants = row.plantIds.map((id) => comp.plants[id]);
  const sum = useMemo(() => summarise(plants, comp.crop), [comp]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = plantId && comp.plants[plantId]?.row === rowId ? comp.plants[plantId] : undefined;
  return (
    <>
      <Section
        title={
          <span className="flex items-center gap-1.5">
            <Camera className="size-3.5 text-luna-ink" /> What the camera sees
          </span>
        }
        action={<CameraFrameButton rowId={rowId} plantId={selected?.id} scannedAt={selected?.scannedAt ?? sum.lastScan} crop={comp.crop} />}
      >
        <RowStrip plants={plants} crop={comp.crop} selectedId={selected?.id} rowId={rowId} lens={lens} />
        <div className="flex rounded-[7px] bg-panel-3 p-0.5" role="radiogroup" aria-label="Crop vision lens">
          {CV_LENSES.map((l) => (
            <button
              key={l.key}
              type="button"
              role="radio"
              aria-checked={lens === l.key}
              title={l.hint}
              onClick={() => setLens(l.key)}
              className={cn(
                "h-7 min-w-0 flex-1 truncate rounded-[6px] px-1 text-[12px] font-medium transition-colors",
                lens === l.key ? "bg-panel text-ink shadow-[0_0_0_1px_rgb(15_27_42/0.08),0_1px_2px_rgb(15_27_42/0.08)]" : "text-muted hover:text-ink",
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
        <LensTiles lens={lens} comp={comp} rowId={rowId} plants={plants} sum={sum} />
        <LensDetail lens={lens} comp={comp} rowId={rowId} plants={plants} sum={sum} />
      </Section>
      {selected ? (
        <PlantCard plant={selected} crop={comp.crop} lens={lens} />
      ) : (
        <div className="rounded-[8px] border border-dashed border-line-2 px-3 py-2.5 text-[11.5px] text-muted">Click a plant in the strip (or in the 3D crop) to see exactly what the camera measured.</div>
      )}
      <div className="flex items-start gap-2 rounded-[8px] bg-luna-soft/60 px-3 py-2.5 text-[11.5px] leading-[1.5] text-ink-2 ring-1 ring-luna-line ring-inset">
        <Cpu className="mt-0.5 size-3.5 shrink-0 text-luna-ink" />
        <span>
          This row is drawn from <span className="font-mono font-medium text-ink">{formatNumber(plants.length * 9.2 * 1.15, 0)} KB</span> of plant state. The {formatNumber(plants.length * 9.2 * 6)} photos behind it never left <EntityChip id="EDGE-01" size="sm" />.
        </span>
      </div>
    </>
  );
}

/* Lens helpers: the same colours the canvas uses, so the strip and the 3D crop agree. */

const HEAD_TARGET = 3.15;
const GROWTH = { behind: "#5b8fd6", on: "#3f9a56", stretched: "#d9a43c" } as const;
const PEST_COLOR = (p: Plant) => (p.seen.pest === "Botrytis" ? "#dc4a3d" : "#e59b1a");
const flagged = (p: Plant) => !!p.seen.pest && p.seen.pestLevel > 0.08;
const growthOf = (p: Plant): keyof typeof GROWTH => {
  const d = p.seen.height - HEAD_TARGET;
  return d < -0.08 ? "behind" : d > 0.1 ? "stretched" : "on";
};
const READY_AT: Record<CompartmentCv["crop"], number> = { TOMATO: 3.4, CUCUMBER: 3.6 };
const READY_COLOR: Record<CompartmentCv["crop"], string> = { TOMATO: "#cf3326", CUCUMBER: "#2f7d33" };
const MUTED_FRUIT = "#c3cac0";

interface LensProps {
  lens: CvLens;
  comp: CompartmentCv;
  rowId: string;
  plants: Plant[];
  sum: CvSummary;
}

function LensTiles({ lens, comp, rowId, plants, sum }: LensProps) {
  const tomato = comp.crop === "TOMATO";
  const fc = useMemo(() => harvestForecast(plants, comp.crop), [plants, comp.crop]);
  if (lens === "yield") {
    const y = rowYield(comp, comp.rows.find((r) => r.id === rowId)!);
    const avg = comp.rows.reduce((a, r) => a + rowYield(comp, r), 0) / comp.rows.length;
    const d = ((y - avg) / Math.max(0.001, avg)) * 100;
    return (
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Ready · 7 d" value={formatKg(sum.readyKg7d)} />
        <Stat label="Yield · 7 d" value={formatNumber(y, 2)} unit="kg/m²" />
        <Stat label="vs house avg" value={`${d >= 0 ? "+" : "−"}${formatNumber(Math.abs(d))}`} unit="%" sub={`${formatNumber(avg, 2)} kg/m² avg`} />
      </div>
    );
  }
  if (lens === "pests") {
    const hit = plants.filter(flagged);
    const peak = Math.max(0, ...hit.map((p) => p.seen.pestLevel));
    const kinds = [...new Set(hit.map((p) => p.seen.pest!))];
    return (
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Plants flagged" value={formatNumber(hit.length * 9.2)} sub={`of ${formatNumber(sum.plants)}`} />
        <Stat label="Peak pressure" value={hit.length ? formatNumber(peak * 100) : "0"} unit="%" />
        <Stat label="Pest" value={kinds.length ? kinds.join(", ") : "None"} sub={kinds.length ? "scout to confirm" : "clean last pass"} />
      </div>
    );
  }
  if (lens === "growth") {
    const behind = plants.filter((p) => growthOf(p) === "behind").length;
    return (
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Head height" value={formatNumber(sum.avgHeight, 2)} unit="m" sub={sum.avgHeight < HEAD_TARGET - 0.08 ? `behind ${HEAD_TARGET} m` : "on target"} />
        <Stat label="Behind target" value={formatNumber(behind * 9.2)} sub={`of ${formatNumber(sum.plants)} plants`} />
        <Stat label="Stem Ø" value={formatNumber(sum.avgStem, 1)} unit="mm" />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      <Stat label="Ready · 7 d" value={formatKg(sum.readyKg7d)} />
      <Stat label="Fruit on row" value={formatNumber(sum.fruits)} />
      <Stat label={tomato ? "Red now" : "Pick size now"} value={formatKg(fc.readyNowKg)} />
    </div>
  );
}

function LensDetail({ lens, comp, plants, sum }: LensProps) {
  const fc = useMemo(() => harvestForecast(plants, comp.crop), [plants, comp.crop]);
  if (lens === "ripeness") {
    return (
      <div className="rounded-[8px] bg-panel-2 px-3 py-2.5">
        <div className="mb-2 text-[10.5px] text-muted">{comp.crop === "TOMATO" ? "Fruit by ripeness" : "Fruit by size"} · this row</div>
        <StageBar sum={sum} crop={comp.crop} />
      </div>
    );
  }
  if (lens === "yield") {
    const bars = [fc.readyNowKg, ...fc.days];
    const max = Math.max(...bars, 0.01);
    return (
      <div className="rounded-[8px] bg-panel-2 px-3 py-2.5">
        <div className="mb-2 flex items-baseline justify-between text-[10.5px] text-muted">
          <span>Reaching pick ripeness · next 14 days</span>
          <span className="font-mono text-faint">{formatKg(bars.reduce((a, b) => a + b, 0))}</span>
        </div>
        <div className="flex h-[54px] items-end gap-[3px]">
          {bars.map((v, i) => (
            <span
              key={i}
              title={`${i === 0 ? "Ready now" : `Day ${i}`} · ${formatKg(v)}`}
              className="flex-1 rounded-t-[2px] transition-[height] duration-700"
              style={{ height: `${Math.max(3, (v / max) * 100)}%`, background: i === 0 ? READY_COLOR[comp.crop] : i <= 7 ? "#2f9e5b" : "#9cc7a8" }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[9.5px] text-faint">
          <span>now</span>
          <span>+7 d</span>
          <span>+14 d</span>
        </div>
      </div>
    );
  }
  if (lens === "pests") {
    const hit = plants.filter(flagged).sort((a, b) => b.seen.pestLevel - a.seen.pestLevel);
    if (!hit.length)
      return (
        <div className="flex items-center gap-2 rounded-[8px] bg-ok-soft px-3 py-2.5 text-[11.5px] text-ok-ink">
          <StatusMark mark="ok" size={7} />
          PestScout saw nothing on this row's last pass.
        </div>
      );
    return (
      <div className="flex flex-col gap-1 rounded-[8px] bg-panel-2 px-2 py-2">
        <div className="px-1 pb-0.5 text-[10.5px] text-muted">Flagged plants · worst first</div>
        {hit.slice(0, 5).map((p) => (
          <button key={p.id} type="button" onClick={() => twin().selectPlant(p.id, p.row)} className="grid grid-cols-[62px_1fr_90px_32px] items-center gap-2 rounded-[6px] px-1 py-1 text-left transition-colors hover:bg-panel-3">
            <span className="font-mono text-[10.5px] text-ink-2">{p.id.split("-").pop()}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-line">
              <span className="block h-full rounded-full" style={{ width: `${Math.min(100, p.seen.pestLevel * 100)}%`, background: PEST_COLOR(p) }} />
            </span>
            <span className="truncate text-[10.5px] text-muted">{p.seen.pest}</span>
            <span className="text-right font-mono text-[10px] text-ink-2">{formatNumber(p.seen.pestLevel * 100)}%</span>
          </button>
        ))}
        {hit.length > 5 ? <div className="px-1 text-[10px] text-faint">+{hit.length - 5} more in the strip</div> : null}
      </div>
    );
  }
  const counts = { behind: 0, on: 0, stretched: 0 };
  plants.forEach((p) => counts[growthOf(p)]++);
  const n = Math.max(1, plants.length);
  return (
    <div className="rounded-[8px] bg-panel-2 px-3 py-2.5">
      <div className="mb-2 text-[10.5px] text-muted">Head height vs. {HEAD_TARGET} m target · this row</div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full ring-1 ring-black/5">
        {(Object.keys(GROWTH) as (keyof typeof GROWTH)[]).map((k) => (
          <div key={k} className="h-full transition-[width] duration-700" style={{ width: `${(counts[k] / n) * 100}%`, background: GROWTH[k] }} />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-x-3">
        {(Object.keys(GROWTH) as (keyof typeof GROWTH)[]).map((k) => (
          <div key={k} className="flex items-center gap-1.5 text-[10.5px] text-muted">
            <span className="size-2 shrink-0 rounded-full" style={{ background: GROWTH[k] }} />
            <span>{k === "on" ? "On target" : k === "behind" ? "Behind" : "Stretched"}</span>
            <span className="ml-auto font-mono text-faint tabular">{formatNumber((counts[k] / n) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function RowStrip({ plants, crop, selectedId, rowId, lens }: { plants: Plant[]; crop: CompartmentCv["crop"]; selectedId?: string; rowId: string; lens: CvLens }) {
  const [hover, setHover] = useState<number | null>(null);
  const stages = stagesFor(crop);
  const W = 352;
  const H = 150;
  const base = H - 16;
  const top = 10;
  const step = W / PLANTS_PER_ROW;
  const targetY = base - (HEAD_TARGET / 3.4) * (base - top);
  const growth = lens === "growth";
  // Dark in the dark theme, and inside a skin's black right panel.
  const dark = useTwin((s) => s.theme === "dark" || (s.skin !== "classic" && currentSkin().slab));
  const muted = dark ? "#56636d" : MUTED_FRUIT;
  return (
    <div className="relative rounded-[8px] bg-[linear-gradient(180deg,#f7faf8,#eef3ef)] ring-1 ring-line ring-inset [:root[data-theme=dark]_&]:bg-[linear-gradient(180deg,#17222c,#121b24)] [:root[data-slab=on]_&]:bg-[linear-gradient(180deg,rgb(255_255_255/0.05),rgb(255_255_255/0.02))]">
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} className="block">
        {/* gutter + canopy guides */}
        <line x1={0} x2={W} y1={base} y2={base} stroke="#cbd5cf" strokeWidth={1} />
        <line x1={0} x2={W} y1={targetY} y2={targetY} stroke={growth ? GROWTH.on : "#9fb7a6"} strokeDasharray="3 3" strokeWidth={growth ? 1.1 : 0.75} />
        <text x={W - 4} y={targetY - 3} textAnchor="end" fontSize={8} fill={growth ? GROWTH.on : "#7d9585"} fontFamily="Geist Mono">
          {HEAD_TARGET} m head target
        </text>
        {plants.map((p, i) => {
          const cx = step * i + step / 2;
          const head = base - (p.seen.height / 3.4) * (base - top);
          const sel = p.id === selectedId;
          const hov = hover === i;
          const pest = flagged(p);
          // Stem + leaf colour carry the plant-level lenses (growth, pests); fruit carries ripeness and yield.
          const plantColor = growth ? GROWTH[growthOf(p)] : lens === "pests" ? (pest ? PEST_COLOR(p) : dark ? "#55635c" : "#a9b8ad") : lens === "yield" ? (dark ? "#5f7a5c" : "#9db59a") : "#5b8a52";
          const leafColor = growth ? GROWTH[growthOf(p)] : lens === "pests" ? (pest ? PEST_COLOR(p) : dark ? "#5f6e66" : "#bccabf") : lens === "yield" ? (dark ? "#6c8669" : "#b2c6ae") : "#79a86c";
          return (
            <g key={p.id} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => twin().selectPlant(p.id, rowId)} style={{ cursor: "pointer" }}>
              <rect x={cx - step / 2 + 0.5} y={top - 6} width={step - 1} height={base - top + 14} rx={4} fill={sel ? "color-mix(in srgb, var(--color-select) 12%, transparent)" : hov ? "rgb(128 128 128 / 0.08)" : "transparent"} stroke={sel ? "var(--color-select)" : "none"} strokeWidth={1.5} />
              {pest && (lens === "ripeness" || lens === "pests") ? (
                <circle cx={cx} cy={(head + base) / 2} r={(lens === "pests" ? 6 : 4) + p.seen.pestLevel * (lens === "pests" ? 14 : 10)} fill={PEST_COLOR(p)} opacity={lens === "pests" ? 0.22 + p.seen.pestLevel * 0.35 : 0.14 + p.seen.pestLevel * 0.2} />
              ) : null}
              <line x1={cx} x2={cx} y1={base} y2={head} stroke={plantColor} strokeWidth={growth ? 1.8 : 1.3} strokeLinecap="round" />
              {/* leaves */}
              {[0.35, 0.6, 0.85].map((h) => (
                <path key={h} d={`M${cx},${base - h * (base - head)} q ${i % 2 ? 6 : -6},-3 ${i % 2 ? 7 : -7},-8`} stroke={leafColor} strokeWidth={1.1} fill="none" opacity={0.7} />
              ))}
              {p.seen.trusses.map((t, k) => {
                const y = base - t.h * (base - head) * 0.92;
                const color =
                  lens === "yield" ? (t.ripeness >= READY_AT[crop] ? READY_COLOR[crop] : muted) : lens === "pests" ? muted : stages[stageIndex(t.ripeness)].color;
                // Cucumbers hang one per node: draw them as long as a tomato truss is wide, hanging from the wire.
                const tf =
                  crop === "TOMATO"
                    ? `translate(${cx + (k % 2 ? 2.8 : -2.8)} ${y}) scale(${(1.5 + t.fruits * 0.32) * 1.15})`
                    : `translate(${cx + (k % 2 ? 3 : -3)} ${y + 3}) rotate(${k % 2 ? 108 : 132}) scale(${3.4 + Math.min(1, t.ripeness / 4.5) * 1.6})`;
                return (
                  <g key={k} transform={tf} opacity={growth || lens === "pests" ? 0.35 : 1}>
                    {crop === "TOMATO" ? <TomatoParts color={color} /> : <CucumberParts color={color} />}
                  </g>
                );
              })}
              {growth ? (
                <circle cx={cx} cy={head} r={2.6} fill={GROWTH[growthOf(p)]} stroke="white" strokeWidth={0.8} />
              ) : lens === "ripeness" ? (
                Array.from({ length: Math.min(4, p.seen.flowers) }, (_, k) => <circle key={k} cx={cx - 3 + k * 2} cy={head - 2.5} r={1.1} fill="#f2d14a" />)
              ) : null}
              {i % 5 === 0 || sel ? (
                <text x={cx} y={H - 4} textAnchor="middle" fontSize={7.5} fill={sel ? "#9a5b05" : "#94a3b8"} fontFamily="Geist Mono">
                  P{String(i + 1).padStart(2, "0")}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {hover !== null ? (
        <div className="pointer-events-none absolute top-1.5 left-2 rounded-[6px] bg-panel/95 px-1.5 py-0.5 font-mono text-[10px] text-ink-2 shadow-[0_0_0_1px_rgb(15_27_42/0.08)]">
          {stripTip(plants[hover], crop, lens)}
        </div>
      ) : null}
    </div>
  );
}

function stripTip(p: Plant, crop: CompartmentCv["crop"], lens: CvLens) {
  if (lens === "pests") return `${p.id} · ${flagged(p) ? `${p.seen.pest} ${formatNumber(p.seen.pestLevel * 100)}%` : "clean"}`;
  if (lens === "growth") {
    const d = (p.seen.height - HEAD_TARGET) * 100;
    return `${p.id} · ${formatNumber(p.seen.height, 2)} m · ${d >= 0 ? "+" : "−"}${formatNumber(Math.abs(d))} cm`;
  }
  if (lens === "yield") {
    const ready = p.seen.trusses.filter((t) => t.ripeness >= READY_AT[crop]).reduce((a, t) => a + t.fruits, 0);
    return `${p.id} · ${ready} fruit ready in 7 d · ${formatNumber(ready * FRUIT_KG[crop], 1)} kg`;
  }
  return `${p.id} · ${formatNumber(p.seen.height, 2)} m · ${p.seen.trusses.length} ${crop === "TOMATO" ? "trusses" : "nodes"}`;
}

function PlantCard({ plant, crop, lens }: { plant: Plant; crop: CompartmentCv["crop"]; lens: CvLens }) {
  const stages = stagesFor(crop);
  const cv = plant.seen;
  const trusses = [...cv.trusses].sort((a, b) => b.h - a.h);
  const fresh = clockNow() - plant.scannedAt < 180_000;
  const T = crop === "TOMATO" ? "T" : "N";
  const rate = RIPEN_PER_DAY[crop];
  return (
    <div className="animate-rise rounded-[8px] bg-panel p-3 ring-1 ring-select/45 ring-inset">
      <div className="flex items-center gap-2">
        <span className="font-mono text-[12px] font-medium text-ink">{plant.id}</span>
        <span className="text-[10.5px] text-faint">scanned {formatAgo(plant.scannedAt)}</span>
        <span className={cn("ml-auto rounded-full px-1.5 py-px font-mono text-[9.5px]", fresh ? "bg-ok-soft text-ok-ink" : "bg-panel-2 text-muted")}>{fresh ? "fresh scan" : "from last pass"}</span>
      </div>
      <div className="mt-2.5 grid grid-cols-4 gap-1.5">
        <Mini label="Head" value={`${formatNumber(cv.height, 2)} m`} />
        <Mini label="Stem Ø" value={`${formatNumber(cv.stem, 1)} mm`} />
        <Mini label="Flowers" value={formatNumber(cv.flowers)} />
        <Mini label={crop === "TOMATO" ? "Trusses" : "Nodes"} value={formatNumber(cv.trusses.length)} />
      </div>
      {lens === "ripeness" ? (
        <div className="mt-3 flex flex-col gap-1">
          {trusses.map((t, i) => {
            const si = stageIndex(t.ripeness);
            return (
              <div key={i} className="grid grid-cols-[26px_1fr_16px_58px_26px] items-center gap-2">
                <span className="font-mono text-[9.5px] text-faint">{T}{cv.trusses.length - i}</span>
                <span className="flex h-1.5 gap-px overflow-hidden rounded-full">
                  {stages.map((st, k) => (
                    <span key={k} className="flex-1" style={{ background: k <= si ? st.color : "var(--color-line)" }} />
                  ))}
                </span>
                <FruitIcon crop={crop} color={stages[si].color} size={16} />
                <span className="truncate text-[10.5px] text-muted">{stages[si].label}</span>
                <span className="text-right font-mono text-[10px] text-ink-2">×{t.fruits}</span>
              </div>
            );
          })}
        </div>
      ) : lens === "yield" ? (
        <div className="mt-3 flex flex-col gap-1">
          {trusses.map((t, i) => {
            const days = (PICK_RIPENESS - t.ripeness) / rate;
            const pct = Math.max(0, Math.min(1, t.ripeness / PICK_RIPENESS));
            const ready = t.ripeness >= READY_AT[crop];
            return (
              <div key={i} className="grid grid-cols-[26px_1fr_54px_44px] items-center gap-2">
                <span className="font-mono text-[9.5px] text-faint">{T}{cv.trusses.length - i}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-line">
                  <span className="block h-full rounded-full" style={{ width: `${pct * 100}%`, background: ready ? READY_COLOR[crop] : "#9cc7a8" }} />
                </span>
                <span className={cn("text-[10.5px]", days <= 0 ? "font-medium text-ink" : "text-muted")}>{days <= 0 ? "pick now" : `in ${Math.ceil(days)} d`}</span>
                <span className="text-right font-mono text-[10px] text-ink-2">{formatNumber(t.fruits * FRUIT_KG[crop], 2)} kg</span>
              </div>
            );
          })}
          <div className="mt-1 flex justify-between border-t border-line pt-1.5 text-[10.5px] text-muted">
            <span>Ready in 7 days</span>
            <span className="font-mono text-ink-2">{formatNumber(trusses.filter((t) => t.ripeness >= READY_AT[crop]).reduce((a, t) => a + t.fruits * FRUIT_KG[crop], 0), 2)} kg</span>
          </div>
        </div>
      ) : lens === "pests" ? (
        flagged(plant) ? (
          <div className="mt-3 rounded-[6px] bg-warn-soft px-2.5 py-2 ring-1 ring-warn-line ring-inset">
            <div className="flex items-center gap-2 text-[11.5px] font-medium text-luna-ink">
              <StatusMark mark="warn" size={7} /> {cv.pest}
              <span className="ml-auto font-mono text-[11px]">{formatNumber(cv.pestLevel * 100)}%</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel">
              <span className="block h-full rounded-full" style={{ width: `${Math.min(100, cv.pestLevel * 100)}%`, background: PEST_COLOR(plant) }} />
            </div>
            <div className="mt-1.5 text-[10.5px] text-muted">Pressure from the last pass · scout to confirm before treating.</div>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 rounded-[6px] bg-ok-soft px-2.5 py-2 text-[11px] text-ok-ink">
            <StatusMark mark="ok" size={7} /> No pest pressure on this plant's last scan.
          </div>
        )
      ) : (
        <GrowthDetail plant={plant} />
      )}
      {lens !== "pests" && flagged(plant) ? (
        <div className="mt-2.5 flex items-center gap-2 rounded-[6px] bg-warn-soft px-2 py-1.5 text-[11px] text-luna-ink">
          <StatusMark mark="warn" size={7} />
          {cv.pest} · pressure {formatNumber(cv.pestLevel * 100)}% · scout to confirm
        </div>
      ) : null}
      <SyncedRecord plant={plant} />
    </div>
  );
}

function GrowthDetail({ plant }: { plant: Plant }) {
  const cv = plant.seen;
  const g = growthOf(plant);
  const d = (cv.height - HEAD_TARGET) * 100;
  const lo = 2.6;
  const hi = 3.5;
  const pos = (v: number) => `${Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 100}%`;
  return (
    <div className="mt-3">
      <div className="flex items-baseline gap-2 text-[11.5px]">
        <span className="size-2 shrink-0 self-center rounded-full" style={{ background: GROWTH[g] }} />
        <span className="font-medium text-ink">{g === "on" ? "On target" : g === "behind" ? "Behind target" : "Stretched"}</span>
        <span className="ml-auto font-mono text-[11px] text-ink-2">
          {d >= 0 ? "+" : "−"}
          {formatNumber(Math.abs(d))} cm
        </span>
      </div>
      <div className="relative mt-2 h-1.5 rounded-full bg-line">
        <span className="absolute inset-y-0 rounded-full bg-ok-soft" style={{ left: pos(HEAD_TARGET - 0.08), right: `calc(100% - ${pos(HEAD_TARGET + 0.1)})` }} />
        <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel" style={{ left: pos(cv.height), background: GROWTH[g] }} />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9.5px] text-faint">
        <span>{lo} m</span>
        <span>{HEAD_TARGET} m target</span>
        <span>{hi} m</span>
      </div>
      <div className="mt-2 text-[10.5px] leading-[1.45] text-muted">
        Stem {formatNumber(cv.stem, 1)} mm {cv.stem < 10.5 ? "· thin, generative push may help" : cv.stem > 12.5 ? "· thick, plant is vegetative" : "· balanced"} · {cv.flowers} open flowers at the head.
      </div>
    </div>
  );
}

/** The payload the edge node syncs for one plant: this is all the twin needs. */
function plantRecord(plant: Plant) {
  const cv = plant.seen;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    schema: "plant-state/1",
    plant: plant.id,
    scanned_at: new Date(plant.scannedAt).toISOString().slice(0, 19) + "Z",
    source: `CAM-${plant.row.slice(0, 2)}`,
    head_m: r2(cv.height),
    stem_mm: r2(cv.stem),
    flowers: cv.flowers,
    trusses: cv.trusses.map((t) => [r2(t.h), r2(t.ripeness), t.fruits]),
    ...(cv.pest && cv.pestLevel > 0.08 ? { pest: { kind: cv.pest, level: r2(cv.pestLevel) } } : {}),
  };
}

function SyncedRecord({ plant }: { plant: Plant }) {
  const [open, setOpen] = useState(false);
  const record = plantRecord(plant);
  const bytes = new TextEncoder().encode(JSON.stringify(record)).length;
  // Keep each truss triple on one line so the record reads like a table.
  const pretty = JSON.stringify(record, null, 2).replace(/\[\s+([^[\]{}]+?)\s+\]/g, (_, inner: string) => `[${inner.replace(/\s+/g, " ")}]`);
  return (
    <div className="mt-2.5 rounded-[6px] bg-panel-2 px-2.5 py-2">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
        <span className="text-[11px] font-medium text-ink-2">Synced record</span>
        <span className="font-mono text-[10.5px] font-medium text-ink">{formatNumber(bytes)} B</span>
        <span className="truncate text-[10.5px] text-faint">vs ~4.2 MB per photo</span>
        <span className="ml-auto shrink-0 text-[10.5px] font-medium text-luna-ink">{open ? "Hide" : "View"}</span>
      </button>
      {open ? <pre className="scroll-thin mt-2 max-h-[200px] overflow-auto rounded-[6px] bg-[#0f1b2a] px-2.5 py-2 font-mono text-[10px] leading-[1.5] text-[#d7e3f0]">{pretty}</pre> : null}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[6px] bg-panel-2 px-2 py-1.5">
      <div className="text-[9.5px] text-muted">{label}</div>
      <div className="font-mono text-[11.5px] font-medium text-ink">{value}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Camera frame (placeholder photo)                                   */
/* ------------------------------------------------------------------ */

const FRAMES: Record<CompartmentCv["crop"], { src: string; alt: string }> = {
  TOMATO: { src: "/cv/tomatoes-on-vine.jpg", alt: "Tomato trusses on the vine" },
  CUCUMBER: { src: "/cv/cucumbers-on-vine.jpg", alt: "Cucumbers hanging on the high wire" },
};

/**
 * The photo behind the plant state, on request. Frames stay on the edge node;
 * opening one pulls a single image, which is the exception and not the feed.
 */
function CameraFrameButton({ rowId, plantId, scannedAt, crop }: { rowId: string; plantId?: string; scannedAt: number; crop: CompartmentCv["crop"] }) {
  const [open, setOpen] = useState(false);
  const subject = plantId ?? rowId;
  const frame = FRAMES[crop];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Last frame of ${subject} · ${formatAgo(scannedAt)}`}
        className="flex items-center gap-1.5 rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink"
      >
        <ImageIcon className="size-3.5 text-luna-ink" /> View image
      </button>
      {open ? <CameraFrameViewer subject={subject} scannedAt={scannedAt} frame={frame} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CameraFrameViewer({ subject, scannedAt, frame, onClose }: { subject: string; scannedAt: number; frame: { src: string; alt: string }; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0b1420]/55 p-8 backdrop-blur-[3px]" onClick={onClose} role="dialog" aria-modal aria-label={`Camera frame, ${subject}`}>
      <figure className="flex max-h-full w-[min(920px,100%)] flex-col overflow-hidden rounded-[11px] bg-panel shadow-[0_30px_80px_-20px_rgb(0_0_0/0.55)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <Camera className="size-4 text-luna-ink" />
          <span className="text-[13px] font-semibold text-ink">{subject}</span>
          <span className="text-[11.5px] text-muted">· scout bot camera · {formatAgo(scannedAt)}</span>
          <span className="ml-2 rounded-full bg-panel-3 px-2 py-px font-mono text-[9.5px] text-muted">PLACEHOLDER FRAME</span>
          <button type="button" onClick={onClose} aria-label="Close image (Esc)" className="ml-auto grid size-7 place-items-center rounded-[6px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
        <img src={frame.src} alt={`${frame.alt}, ${subject}`} className="min-h-0 w-full flex-1 object-contain bg-black" />
        <figcaption className="flex items-center gap-2 px-4 py-2.5 text-[11.5px] text-muted">
          <Cpu className="size-3.5 shrink-0 text-luna-ink" />
          Pulled on request from <EntityChip id="EDGE-01" size="sm" />. The twin itself runs on the plant state read from frames like this one, not the photos.
        </figcaption>
      </figure>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Camera rail                                                        */
/* ------------------------------------------------------------------ */

export function CameraRail({ compId }: { compId: string }) {
  const comp = useTwin((s) => s.sim.cv[compId]);
  const sum = useMemo(() => summarise(Object.values(comp.plants), comp.crop, comp.imagesToday), [comp]);
  return (
    <Section title="Bot position" action={<span className="text-[10.5px] text-faint">pass {comp.passes} today</span>}>
      <div className="rounded-[8px] bg-panel-2 px-3 pt-3 pb-2.5">
        <div className="relative h-8">
          <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-line-2" />
          {comp.rows.map((r, i) => (
            <div key={r.id} className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-[#b5c1cc]" style={{ left: `${((i + 0.5) / comp.rows.length) * 100}%` }} />
          ))}
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-[left] duration-1000 ease-linear" style={{ left: `${comp.scan * 100}%` }}>
            <div className="flex h-6 w-9 items-center justify-center rounded-[6px] bg-solid text-on-solid shadow-md">
              <Camera className="size-3.5" />
            </div>
            <div className="absolute -bottom-2 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-luna" />
          </div>
        </div>
        <div className="mt-2 flex justify-between font-mono text-[9.5px] text-faint">
          <span>row 1</span>
          <span>{comp.scanDir === 1 ? "sweeping east →" : "← sweeping west"}</span>
          <span>row {comp.rows.length}</span>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Images today" value={formatNumber(comp.imagesToday)} />
        <Stat label="Raw size" value={formatNumber(sum.rawGb, 1)} unit="GB" sub="stays on-site" />
        <Stat label="Synced" value={formatNumber(sum.syncedMb, 2)} unit="MB" sub="plant state" />
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Edge node: the bandwidth story                                     */
/* ------------------------------------------------------------------ */

export function EdgeStory() {
  const cv = useTwin((s) => s.sim.cv);
  const { images, rawGb, syncedMb, rawMbps, syncKbps, ratio } = useMemo(() => edgeRates(cv), [cv]);
  return (
    <>
      <Section title="What left the site today">
        <div className="rounded-[8px] bg-panel-2 p-3">
          <BarRow label="Photos captured" value={`${formatNumber(rawGb, 1)} GB`} sub={`${formatNumber(images)} images · kept on-site`} pct={100} color="#c7d2dc" />
          <BarRow label="Plant state synced" value={`${formatNumber(syncedMb, 1)} MB`} sub="trusses, ripeness, size, pests" pct={Math.max(0.6, (syncedMb / (rawGb * 1024)) * 100)} color="#f0a43a" />
          <div className="mt-3 flex items-baseline gap-1.5 border-t border-line pt-2.5">
            <span className="text-[26px] leading-none font-light tracking-[-0.035em] tabular text-ink">{formatNumber(ratio)}×</span>
            <span className="text-[11.5px] text-muted">less data than shipping photos</span>
          </div>
        </div>
      </Section>
      <Section title="Pipeline">
        <div className="flex items-stretch gap-1 rounded-[8px] bg-panel-2 p-2">
          <Hop icon={<Camera className="size-3.5" />} title="3 rails" sub="6 img / plant" />
          <ArrowRight className="mt-4 size-3 shrink-0 text-faint" />
          <Hop icon={<Cpu className="size-3.5" />} title="Edge" sub="2 × L4 · 38 img/s" accent />
          <ArrowRight className="mt-4 size-3 shrink-0 text-faint" />
          <Hop icon={<Radio className="size-3.5" />} title="State" sub="1.15 KB / plant" />
          <ArrowRight className="mt-4 size-3 shrink-0 text-faint" />
          <Hop icon={<Wifi className="size-3.5" />} title="Twin" sub="~140 ms" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Uplink if photos" value={formatNumber(rawMbps, 0)} unit="Mbps" sub="sustained, all day" />
          <Stat label="Uplink used" value={formatNumber(syncKbps, 1)} unit="kbps" sub="of 12 Mbps LTE" />
        </div>
      </Section>
    </>
  );
}


function BarRow({ label, value, sub, pct, color }: { label: string; value: string; sub: string; pct: number; color: string }) {
  return (
    <div className="mt-1 first:mt-0">
      <div className="flex items-baseline justify-between">
        <span className="text-[11.5px] font-medium text-ink-2">{label}</span>
        <span className="font-mono text-[12px] font-medium text-ink">{value}</span>
      </div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-panel ring-1 ring-black/5">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <div className="mt-0.5 text-[10px] text-faint">{sub}</div>
    </div>
  );
}

function Hop({ icon, title, sub, accent }: { icon: ReactNode; title: string; sub: string; accent?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col items-center gap-1 rounded-[6px] px-1 py-2 text-center", accent ? "bg-luna-soft ring-1 ring-luna-line ring-inset" : "bg-panel")}>
      <span className={cn("flex size-6 items-center justify-center rounded-full", accent ? "bg-panel text-luna-ink" : "bg-panel-2 text-ink-2")}>{icon}</span>
      <span className="text-[11px] font-medium text-ink">{title}</span>
      <span className="text-[9.5px] leading-tight text-muted">{sub}</span>
    </div>
  );
}
