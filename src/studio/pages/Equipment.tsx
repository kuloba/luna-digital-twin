import { BatteryCharging, Check, ChevronRight, MapPin, Plus, Wrench } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { PEOPLE } from "@/sim/comments";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { stockDeliveryAt } from "@/sim/timetravel";
import type { Alert, Asset, AmrState, Metric } from "@/sim/types";
import { Btn, Chip, EmptyState, Facts, GroupHead, Page, Select, SearchField, SectionTitle, Split, type Tone } from "@/studio/kit";
import { dueText } from "@/studio/data/dispatch";
import { equipGroup, EQUIP_GROUPS, isEquipment, procedureTitle, serviceSeed, type EquipGroupId, type ServiceSeed } from "@/studio/data/equipment";
import { useOps, type PersonKey, type WorkOrder, type WorkOrderType } from "@/studio/ops";
import { goTo, useStudio } from "@/studio/state";
import type { PageProps } from "@/studio/registry";

/*
 * Equipment: every mechanical and electronic unit on site, sorted so the ones that need a look come first.
 * Health comes from the live status, the open alerts, the metric bands, open repairs and the service plan.
 */

type Health = "crit" | "warn" | "ok";

interface Review {
  asset: Asset;
  health: Health;
  /** One sentence: why it needs a look. Undefined when it does not. */
  reason?: string;
  /** Next service: the earliest open service work order, else the routine plan. */
  dueAt?: number;
  overdue: boolean;
  seed?: ServiceSeed;
  openWos: WorkOrder[];
  /** Stock B only, once ordered: when the delivery lands. Its short stock is then covered, so it is not a reason to look. */
  delivery?: number;
}

