import { Pause, Truck } from "lucide-react";
import { useEffect } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { useTwin } from "@/sim/store";
import type { SimState } from "@/sim/types";
import { BatchLink, Btn, Card, Chip, type Column, CopyBtn, DataTable, Entity, EmptyState, Facts, LinkBtn, ListRow, ObjectTitle, Page, rowCls, Select, SectionTitle, StatStrip, type Tone } from "@/studio/kit";
import {
  CAPACITY,
  CASES_PER_PALLET,
  HOLD_MIN,
  HOLD_NOTE,
  TRUCKS,
  buildOrders,
  coldStore,
  customerNote,
  dueText,
  doorSlots,
  hhmm,
  moveEffect,
  onDay,
  palletsAt,
  reasonFor,
  resolveParam,
  span,
  stageNote,
  causeOf,
  verdictFor,
  type Dispatch as Order,
  type OrderState,
} from "@/studio/data/dispatch";
import { useHolds } from "@/studio/data/safety";
import { openTaskLike, useOps } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

const MIN = 60_000;
const HOUR = 60 * MIN;
const LINK = /(TRK-\d+|DOCK-\d+|CR-\d+|[A-Z]{3}-\d{4})/g;

/** Text with ids turned into links: trucks, doors and cold rooms show in the twin, batch codes open the batch. */
function Linked({ text }: { text: string }) {
  return (
    <>
      {text.split(LINK).map((part, i) => (i % 2 ? /^[A-Z]{3}-\d{4}$/.test(part) ? <BatchLink key={i} id={part} /> : <Entity key={i} id={part} /> : <span key={i}>{part}</span>))}
    </>
  );
}

const STATE_TONE: Record<OrderState, Tone> = { "On hold": "crit", "On time": "neutral", Tight: "warn", "Won't fill": "crit", "Not ready": "warn" };

/** Opens Food safety on the batch that holds the order. */
function FoodSafetyBtn({ d }: { d: Order }) {
  if (!d.held) return null;
  return (
    <Btn kind="ghost" className="-ml-3 h-8" onClick={() => useStudio.getState().open("safety", d.held!.batch.id)}>
      Food safety for {d.held.batch.code}
    </Btn>
  );
}
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Batches of an order with where each one is now, for the table. */
function Batches({ d, now }: { d: Order; now: number }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {d.parts.map((p) => (
        <span key={p.batch.id} className="whitespace-nowrap">
          <BatchLink id={p.batch.id} />{" "}
          <span className="text-[12.5px] text-muted">{stageNote(p, now)}</span>
        </span>
      ))}
    </span>
  );
}

function orderColumns(now: number, later: boolean): Column<Order>[] {
  return [
    {
      key: "customer",
      header: "Customer",
      render: (d) => (
        <span className="block min-w-0">
          <span className="block max-w-[280px] truncate text-ink">{d.customer}</span>
          <span className="block font-mono text-[11.5px] text-muted">{d.id}</span>
        </span>
      ),
    },
    { key: "cases", header: "Cases", align: "right", width: 84, render: (d) => formatNumber(d.cases) },
    { key: "batches", header: "Batches and stage", render: (d) => <Batches d={d} now={now} /> },
    { key: "truck", header: "Truck", width: 84, render: (d) => <Entity id={d.truckId} /> },
    { key: "due", header: "Due", align: "right", width: 120, render: (d) => (later ? dueText(d.dueAt, now) : hhmm(d.dueAt)) },
    { key: "state", header: "State", width: 110, render: (d) => <Chip tone={STATE_TONE[d.state]}>{d.state}</Chip> },
  ];
}

