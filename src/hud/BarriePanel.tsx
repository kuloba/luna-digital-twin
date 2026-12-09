import { AnimatePresence, motion } from "motion/react";
import { Box, Droplets, Lightbulb, Maximize2, Ruler, X as Close } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { nextCameraN, twin, useTwin } from "@/sim/store";
import { climate, CROP, fertigation, history, rowState, rowStates, RESERVOIR_GAL, type RowState } from "@/barrie/sim";
import { CART, cartXs, COUNTS, FRAME, IN, INFERRED, MEASURED, ROOM, ROWS, TOWER } from "@/barrie/spec";
import { useBarrie } from "@/barrie/store";
import { Eyebrow, Progress, Segmented, Sparkline, StatusMark } from "./ui";

const PANEL_W = 372;

/** Barrie's HUD: the panel on the right and the controls bottom left. */
export function barrieInsets(width: number) {
  void width;
  return { top: 72, bottom: 72, left: 24, right: PANEL_W + 28 };
}

const REFS = [
  { src: "/barrie-ref/1.jpg", label: "Plan" },
  { src: "/barrie-ref/2.jpg", label: "Plan, zoomed" },
  { src: "/barrie-ref/3.jpg", label: "Rack elevation" },
  { src: "/barrie-ref/4.jpg", label: "Front elevation" },
  { src: "/barrie-ref/5.jpg", label: "Front, planted" },
  { src: "/barrie-ref/6.jpg", label: "Carts, end view" },
];

function useNow(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

const toWorld = (px: number, py: number) => [(ROOM.width / 2 - px) * IN, (ROOM.depth / 2 - py) * IN] as const;

export function flyToRow(id?: string) {
  if (!id) return;
  const r = ROWS.find((x) => x.id === id)!;
  const [x, z] = toWorld((r.x0 + r.x1) / 2, r.cy);
  useTwin.setState({ camera: { target: [x, 1.4, z], extent: [FRAME.length * IN + 1.2, 3.2, FRAME.depth * IN + 1.4], n: nextCameraN() } });
}

export function BarrieHud() {
  return (
    <>
      <BarriePanel />
      <BarrieControls />
    </>
  );
}

type Tab = "room" | "rows" | "drawing";

function BarriePanel() {
  useNow();
  const selected = useBarrie((s) => s.selected);
  const [tab, setTab] = useState<Tab>("room");
  return (
    <aside
      data-hud
      className="pointer-events-auto absolute top-[68px] right-3 bottom-3 z-20 flex flex-col overflow-hidden panel"
      style={{ width: PANEL_W }}
    >
      <div className="flex flex-col gap-1 border-b border-line px-4 pt-3.5 pb-3">
        <div className="flex items-center gap-2">
          <Eyebrow>Site · Grow room</Eyebrow>
          <span className="ml-auto rounded-full bg-luna-soft px-2 py-0.5 text-[10px] font-medium text-luna-ink ring-1 ring-luna-line ring-inset">Fidelity test</span>
        </div>
        <div className="text-[18px] font-medium tracking-[-0.01em] text-ink">Barrie GY1</div>
        <div className="text-[11.5px] leading-snug text-muted">
          Built 1:1 from <span className="font-mono text-[11px]">Barrie-GY1.skp</span> (Jan 2020). Dimensions in feet and inches, as drawn.
        </div>
        <Segmented
          className="mt-2 self-start"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "room", label: "Room" },
            { value: "rows", label: "Rows" },
            { value: "drawing", label: "Drawing" },
          ]}
        />
      </div>
      <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
        <AnimatePresence initial={false}>{selected ? <RowCard key={selected} id={selected} /> : null}</AnimatePresence>
        {tab === "room" ? <RoomTab /> : tab === "rows" ? <RowsTab /> : <DrawingTab />}
      </div>
    </aside>
  );
}

function Tile({ label, value, unit, sub, data, tone }: { label: string; value: string; unit?: string; sub?: ReactNode; data?: number[]; tone?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[8px] bg-panel-2 px-3 py-2.5 ring-1 ring-line ring-inset">
      <span className="text-[11px] text-muted">{label}</span>
      <div className="flex items-baseline gap-1">
        <span className="text-[19px] leading-none font-medium tracking-[-0.01em] text-ink tabular">{value}</span>
        {unit ? <span className="text-[11px] text-muted">{unit}</span> : null}
      </div>
      {data ? <Sparkline data={data} color={tone ?? "#4f6d8f"} width={140} height={22} className="w-full" /> : null}
      {sub ? <span className="text-[10.5px] text-faint">{sub}</span> : null}
    </div>
  );
}