const TYPE_LABEL: Record<WorkOrderType, string> = { service: "Service", repair: "Repair", calibration: "Calibration" };
const STATE_LABEL: Partial<Record<Asset["status"], string>> = { OFFLINE: "Offline", ALERT: "Alert", WATCH: "Watch", CHARGING: "Charging", IDLE: "Idle" };
const AMR_STATE: Record<AmrState, string> = { TRANSPORTING: "Transporting", RETURNING: "Heading back", IDLE: "Idle", CHARGING: "Charging", LOADING: "Loading" };
const INPUT = "h-9 min-w-0 rounded-[10px] bg-panel px-3 text-[13px] text-ink ring-1 ring-line-2 ring-inset outline-none focus-visible:ring-select-line";

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const dayText = (t: number) => new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const dayTime = (t: number) => `${dayText(t)}, ${new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
const personName = (k?: PersonKey) => (k && PEOPLE[k]?.name) || "Unassigned";
const outOfBand = (m: Metric) => m.high > m.low && (m.value < m.low || m.value > m.high);
/** Bands mean something only while a unit is working; an idle or offline one is not out of band. */
const bandsApply = (a: Asset) => a.status !== "IDLE" && a.status !== "OFFLINE";
const num = (v: number, p = 1) => (Object.is(v, -0) || Math.abs(v) < 0.5 * 10 ** -p ? 0 : v).toFixed(p);
const fmt = num;
const metricsOf = (a: Asset): Metric[] => Object.values(a.metrics).filter((m): m is Metric => !!m);
const unitOf = (m: Metric) => (m.unit ? ` ${m.unit}` : "");
const stateOf = (a: Asset) => STATE_LABEL[a.status] ?? "Running";
/** The sim's detail keys that are tank levels or dosing lines, with their words; the values are percent. */
const DETAIL_LABEL: Record<string, string> = { tankA: "Day tank A", tankB: "Day tank B", acid: "Acid tank" };
const isRobot = (r: { asset: Asset }) => equipGroup(r.asset)?.id === "robots";

function toLocalInput(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => new Date(v).getTime();

/** Health and the one reason, from the sim (status, alerts, metric bands, detail) and the ops store (repairs, due work). */
function review(a: Asset, now: number, alerts: Alert[], wos: WorkOrder[], stockDelivery?: number): Review {
  const seed = serviceSeed(a);
  const delivery = a.id === "TANK-B" ? stockDelivery : undefined;
  const openWos = wos.filter((w) => w.assetId === a.id && w.status !== "done").sort((x, y) => x.dueAt - y.dueAt);
  const serviceWos = openWos.filter((w) => w.type === "service");
  const dueAt = serviceWos[0]?.dueAt ?? seed?.dueAt;
  const overdue = dueAt != null && dueAt < now;
  const openAlerts = alerts.filter((al) => al.assetId === a.id && al.status !== "RESOLVED");

  const reasons: { health: Health; text: string }[] = [];
  if (a.status === "OFFLINE") reasons.push({ health: "crit", text: "Not reporting to the twin." });
  for (const al of openAlerts) reasons.push({ health: al.severity === "CRITICAL" ? "crit" : "warn", text: sentence(`Alert: ${al.title}`) });
  for (const m of metricsOf(a)) {
    if (bandsApply(a) && outOfBand(m)) {
      reasons.push({
        health: "warn",
        text: `${m.label} is ${fmt(m.value, m.precision)}${unitOf(m)}, outside ${fmt(m.low, m.precision)} to ${fmt(m.high, m.precision)}${unitOf(m)}.`,
      });
    }
  }
  for (const w of openWos.filter((x) => x.type === "repair")) reasons.push({ health: "warn", text: sentence(`Open repair: ${w.title}`) });
  for (const w of openWos.filter((x) => x.type !== "repair" && x.dueAt < now)) reasons.push({ health: "warn", text: sentence(`${w.title} was due ${dayTime(w.dueAt)}`) });
  if (!serviceWos.length && seed && overdue) reasons.push({ health: "warn", text: "Routine service is overdue." });
  const days = a.detail?.daysLeft;
  if (delivery === undefined && typeof days === "number" && days < 3) reasons.push({ health: "warn", text: `About ${days} days of stock left at this draw.` });
  // Generic status flags come last, so a specific reason is shown first.
  if (!openAlerts.length && a.status === "ALERT") reasons.push({ health: "crit", text: "Flagged ALERT by the controller." });
  if (!openAlerts.length && a.status === "WATCH" && delivery === undefined) reasons.push({ health: "warn", text: "Flagged WATCH by the controller." });

  const top = reasons.find((r) => r.health === "crit") ?? reasons[0];
  const health: Health = reasons.some((r) => r.health === "crit") ? "crit" : reasons.length ? "warn" : "ok";
  return { asset: a, health, reason: top?.text, dueAt, overdue, seed, openWos, delivery };
}

const RANK: Record<Health, number> = { crit: 0, warn: 1, ok: 2 };

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Equipment({ param, onClose }: PageProps) {
  const sim = useTwin((s) => s.sim);
  const wos = useOps((s) => s.workOrders);
  const now = clockNow();
  const stockDelivery = stockDeliveryAt(sim);
  const [group, setGroup] = useState<"all" | EquipGroupId>("all");
  const [q, setQ] = useState("");
  const [robotsOpen, setRobotsOpen] = useState(false);
  const [sel, setSel] = useState<string | undefined>(param);
  useEffect(() => {
    if (param) setSel(param);
  }, [param]);

  const reviews = Object.values(sim.assets)
    .filter(isEquipment)
    .map((a) => review(a, now, sim.alerts, wos, stockDelivery));
  const needs = reviews.filter((r) => r.health !== "ok").length;
  const running = reviews.length - needs;
  const next = reviews.filter((r) => r.dueAt != null).sort((x, y) => (x.dueAt ?? 0) - (y.dueAt ?? 0))[0];

  const term = q.trim().toLowerCase();
  const visible = reviews.filter((r) => {
    const g = equipGroup(r.asset);
    if (group !== "all" && g?.id !== group) return false;
    if (!term) return true;
    return [r.asset.name, r.asset.id, r.asset.activity, g?.label ?? ""].some((s) => s.toLowerCase().includes(term));
  });
  const attention = visible.filter((r) => r.health !== "ok").sort((x, y) => RANK[x.health] - RANK[y.health] || (x.dueAt ?? 0) - (y.dueAt ?? 0));
  const quiet = visible.filter((r) => r.health === "ok").sort((x, y) => EQUIP_GROUPS.findIndex((g) => g.id === equipGroup(x.asset)?.id) - EQUIP_GROUPS.findIndex((g) => g.id === equipGroup(y.asset)?.id) || x.asset.name.localeCompare(y.asset.name));

  const outside = param && sim.assets[param] && !isEquipment(sim.assets[param]) ? sim.assets[param] : undefined;
  const current = visible.find((r) => r.asset.id === sel) ?? (outside ? undefined : attention[0] ?? quiet[0]);

  const pick = (id: string) => setSel(id);

  const row = (r: Review) => <UnitRow key={r.asset.id} r={r} now={now} selected={current?.asset.id === r.asset.id} onPick={() => pick(r.asset.id)} />;
  const quietOthers = quiet.filter((r) => !isRobot(r));
  const quietRobots = quiet.filter(isRobot);
  const robotsFolded = !(robotsOpen || group === "robots" || (current && quietRobots.includes(current)));

  const side = (
    <>
      <div className="flex gap-2 border-b border-line p-3">
        <div className="min-w-0 flex-1">
          <SearchField value={q} onChange={setQ} placeholder="Find a unit" label="Find a unit" />
        </div>
        <Select label="Group" value={group} onChange={(v) => setGroup(v as "all" | EquipGroupId)} className="w-[150px] shrink-0" options={[{ value: "all", label: "All groups" }, ...EQUIP_GROUPS.map((g) => ({ value: g.id, label: g.label }))]} />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {attention.length ? (
          <>
            <GroupHead label="Needs a look" figure={attention.length} />
            {attention.map(row)}
          </>
        ) : null}
        {quiet.length ? (
          <>
            <GroupHead label="Running or idle" figure={quiet.length} />
            {quietOthers.map(row)}
            {quietRobots.length ? (
              <div>
                <button
                  type="button"
                  aria-expanded={!robotsFolded}
                  onClick={() => setRobotsOpen((v) => !v)}
                  className="flex min-h-10 w-full items-center gap-2 rounded-[8px] px-3 py-2 text-left outline-none transition-colors hover:bg-panel-3 focus-visible:ring-2 focus-visible:ring-select-line"
                >
                  <ChevronRight className={cn("size-4 shrink-0 text-faint transition-transform", !robotsFolded && "rotate-90")} />
                  <span className="min-w-0 flex-1 text-[13px] text-ink">Mobile robots</span>
                  <span className="font-mono text-[12px] tabular-nums text-muted">{quietRobots.length}</span>
                </button>
                {robotsFolded ? null : <div className="ml-4 border-l border-line pl-1">{quietRobots.map(row)}</div>}
              </div>
            ) : null}
          </>
        ) : null}
        {!visible.length ? <p className="px-3 py-8 text-center text-[13px] text-muted">Nothing matches.</p> : null}
      </div>
    </>
  );

  const summary = (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
      <span className="text-ink tabular-nums">{running} running or idle</span>
      <span className="text-faint" aria-hidden>·</span>
      <span className={cn("tabular-nums", needs ? "text-warn-ink" : "text-ink")}>{needs} need a look</span>
      {next ? (
        <>
          <span className="text-faint" aria-hidden>·</span>
          <span>
            Next service{" "}
            <button
              type="button"
              onClick={() => {
                setGroup("all");
                setQ("");
                pick(next.asset.id);
              }}
              className="rounded-[4px] text-select-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-select-line"
            >
              {next.asset.name}
            </button>{" "}
            <span className={cn("tabular-nums", next.overdue && "text-warn-ink")}>{dueText(next.dueAt!, now)}</span>
          </span>
        </>
      ) : null}
    </p>
  );

  const detail = outside ? (
    <EmptyState
      title={`${outside.name} is not on the equipment list`}
      body="Towers, rows, rooms and trucks are not tracked on this page. Find them in the twin."
      action={<Btn icon={<MapPin />} onClick={() => goTo({ asset: outside.id })}>Show in the twin</Btn>}
    />
  ) : current ? (
    <Detail key={current.asset.id} r={current} now={now} />
  ) : (
    <EmptyState title="Pick a unit" body="Choose a unit on the left to see its readings, service and work orders." />
  );

  return (
    <Page icon={<Wrench className="size-5" />} title="Equipment" meta="Health and service" onClose={onClose} flush>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-11 shrink-0 items-center border-b border-line px-6 py-2">{summary}</div>
        <Split side={side} sideWidth={360}>
          {detail}
        </Split>
      </div>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function Detail({ r, now }: { r: Review; now: number }) {
  const a = r.asset;
  const g = equipGroup(a);
  const seed = r.seed;
  const doneWos = useOps((s) => s.workOrders).filter((w) => w.assetId === a.id && w.status === "done");
  const amr = useTwin((s) => s.sim.amrs[a.id]);
  const [creating, setCreating] = useState(false);
  const metrics = metricsOf(a);
  const history = [
    ...doneWos.map((w) => ({ at: w.doneAt ?? w.dueAt, title: w.title, by: w.assignee, note: w.note })),
    ...(seed?.history ?? []),
  ]
    .sort((x, y) => y.at - x.at)
    .slice(0, 6);
  const detailEntries = Object.entries(a.detail ?? {})
    .filter(([k]) => k !== "role" && k !== "daysLeft")
    .map(([k, v]): [string, string] => {
      if (k in DETAIL_LABEL) return [DETAIL_LABEL[k], `${v} %`];
      return [
        k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/(\D)(\d)/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()),
        typeof v === "boolean" ? (v ? "Yes" : "No") : String(v),
      ];
    });
  const tone: Tone = r.health === "ok" ? "neutral" : r.health;

  return (
    <div className="flex max-w-[880px] flex-col gap-8 px-7 py-6">
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] text-muted">
              {g?.label} · <span className="font-mono">{a.id}</span>
            </div>
            <h3 className="studio-serif mt-1 text-[28px] leading-tight tracking-[-0.01em]">{a.name}</h3>
          </div>
          <Chip tone={tone}>{r.health !== "ok" ? "Needs a look" : r.delivery !== undefined ? "Running" : stateOf(a)}</Chip>
        </div>
        {r.reason ? (
          <p className={cn("text-[14px] leading-[1.55]", r.health === "crit" ? "text-crit-ink" : "text-warn-ink")}>{r.reason}</p>
        ) : r.delivery !== undefined ? (
          <p className="text-[14px] leading-[1.55] text-ink-2">Delivery {dueText(r.delivery, now)}.</p>
        ) : (
          <p className="text-[14px] leading-[1.55] text-ink-2">{a.activity}.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Btn kind="primary" icon={<Plus />} onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
            New work order
          </Btn>
          <Btn icon={<MapPin />} onClick={() => goTo({ asset: a.id })}>
            Show in the twin
          </Btn>
        </div>
        {creating ? <NewWorkOrder asset={a} now={now} onDone={() => setCreating(false)} /> : null}
      </header>

      {amr ? (
        <section className="flex flex-col gap-3">
          <SectionTitle
            right={
              amr.state !== "CHARGING" ? (
                <Btn
                  kind="quiet"
                  icon={<BatteryCharging />}
                  disabled={amr.recall}
                  onClick={() => twin().recallAmr(a.id)}
                >
                  {amr.recall ? "Heading to charge" : "Recall to charge"}
                </Btn>
              ) : undefined
            }
          >
            Robot
          </SectionTitle>
          <Facts
            items={[
              ["State", AMR_STATE[amr.state]],
              ["Mission", amr.mission ? `${amr.mission.label}, ${amr.mission.from} to ${amr.mission.to}` : "None"],
              ["Carrying", amr.mission ? `${amr.mission.trays} trays` : "Nothing"],
            ]}
          />
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <SectionTitle>Readings</SectionTitle>
        {metrics.length ? (
          <ul className="divide-y divide-line">
            {metrics.map((m) => {
              const off = bandsApply(a) && outOfBand(m);
              return (
                <li key={m.key} className="grid grid-cols-[minmax(0,1fr)_132px_auto] items-center gap-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] text-ink">{m.label}</div>
                    {m.high > m.low ? (
                      <div className="font-mono text-[11.5px] text-muted tabular-nums">
                        Band {fmt(m.low, m.precision)} to {fmt(m.high, m.precision)}
                        {unitOf(m)}
                      </div>
                    ) : null}
                  </div>
                  <Spark m={m} />
                  <div className={cn("text-right font-mono text-[14px] tabular-nums whitespace-nowrap", off ? "text-warn-ink" : "text-ink")}>
                    {fmt(m.low >= 0 && m.value < 0 ? 0 : m.value, m.precision)}
                    <span className="ml-1 font-sans text-[11.5px] text-muted">{m.unit}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No live readings. The unit reports its status only.</p>
        )}
      </section>

      {detailEntries.length ? (
        <section className="flex flex-col gap-3">
          <SectionTitle>Details</SectionTitle>
          <Facts items={detailEntries} />
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <SectionTitle>Service</SectionTitle>
        {seed ? (
          <Facts
            items={[
              ["Next service", <span className={r.overdue ? "text-warn-ink" : undefined}>{dueText(r.dueAt ?? seed.dueAt, now)}</span>],
              ["Every", `${seed.everyDays} days`],
              ["Routine by", personName(seed.by)],
              ...(seed.procedureId && procedureTitle(seed.procedureId)
                ? [
                    [
                      "Procedure",
                      <Btn key="sop" kind="ghost" className="-ml-3 h-8" onClick={() => useStudio.getState().open("sops")}>
                        {procedureTitle(seed.procedureId)}
                      </Btn>,
                    ] as [string, ReactNode],
                  ]
                : []),
            ]}
          />
        ) : null}
        {history.length ? (
          <ul className="mt-1 divide-y divide-line">
            {history.map((h, i) => (
              <li key={i} className="grid grid-cols-[92px_minmax(0,1fr)_auto] items-baseline gap-3 py-2 text-[13px]">
                <span className="font-mono text-[12px] tabular-nums text-muted">{dayText(h.at)}</span>
                <span className="min-w-0 truncate text-ink">
                  {h.title}
                  {h.note ? <span className="text-muted"> · {h.note}</span> : null}
                </span>
                <span className="text-[12px] whitespace-nowrap text-muted">{personName(h.by)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Parts on the shelf</SectionTitle>
        {seed?.parts.length ? (
          <ul className="divide-y divide-line">
            {seed.parts.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="text-ink">{p.name}</span>
                <span className="font-mono text-[13px] tabular-nums text-ink-2">{p.onShelf}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No parts kept for this unit.</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Open work orders</SectionTitle>
        {r.openWos.length ? (
          <ul className="divide-y divide-line">
            {r.openWos.map((w) => (
              <WoRow key={w.id} w={w} now={now} />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">None open.</p>
        )}
      </section>
    </div>
  );
}

/** One unit in the list: name, the service date (amber only when service itself is due), and the reason on a second line when something needs a look. */
function UnitRow({ r, selected, onPick, now }: { r: Review; selected: boolean; onPick: () => void; now: number }) {
  const noteTone = r.health === "crit" ? "text-crit-ink" : r.health === "warn" ? "text-warn-ink" : "text-muted";
  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={selected || undefined}
      className={cn("flex min-h-10 w-full items-center gap-3 rounded-[8px] px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-select-line", selected ? "bg-select-soft" : "hover:bg-panel-3")}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{r.asset.name}</span>
          <span className={cn("shrink-0 font-mono text-[12.5px] tabular-nums", r.overdue ? "text-warn-ink" : "text-ink-2")}>{r.dueAt != null ? dueText(r.dueAt, now) : "None"}</span>
        </span>
        {r.reason ? <span className={cn("mt-0.5 block truncate text-[11.5px]", noteTone)}>{r.reason}</span> : null}
      </span>
    </button>
  );
}

/** A metric's last readings against its band: the band is a light strip, the line is the history. */
function Spark({ m }: { m: Metric }) {
  const pts = m.history.slice(-60);
  const lo = Math.min(m.low, ...pts);
  const hi = Math.max(m.high, ...pts, lo + 1);
  const W = 124;
  const H = 28;
  const y = (v: number) => H - 2 - ((v - lo) / (hi - lo)) * (H - 4);
  const x = (i: number) => (pts.length > 1 ? (i / (pts.length - 1)) * (W - 2) + 1 : W / 2);
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const hasBand = m.high > m.low;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${m.label} last hour`} className="shrink-0 overflow-visible">
      {hasBand ? <rect x={0} y={y(m.high)} width={W} height={Math.max(1, y(m.low) - y(m.high))} className="fill-panel-3" /> : null}
      <path d={d} fill="none" strokeWidth={1.25} strokeLinejoin="round" strokeLinecap="round" className="stroke-ink-2" />
    </svg>
  );
}