/** Today's departures from now to 18:00: one lane per truck, loading progress against the time left. */
function Strip({ today, now, selected, onPick }: { today: Order[]; now: number; selected?: string; onPick: (id: string) => void }) {
  const end = onDay(now, "18:00");
  const width = Math.max(1, end - now);
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - now) / width) * 100));
  const ticks: number[] = [];
  const first = new Date(now);
  first.setMinutes(0, 0, 0);
  for (let t = first.getTime() + HOUR; t < end; t += HOUR) if (t > now) ticks.push(t);

  return (
    <div>
      {today.map((d) => {
        const won = d.state === "Won't fill";
        const fills = Number.isFinite(d.fullAt) && d.fullAt < d.departAt;
        const fillEnd = fills ? d.fullAt : d.departAt;
        const fillTone = won ? "bg-crit" : d.state === "Tight" ? "bg-warn" : "bg-ink-2";
        const held = d.state === "On hold" && d.held;
        const note = won
          ? `Won't fill by ${hhmm(d.departAt)}: ${Math.floor(palletsAt(d, d.fillFrom, d.departAt))} of ${CAPACITY}. ${sentence(reasonFor(d))}.`
          : d.state === "Tight"
            ? `Full at ${hhmm(d.fullAt)}, ${span(d.margin)} before departure.${d.blocker ? ` ${sentence(causeOf(d))}.` : ""}`
            : null;
        const on = selected === d.id;
        return (
          <div key={d.id} className="grid grid-cols-[minmax(190px,230px)_minmax(0,1fr)] items-center gap-5 border-b border-line py-3 last:border-b-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[13px]">
                <Entity id={d.truckId} />
                <LinkBtn className="truncate text-muted hover:text-select-ink" onClick={() => onPick(d.id)}>
                  {d.customer.split(" · ")[0]}
                </LinkBtn>
              </div>
              <div className="mt-0.5 font-mono text-[12px] tabular-nums text-muted">
                {d.loaded} of {CAPACITY} pallets · leaves {hhmm(d.departAt)}
                {d.holds.length ? ` (held ${d.holds.length * HOLD_MIN} min)` : ""}
              </div>
              {held && d.held ? (
                <div className="mt-0.5 flex flex-wrap items-center text-[11.5px] leading-snug text-crit-ink">
                  <span>On hold: {d.held.reason.toLowerCase()}.</span>
                  <FoodSafetyBtn d={d} />
                </div>
              ) : null}
              {note ? <div className={cn("mt-0.5 text-[11.5px] leading-snug", won ? "text-crit-ink" : "text-warn-ink")}><Linked text={note} /></div> : null}
            </div>
            <button
              type="button"
              onClick={() => onPick(d.id)}
              aria-label={`${d.truckId} lane, ${d.id}`}
              aria-current={on || undefined}
              className={cn("relative h-12 w-full", rowCls({ selected: on }))}
            >
              <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-panel-3" />
              <span className="absolute inset-y-0 left-0 w-0.5 bg-select-ink" aria-hidden />
              {!won && fills && d.departAt > d.fullAt ? (
                <span className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-panel-4" style={{ left: `${pct(fillEnd)}%`, right: `${100 - pct(d.departAt)}%` }} />
              ) : null}
              <span className={cn("absolute top-1/2 h-2 -translate-y-1/2 rounded-full", fillTone)} style={{ left: 0, width: `${pct(fillEnd)}%` }} />
              {d.holds.map((h) => (
                <span
                  key={h.id}
                  title={`Held ${HOLD_MIN} min from ${hhmm(h.start)}`}
                  className="absolute top-0 bottom-0 border-x border-select-line bg-select-soft"
                  style={{ left: `${pct(h.start)}%`, width: `${Math.max(0.6, pct(h.end) - pct(h.start))}%` }}
                />
              ))}
              {d.blocker && d.blocker.readyAt > now ? (
                <span className="absolute top-0 bottom-0 w-px bg-ink-2" style={{ left: `${pct(d.blocker.readyAt)}%` }} aria-hidden />
              ) : null}
              <span className="absolute top-0 bottom-0 w-0.5 bg-ink" style={{ left: `calc(${pct(d.departAt)}% - 1px)` }} aria-hidden />
            </button>
          </div>
        );
      })}
      <div className="grid grid-cols-[minmax(190px,230px)_minmax(0,1fr)] gap-5 pt-2">
        <span className="font-mono text-[11px] text-faint">Now {hhmm(now)}</span>
        <div className="relative h-4">
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 font-mono text-[11px] text-faint" style={{ left: `${pct(t)}%` }}>
              {hhmm(t)}
            </span>
          ))}
          <span className="absolute right-0 font-mono text-[11px] text-faint">18:00</span>
        </div>
      </div>
    </div>
  );
}