function RoomTab() {
  const c = climate();
  const f = fertigation();
  const hist = useMemo(
    () => ({
      temp: history(climate, (v) => v.temp),
      rh: history(climate, (v) => v.rh),
      vpd: history(climate, (v) => v.vpd),
      co2: history(climate, (v) => v.co2),
      ec: history(fertigation, (v) => v.ec),
      ph: history(fertigation, (v) => v.ph),
    }),
    // A fresh 24 h every minute is plenty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.floor(Date.now() / 60_000)],
  );
  const rows = rowStates();
  const kg = rows.reduce((a, r) => a + r.kg, 0);
  const week = rows.filter((r) => r.toHarvest <= 7).reduce((a, r) => a + r.kg, 0);
  return (
    <>
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-[12px] font-semibold text-ink">Climate</h3>
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted">
            <Lightbulb className={cn("size-3.5", c.lights ? "text-luna-ink" : "text-faint")} />
            {c.lights ? "Lights on · 06:00–24:00" : "Lights off · night"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Tile label="Air temp" value={formatNumber(c.temp, 1)} unit="°C" data={hist.temp} sub="Band 20–24" />
          <Tile label="Humidity" value={formatNumber(c.rh, 0)} unit="% RH" data={hist.rh} sub="Band 60–75" />
          <Tile label="VPD" value={formatNumber(c.vpd, 2)} unit="kPa" data={hist.vpd} sub="Leafy greens 0.7–1.0" />
          <Tile label="CO₂" value={formatNumber(c.co2, 0)} unit="ppm" data={hist.co2} sub="Enriched in photoperiod" />
          <Tile label="PPFD at canopy" value={formatNumber(c.ppfd, 0)} unit="µmol/m²/s" sub={`DLI ${formatNumber((c.ppfd * 18 * 3600) / 1e6, 1)} mol`} />
          <Tile label="Air movement" value={formatNumber(c.airflow, 2)} unit="m/s" sub="Between tower faces" />
        </div>
      </section>
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-[12px] font-semibold text-ink">Fertigation</h3>
          <span className={cn("ml-auto flex items-center gap-1.5 text-[11px]", f.pump ? "text-info-ink" : "text-muted")}>
            <Droplets className="size-3.5" />
            {f.pump ? `Pump on · ${formatNumber(f.flow, 1)} L/min` : "Pump resting · 15 on / 15 off"}
          </span>
        </div>
        <div className="flex flex-col gap-2 rounded-[8px] bg-panel-2 px-3 py-2.5 ring-1 ring-line ring-inset">
          <div className="flex items-baseline justify-between">
            <span className="text-[11px] text-muted">Reservoir (under the bench)</span>
            <span className="font-mono text-[11.5px] text-ink tabular">
              {formatNumber(f.gallons, 0)} / {RESERVOIR_GAL} gal
            </span>
          </div>
          <Progress value={f.level} tone={f.level < 0.35 ? "warn" : "info"} />
          <span className="text-[10.5px] text-faint">Auto top-up in {Math.floor(f.nextTopUpMin / 60)} h {f.nextTopUpMin % 60} min</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Tile label="EC" value={formatNumber(f.ec, 2)} unit="mS/cm" data={hist.ec} tone="#3f7fd6" sub="Target 1.5–1.8" />
          <Tile label="pH" value={formatNumber(f.ph, 2)} data={hist.ph} tone="#3f7fd6" sub="Target 5.8–6.2" />
          <Tile label="Water temp" value={formatNumber(f.waterTemp, 1)} unit="°C" />
          <Tile label="Dissolved O₂" value={formatNumber(f.do, 1)} unit="mg/L" />
        </div>
      </section>
      <section className="flex flex-col gap-2.5">
        <h3 className="text-[12px] font-semibold text-ink">On the racks</h3>
        <div className="grid grid-cols-3 gap-2">
          <Count n={COUNTS.towers} label="towers" />
          <Count n={COUNTS.sites} label="plant sites" />
          <Count n={Math.round(kg)} label="kg standing" />
          <Count n={COUNTS.rows} label="rows" />
          <Count n={COUNTS.carts} label="carts" />
          <Count n={Math.round(week)} label="kg in 7 days" />
        </div>
      </section>
    </>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  return (
    <div className="flex flex-col rounded-[8px] bg-panel-2 px-2.5 py-2 ring-1 ring-line ring-inset">
      <span className="text-[16px] leading-tight font-medium text-ink tabular">{formatNumber(n)}</span>
      <span className="text-[10.5px] text-muted">{label}</span>
    </div>
  );
}

function RowsTab() {
  const rows = rowStates();
  const selected = useBarrie((s) => s.selected);
  const hover = useBarrie((s) => s.hover);
  const pick = (id: string) => {
    useBarrie.getState().select(id);
    flyToRow(id);
  };
  return (
    <section className="flex flex-col gap-1">
      {(["L", "R"] as const).map((side) => (
        <div key={side} className="flex flex-col gap-1">
          <Eyebrow className="mt-1 mb-1">{side === "L" ? "Left run · L1–L7" : "Right run · R1–R7"}</Eyebrow>
          {rows
            .filter((r) => r.row.side === side)
            .map((r) => (
              <button
                key={r.row.id}
                type="button"
                onClick={() => pick(r.row.id)}
                onMouseEnter={() => useBarrie.getState().setHover(r.row.id)}
                onMouseLeave={() => useBarrie.getState().setHover(undefined)}
                className={cn("flex items-center gap-2.5 rounded-[7px] px-2 py-1.5 text-left hover:bg-panel-3", (selected === r.row.id || hover === r.row.id) && "bg-select-soft")}
              >
                <span className="w-6 font-mono text-[11.5px] font-semibold text-ink">{r.row.id}</span>
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: CROP[r.crop].leaf }} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[12px] text-ink">{r.crop}</span>
                    <span className="font-mono text-[10.5px] text-muted tabular">
                      d{Math.floor(r.day)}/{r.cycle}
                    </span>
                  </div>
                  <Progress value={r.growth} height={4} tone={r.mark === "warn" ? "warn" : r.toHarvest < 1 ? "luna" : "ok"} />
                </div>
                <StatusMark mark={r.mark} size={8} />
              </button>
            ))}
        </div>
      ))}
    </section>
  );
}