function WoRow({ w, now }: { w: WorkOrder; now: number }) {
  const update = useOps((s) => s.updateWorkOrder);
  const [sched, setSched] = useState<string | null>(null);
  const late = w.dueAt < now;
  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] text-ink">{w.title}</div>
          <div className={cn("mt-0.5 text-[12px] tabular-nums", late ? "text-warn-ink" : "text-muted")}>
            {TYPE_LABEL[w.type]} · {w.status === "scheduled" ? "Scheduled" : "Open"} · due {late ? dayTime(w.dueAt) : dueText(w.dueAt, now)} · {personName(w.assignee)}
          </div>
          {w.parts?.length ? <div className="text-[12px] text-muted">Parts: {w.parts.join(", ")}</div> : null}
          {w.note ? <div className="text-[12px] text-muted">{w.note}</div> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Btn kind="ghost" onClick={() => setSched(sched === null ? toLocalInput(w.dueAt) : null)}>
            Schedule
          </Btn>
          <Btn kind="quiet" icon={<Check />} onClick={() => update(w.id, { status: "done" })}>
            Close
          </Btn>
        </div>
      </div>
      {sched !== null ? (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const t = fromLocalInput(sched);
            if (!Number.isFinite(t)) return;
            update(w.id, { status: "scheduled", dueAt: t });
            setSched(null);
          }}
        >
          <input type="datetime-local" aria-label="Scheduled time" value={sched} onChange={(e) => setSched(e.target.value)} className={INPUT} />
          <Btn kind="primary" type="submit" disabled={!sched}>
            Save time
          </Btn>
          <Btn kind="ghost" onClick={() => setSched(null)}>
            Cancel
          </Btn>
        </form>
      ) : null}
    </li>
  );
}