/** Everything about one order: the truck, what is in it, and the actions. */
function Detail({ d, sim, now }: { d: Order; sim: SimState; now: number }) {
  // The half-made move is kept per order, so leaving the page does not lose it or offer to log it twice.
  const [to, setTo] = usePageState(`dispatch.${d.id}.to`, "");
  const [logged, setLogged] = usePageState(`dispatch.${d.id}.logged`, false);
  const tasks = useOps((s) => s.tasks);
  const holdTitle = `Hold ${d.truckId} for ${d.id}, ${HOLD_MIN} min`;
  const holdTask = openTaskLike({ title: holdTitle, target: d.truckId }, tasks);
  const holdNow = () => {
    // addTask writes the one log line for the hold. Holds stack: each one adds another quarter hour.
    useOps.getState().addTask({ title: holdTitle, kind: "dispatch", target: d.truckId, dueAt: clockNow() + HOLD_MIN * MIN, estMin: HOLD_MIN, status: "todo", source: "person", note: HOLD_NOTE });
  };
  const releaseHold = (id: string) => useOps.getState().setTaskStatus(id, "done");
  const truck = sim.assets[d.truckId];
  const temp = truck?.metrics.temp?.value;
  const door = `DOCK-${d.truckId.split("-")[1]}`;
  const pallets = Math.ceil(d.cases / CASES_PER_PALLET);
  const effect = to && !d.later ? moveEffect(sim, useOps.getState().tasks, d, to, now) : null;
  const others = TRUCKS.filter((t) => t !== d.truckId);

  return (
    <Card role="region" className="p-5" aria-label={`Order ${d.id}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <ObjectTitle>{d.customer}</ObjectTitle>
          <div className="mt-1 text-[12.5px] text-muted">
            <span className="font-mono">{d.id}</span> · {formatNumber(d.cases)} cases · due {d.later ? dueText(d.dueAt, now) : hhmm(d.dueAt)} on <Entity id={d.truckId} />
          </div>
        </div>
        <Chip tone={STATE_TONE[d.state]}>{d.state}</Chip>
      </div>

      <div className="mt-5 grid gap-6 @min-[800px]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div>
          <SectionTitle>Truck</SectionTitle>
          <Facts
            items={[
              [
                "Truck",
                <>
                  <Entity id={d.truckId} /> <span className="text-muted">· door </span>
                  <Entity id={door} />
                </>,
              ],
              d.later ? ["Leaves", dueText(d.dueAt, now)] : ["Reefer", temp != null ? `${formatNumber(temp, 1)} °C` : "No reading"],
            ]}
          />
        </div>

        <div>
          <SectionTitle>What is in it</SectionTitle>
          <div className="-mx-3">
            {d.parts.map((p) => (
              <ListRow
                key={p.batch.id}
                title={
                  <span className="flex min-w-0 items-center gap-2">
                    <BatchLink id={p.batch.id} />
                    <span className="truncate text-muted">
                      {p.batch.cropName}, {p.batch.variety}
                    </span>
                  </span>
                }
                value={`${formatNumber(p.batch.forecastKg)} kg`}
                note={stageNote(p, now)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <FoodSafetyBtn d={d} />
        {d.later ? (
          <span className="text-[13px] text-muted">Later orders are changed on the day they leave.</span>
        ) : (
          <>
            <Btn icon={<Pause />} onClick={holdNow} aria-label={`Hold ${d.truckId} for ${HOLD_MIN} minutes`}>
              Hold {d.truckId} {HOLD_MIN} min
            </Btn>
            {d.holds.map((h) => (
              <Btn key={h.id} kind="ghost" onClick={() => releaseHold(h.id)}>
                Held until {hhmm(h.end)}. Release
              </Btn>
            ))}
            {holdTask ? (
              <Btn kind="ghost" onClick={() => useStudio.getState().open("tasks", holdTask.id)}>
                Open task
              </Btn>
            ) : null}
            <CopyBtn text={customerNote(d, sim, now)} label="Copy customer note" />
          </>
        )}
      </div>

      {d.later ? null : (
        <div className="mt-5 border-t border-line pt-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-[260px]">
              <Select
                label="Move this order to another truck"
                value={to}
                onChange={(v) => {
                  setTo(v);
                  setLogged(false);
                }}
                options={[{ value: "", label: "Move to another truck…" }, ...others.map((t) => ({ value: t, label: t }))]}
                className="w-full max-w-none"
              />
            </div>
            {effect ? (
              <Btn
                kind="primary"
                icon={<Truck />}
                disabled={logged}
                onClick={() => {
                  useOps.getState().log(`Proposed moving ${d.id} from ${d.truckId} to ${to}. Not applied. ${to} would carry ${effect.toAfter} of ${CAPACITY} pallets and leave at ${hhmm(effect.toDepart)}.`, d.truckId);
                  setLogged(true);
                }}
              >
                {logged ? "Proposal logged" : "Log proposal"}
              </Btn>
            ) : null}
          </div>
          {effect ? (
            <Card className="mt-3 bg-panel-2 px-4 py-3 text-[13px]">
              <div className="text-muted">Effect of the move. Nothing is changed until someone applies it.</div>
              <ul className="mt-2 space-y-1.5">
                <li>
                  <Entity id={d.truckId} /> carries {effect.fromAfter} of {CAPACITY} pallets, down from {d.loaded}.
                </li>
                <li className={effect.over ? "text-warn-ink" : undefined}>
                  <Entity id={to} /> carries {effect.toAfter} of {CAPACITY} pallets, up from {effect.toLoaded}
                  {effect.over ? `, ${effect.over} over capacity` : ""}.
                </li>
                <li className={effect.lateBy > 0 ? "text-warn-ink" : undefined}>
                  {effect.lateBy > 0
                    ? `${to} leaves at ${hhmm(effect.toDepart)}, ${span(effect.lateBy)} after the ${hhmm(d.dueAt)} due time.`
                    : `${to} leaves at ${hhmm(effect.toDepart)}, in time for the ${hhmm(d.dueAt)} due time.`}
                </li>
              </ul>
              <p className="mt-2 text-[11.5px] text-muted">
                {formatNumber(d.cases)} cases at {CASES_PER_PALLET} cases a pallet is {pallets} pallets. Pack size per order isn't recorded yet, so this is an estimate.
              </p>
            </Card>
          ) : null}
        </div>
      )}
    </Card>
  );
}

export default function Dispatch({ param }: PageProps) {
  const sim = useTwin((s) => s.live);
  const tasks = useOps((s) => s.tasks);
  const lotHolds = useHolds((s) => s.holds);
  const now = clockNow();
  const { today, later } = buildOrders(sim, tasks, now, lotHolds);
  const all = [...today, ...later];

  const worst = [...today].sort((a, b) => rank(a.state) - rank(b.state) || a.dueAt - b.dueAt)[0] ?? later[0];
  // The picked order is in the address; it is also kept, so coming back from the menu finds it again.
  const [kept, setKept] = usePageState<string | undefined>("dispatch.order", undefined);
  const named = resolveParam(param, today, later);
  useEffect(() => {
    if (named) setKept(named);
  }, [named, setKept]);
  const selected = all.find((d) => d.id === (named ?? kept)) ?? worst;
  const pick = (id: string) => {
    setKept(id);
    useStudio.getState().swap(id);
  };

  const v = verdictFor(today);
  const cold = coldStore(sim);
  const doors = doorSlots(sim);
  const doorsIn = doors.filter((x) => sim.assets[x.id]?.detail?.truckAtDoor).length;

  return (
    <Page icon={<Truck className="size-5" />} title="Orders and trucks" meta="What leaves, when">
      {!all.length ? (
        <EmptyState title="No orders" body="Orders appear here when they are booked to a truck." />
      ) : (
        <div className="flex flex-col gap-6 px-6 py-6">
          <p className={cn("text-[15px] leading-[1.55]", v.tone === "crit" ? "text-crit-ink" : "text-ink")}>
            <Linked text={v.text} />
          </p>

          <section aria-label="Departures today">
            <SectionTitle right={<span className="text-[12px] text-muted">Now to 18:00 today</span>}>Departures</SectionTitle>
            <Card className="px-5 py-2">
              {today.length ? <Strip today={today} now={now} selected={selected?.id} onPick={pick} /> : <EmptyState compact title="No trucks leave today." />}
            </Card>
          </section>

          <section aria-label="Cold store and doors">
            <StatStrip
              items={[
                ...cold.map((c) => ({
                  label: c.name,
                  value: `${formatNumber(c.occupancy)} %`,
                  hint: `${c.pallets} of ${c.capacity} pallets · ${formatNumber(c.temp, 1)} °C${c.alert ? ` · ${c.alert.title}` : ""}`,
                  tone: (c.alert ? "warn" : "neutral") as Tone,
                })),
                { label: "Doors with a truck", value: `${doorsIn} of ${doors.length}`, hint: `Next slots ${doors.map((x) => x.slot).join(", ")}` },
              ]}
            />
          </section>

          <section aria-label="Today's orders">
            <SectionTitle>Today</SectionTitle>
            <Card>
              <DataTable columns={orderColumns(now, false)} rows={today} rowKey={(d) => d.id} selectedKey={selected?.id} onRow={(d) => pick(d.id)} empty="No orders leave today." />
            </Card>
          </section>

          {selected ? <Detail key={selected.id} d={selected} sim={sim} now={now} /> : null}

          {later.length ? (
            <section aria-label="Later orders">
              <SectionTitle>Later</SectionTitle>
              <Card>
                <DataTable columns={orderColumns(now, true)} rows={later} rowKey={(d) => d.id} selectedKey={selected?.id} onRow={(d) => pick(d.id)} />
              </Card>
            </section>
          ) : null}
        </div>
      )}
    </Page>
  );
}

function rank(s: OrderState) {
  return s === "On hold" ? -1 : s === "Won't fill" ? 0 : s === "Tight" ? 1 : s === "Not ready" ? 2 : 3;
}