function RowCard({ id }: { id: string }) {
  useNow(2000);
  const r: RowState = rowState(id);
  const isFrame = r.row.kind === "frame";
  return (
    <motion.section
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-2.5 rounded-[10px] bg-panel px-3.5 py-3 ring-2 ring-select ring-inset"
    >
      <div className="flex items-center gap-2">
        <Box className="size-4 text-select" />
        <span className="text-[13px] font-semibold text-ink">Row {r.row.id}</span>
        <span className="text-[11.5px] text-muted">{isFrame ? "LightRack frame" : "Open cart row"}</span>
        <button type="button" onClick={() => useBarrie.getState().select(undefined)} className="ml-auto flex size-6 items-center justify-center rounded-[5px] text-muted hover:bg-panel-3 hover:text-ink" aria-label="Close">
          <Close className="size-3.5" />
        </button>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="size-2.5 self-center rounded-full" style={{ background: CROP[r.crop].leaf }} />
        <span className="text-[16px] font-medium text-ink">{r.crop}</span>
        <span className="ml-auto font-mono text-[11.5px] text-muted">
          day {Math.floor(r.day)} of {r.cycle}
        </span>
      </div>
      <Progress value={r.growth} tone={r.mark === "warn" ? "warn" : "ok"} />
      {r.note ? (
        <div className={cn("flex items-start gap-2 rounded-[7px] px-2.5 py-2 text-[11.5px] ring-1 ring-inset", r.mark === "warn" ? "bg-warn-soft text-luna-ink ring-warn-line" : "bg-info-soft text-info-ink ring-info-line")}>
          <StatusMark mark={r.mark} size={8} className="mt-1" color="currentColor" />
          {r.note}
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px]">
        <Def k="Harvest">{r.toHarvest < 0.5 ? "Now" : `in ${Math.ceil(r.toHarvest)} days`}</Def>
        <Def k="Standing">{formatNumber(r.kg, 1)} kg</Def>
        <Def k="Towers">
          {r.towersPlanted} / {CART.perRow * CART.towers}
        </Def>
        <Def k="Sites">{formatNumber(r.towersPlanted * TOWER.sites)}</Def>
        <Def k="Carts">
          {CART.perRow} × {CART.towers} towers
        </Def>
        <Def k="Lights">{isFrame ? `${FRAME.glowPerSide * 2} ZipGlow bars` : "None (staged)"}</Def>
      </dl>
      <div className="flex gap-1.5">
        {cartXs(r.row).map((_, i) => (
          <div key={i} className={cn("flex-1 rounded-[5px] px-2 py-1 text-center font-mono text-[10.5px] ring-1 ring-inset", r.cart === i ? "bg-warn-soft text-luna-ink ring-warn-line" : "bg-panel-2 text-muted ring-line")}>
            Cart {i + 1}
          </div>
        ))}
      </div>
    </motion.section>
  );
}

function Def({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-line py-1">
      <dt className="text-muted">{k}</dt>
      <dd className="text-right text-ink tabular">{children}</dd>
    </div>
  );
}

function DrawingTab() {
  const [open, setOpen] = useState<number | undefined>(undefined);
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-[12px] font-semibold text-ink">References</h3>
        <div className="grid grid-cols-3 gap-1.5">
          {REFS.map((r, i) => (
            <button key={r.src} type="button" onClick={() => setOpen(i)} className="group flex flex-col gap-1 text-left">
              <img src={r.src} alt={r.label} className="aspect-[16/10] w-full rounded-[6px] object-cover ring-1 ring-line group-hover:ring-select" />
              <span className="text-[10px] text-muted">{r.label}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="mb-1 text-[12px] font-semibold text-ink">Taken from the drawing</h3>
        {MEASURED.map((m) => (
          <div key={m.label} className="flex items-baseline gap-2 border-b border-line py-1.5 text-[11.5px]">
            <span className="flex-1 text-ink">{m.label}</span>
            <span className="font-mono text-[11px] text-ink tabular">{m.value}</span>
            <span className="w-[86px] text-right text-[10px] text-faint">{m.from}</span>
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="mb-1 flex items-center gap-2 text-[12px] font-semibold text-ink">
          Inferred <span className="rounded-full bg-warn-soft px-1.5 py-px text-[10px] font-medium text-luna-ink ring-1 ring-warn-line ring-inset">amber in the scene</span>
        </h3>
        {INFERRED.map((m) => (
          <div key={m.label} className="flex flex-col gap-0.5 border-b border-line py-1.5 text-[11.5px]">
            <div className="flex items-baseline gap-2">
              <span className="flex-1 text-ink">{m.label}</span>
              <span className="font-mono text-[11px] text-ink">{m.value}</span>
            </div>
            <span className="text-[10.5px] leading-snug text-muted">{m.why}</span>
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-1 text-[11.5px] text-muted">
        <h3 className="mb-1 text-[12px] font-semibold text-ink">Counts built</h3>
        {COUNTS.frames} LightRack frames · {COUNTS.rows} rows · {COUNTS.carts} carts · {COUNTS.towers} towers · {formatNumber(COUNTS.sites)} plant sites · {COUNTS.glow} ZipGlow bars · {COUNTS.huskyLights * 2} seedling tubes on {3} Husky units
      </section>
      <AnimatePresence>
        {open !== undefined ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(undefined)}
            className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-[#0b121b]/70 p-10 backdrop-blur-sm"
          >
            <figure className="flex max-h-full max-w-full flex-col items-center gap-2">
              <img src={REFS[open].src} alt={REFS[open].label} className="max-h-[calc(100vh-120px)] max-w-full rounded-[8px] shadow-2xl" />
              <figcaption className="text-[12px] text-white/80">{REFS[open].label} · Barrie-GY1.skp</figcaption>
            </figure>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function BarrieControls() {
  const dims = useBarrie((s) => s.dims);
  const camView = useTwin((s) => s.camView);
  const btn = "flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium transition-colors";
  return (
    <div data-hud className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-1 p-1 panel">
      <button type="button" onClick={() => useBarrie.getState().setDims(!dims)} className={cn(btn, dims ? "bg-select-soft text-select-ink" : "text-ink-2 hover:bg-panel-3")}>
        <Ruler className="size-3.5" /> Dimensions
      </button>
      <div className="mx-0.5 h-5 w-px bg-line" />
      <Segmented
        size="sm"
        value={camView}
        onChange={(v) => twin().setCamView(v)}
        options={[
          { value: "3d", label: "3D" },
          { value: "2d", label: "Plan" },
        ]}
      />
      <button
        type="button"
        onClick={() => {
          useBarrie.getState().select(undefined);
          useBarrie.getState().setSite("barrie");
        }}
        className={cn(btn, "text-ink-2 hover:bg-panel-3")}
      >
        <Maximize2 className="size-3.5" /> Whole room
      </button>
    </div>
  );
}