function NewWorkOrder({ asset, now, onDone }: { asset: Asset; now: number; onDone: () => void }) {
  const add = useOps((s) => s.addWorkOrder);
  const [type, setType] = useState<WorkOrderType>("service");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(() => {
    const d = new Date(now);
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return toLocalInput(d.getTime());
  });
  const [who, setWho] = useState<PersonKey>("dev");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    const dueAt = fromLocalInput(when);
    if (!t || !Number.isFinite(dueAt)) return;
    add({ assetId: asset.id, title: t, type, dueAt, assignee: who });
    onDone();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-[12px] bg-panel-2 p-4 ring-1 ring-line ring-inset">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <label className="col-span-2 flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-ink-2">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing" autoFocus className={cn(INPUT, "w-full")} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-ink-2">Type</span>
          <select value={type} onChange={(e) => setType(e.target.value as WorkOrderType)} className={INPUT}>
            {(Object.keys(TYPE_LABEL) as WorkOrderType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-ink-2">Who</span>
          <select value={who} onChange={(e) => setWho(e.target.value as PersonKey)} className={INPUT}>
            {Object.values(PEOPLE).map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
          <span className="text-[12.5px] font-medium text-ink-2">When</span>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={INPUT} />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Btn kind="ghost" onClick={onDone}>
          Cancel
        </Btn>
        <Btn kind="primary" type="submit" disabled={!title.trim()}>
          Open work order
        </Btn>
      </div>
    </form>
  );
}
