import { Check, Download, Focus, Printer, Scissors, Send, Undo2 } from "lucide-react";
import { useEffect, useMemo } from "react";
import { cn, formatNumber } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { useXray } from "@/sim/xray";
import { Bar, Btn, Card, EmptyState, Entity, Page, SectionTitle, Split, StatStrip, Tabs, downloadCsv, rowCls } from "@/studio/kit";
import {
  PICK_CREWS,
  PICK_RATE_KG_H,
  availableHours,
  bookedHours,
  buildRows,
  compartmentRows,
  dayLabel,
  dayName,
  dayStart,
  defaultAssign,
  effectiveAssign,
  finishMs,
  isSent,
  parsePickTitle,
  PLAN_NOTE,
  planTasks,
  plannedHours,
  rowNo,
  rowNumbers,
  teamHours,
  type Assign,
  type PlanRow,
} from "@/studio/data/harvest";
import { isoDay } from "@/studio/data/yield";
import { usePageState } from "@/studio/page-state";
import { ops, useOps, type Crew, type CrewId, type Task } from "@/studio/ops";
import { goTo, useStudio } from "@/studio/state";
import type { PageProps } from "@/studio/registry";

/** Harvest plan: rows ranked by ripe kilos, each row given to a crew (or left out), and the crews' plans from that. Sent to the crews as one task per crew per compartment. */

const DAY = 86_400_000;
const COMP_CROP: Record<string, string> = { G1: "tomatoes", G2: "tomatoes", G3: "cucumbers" };
const COMPS = ["G1", "G2", "G3"];

/** Booked hours per picking crew for a day, from the tasks already on the crews' lists. */
function bookedFor(k: number, tasks: Task[]): Record<string, number> {
  return Object.fromEntries(PICK_CREWS.map((id) => [id, bookedHours(id, k, tasks)]));
}

/** The default crew for every row on day k. */
function buildAssign(k: number): Record<string, Assign> {
  const st = ops();
  return defaultAssign(buildRows(twin().live, k, st.treatments, st.scouting, st.tasks), st.crews, bookedFor(k, st.tasks));
}

/** Day offset (1 to 3) for a YYYY-MM-DD param, or undefined when it is not one of the three days shown. */
function dayFromParam(p?: string): number | undefined {
  const m = p ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(p) : null;
  if (!m) return undefined;
  const k = Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() - dayStart(0)) / DAY);
  return k >= 1 && k <= 3 ? k : undefined;
}

/** Clock time, 24 hour. */
const hm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Isolate a row: select it in the twin and show only it. */
function isolate(id: string) {
  goTo({ asset: id });
  useXray.getState().set("isolate");
}

/** The pick list as plain rows, for CSV and print. */
function pickList(k: number, rows: PlanRow[], assign: Record<string, Assign>, crews: Crew[]) {
  const byId = new Map(crews.map((c) => [c.id, c]));
  return rows
    .map((r) => {
      const a = assign[r.id] ?? "out";
      const crew = r.booked ? byId.get(r.booked) : a === "out" ? undefined : byId.get(a);
      return {
        day: dayName(k),
        crew: crew ? crew.name : "Left out",
        row: r.id,
        batch: r.batchId ?? "",
        kg: Math.round(r.kg),
        hours: crew && !r.booked ? Math.round(teamHours(r.kg, crew.size) * 100) / 100 : "",
        note: r.booked ? "Already on a pick task" : a === "out" ? (r.reason ?? "") : "",
      };
    })
    .sort((x, y) => x.crew.localeCompare(y.crew) || y.kg - x.kg);
}

const esc = (s: string | number) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Opens the pick list in a print window. Does nothing if the browser blocks the pop-up. */
function printList(k: number, list: ReturnType<typeof pickList>) {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) return;
  const body = list
    .map((r) => `<tr><td>${esc(r.crew)}</td><td>${esc(r.row)}</td><td>${esc(r.batch)}</td><td class="n">${esc(r.kg)}</td><td class="n">${esc(r.hours)}</td><td>${esc(r.note)}</td></tr>`)
    .join("");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Pick list, ${esc(dayName(k))}</title>
<style>body{font:13px/1.4 system-ui,sans-serif;color:#1d211e;margin:28px}h1{font:600 22px Georgia,serif;margin:0 0 4px}p{margin:0 0 18px;color:#5b625c}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #d9d6cc;vertical-align:top}th{font-size:11px;color:#5b625c;font-weight:600}
.n{text-align:right;font-variant-numeric:tabular-nums}</style></head><body>
<h1>Pick list, ${esc(dayName(k))}</h1><p>Ripe kilos by the morning of the day, from the last camera pass. ${PICK_RATE_KG_H} kg per picker-hour.</p>
<table><thead><tr><th>Crew</th><th>Row</th><th>Batch</th><th class="n">Ripe kg</th><th class="n">Team hours</th><th>Note</th></tr></thead><tbody>${body}</tbody></table></body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

/** Three-way choice for a row or a whole compartment: crew A, crew B, or out. */
function CrewSwitch({ value, options, label, onChange }: { value: Assign | null; options: { id: Assign; short: string; name: string }[]; label: string; onChange: (v: Assign) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] bg-panel-3 p-0.5">
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${label}, ${o.name}`}
            title={o.name}
            onClick={() => onChange(o.id)}
            className={cn(
              "h-8 min-w-9 rounded-[calc(var(--radius-control)-2px)] px-2 text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-select-line",
              on ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.1),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink",
            )}
          >
            {o.short}
          </button>
        );
      })}
    </div>
  );
}

export default function Harvest({ param }: PageProps) {
  const sim = useTwin((s) => s.live);
  const treatments = useOps((s) => s.treatments);
  const scouting = useOps((s) => s.scouting);
  const tasks = useOps((s) => s.tasks);
  const crews = useOps((s) => s.crews);

  // The day is in the address; a visit from the menu returns to the last one looked at.
  const fromParam = dayFromParam(param);
  const [lastDay, setLastDay] = usePageState("harvest.day", 1);
  const k = fromParam ?? lastDay;
  useEffect(() => {
    if (fromParam) setLastDay(fromParam);
  }, [fromParam, setLastDay]);
  // Crews given by hand are kept for each date. A day's default is chosen once, when first seen.
  const date = isoDay(dayStart(k));
  const [saved, setSaved] = usePageState<Record<string, Record<string, Assign>>>("harvest.assign", {});
  const fresh = useMemo(() => buildAssign(k), [k]);
  const chosen = saved[date] ?? fresh;
  useEffect(() => {
    setSaved((s) => (s[date] ? s : { ...s, [date]: fresh }));
  }, [date, fresh, setSaved]);
  /** Days whose send was taken back: tasks already started stay on the list, but the rest can be sent again. */
  const [undone, setUndone] = usePageState<Record<string, boolean>>("harvest.undone", {});

  const rows = useMemo(() => buildRows(sim, k, treatments, scouting, tasks), [sim, k, treatments, scouting, tasks]);
  // The plan as it applies now: rows already on a crew's list are out.
  const assign = useMemo(() => effectiveAssign(rows, chosen), [rows, chosen]);

  const pickCrews = PICK_CREWS.map((id) => crews.find((c) => c.id === id)).filter((c): c is Crew => !!c);
  const crewName = (id: CrewId) => crews.find((c) => c.id === id)?.name ?? id;
  const booked = bookedFor(k, tasks);
  const assignOf = (id: string): Assign => assign[id] ?? "out";
  const setAssign = (ids: string[], a: Assign) => setSaved((s) => ({ ...s, [date]: { ...(s[date] ?? fresh), ...Object.fromEntries(ids.map((id) => [id, a])) } }));

  const chooseDay = (d: number) => {
    setLastDay(d);
    useStudio.getState().swap(isoDay(dayStart(d)));
  };

  const included = rows.filter((r) => assignOf(r.id) !== "out");
  const left = rows.filter((r) => assignOf(r.id) === "out" && !r.booked);
  const alreadyWith = rows.filter((r) => r.booked);
  const includedKg = included.reduce((n, r) => n + r.kg, 0);
  const holds = rows.filter((r) => r.holds.length).length;

  const crewStats = pickCrews.map((crew) => {
    const planned = plannedHours(crew, rows, assign);
    const total = planned + (booked[crew.id] ?? 0);
    const avail = availableHours(crew);
    const mine = rows.filter((r) => assignOf(r.id) === crew.id);
    return {
      crew,
      planned,
      booked: booked[crew.id] ?? 0,
      total,
      avail,
      over: total > avail,
      kg: mine.reduce((n, r) => n + r.kg, 0),
      groups: compartmentRows(rows, assign, crew.id),
      finish: finishMs(k, crew, rows, assign, tasks),
    };
  });
  const totalHours = crewStats.reduce((n, c) => n + c.total, 0);
  const totalAvail = crewStats.reduce((n, c) => n + c.avail, 0);
  const anyOver = crewStats.some((c) => c.over);

  // Rows left out, grouped by the reason they wait (one line per reason), then rows left out by hand.
  const heldKeys = [...new Set(left.flatMap((r) => r.holds.slice(0, 1)))];
  const heldLines = heldKeys.map((key) => {
    const rs = left.filter((r) => r.holds[0] === key).sort((a, b) => rowNo(a.id) - rowNo(b.id));
    return { key, label: key, rows: rs };
  });
  const byHand = left.filter((r) => !r.holds.length).sort((a, b) => rowNo(a.id) - rowNo(b.id));

  const sent = isSent(k, tasks) && !undone[date];
  // This day's tasks from the plan, first to start first.
  const planned = tasks.filter((t) => t.note?.startsWith(PLAN_NOTE) && t.dueAt >= dayStart(k) && t.dueAt < dayStart(k + 1)).sort((a, b) => a.dueAt - b.dueAt);
  const unstarted = planned.filter((t) => t.status === "todo");
  const list = pickList(k, rows, assign, crews);
  const batch = planTasks(k, rows, assign, crews, tasks);

  const send = () => {
    const st = ops();
    for (const t of planTasks(k, rows, effectiveAssign(rows, chosen), st.crews, st.tasks)) st.addTask(t);
    setUndone((u) => ({ ...u, [date]: false }));
  };

  /** Takes back the tasks nobody has started, and leaves their rows with the crews they were sent to. */
  const undoSend = () => {
    const st = ops();
    const back: Record<string, Assign> = {};
    for (const t of unstarted) {
      const p = parsePickTitle(t.title);
      if (p && t.crew) for (const n of p.rows) back[`${p.comp}-R${String(n).padStart(2, "0")}`] = t.crew;
      st.removeTask(t.id);
    }
    setSaved((s) => ({ ...s, [date]: { ...(s[date] ?? fresh), ...back } }));
    setUndone((u) => ({ ...u, [date]: true }));
  };

  const crewOptions: { id: Assign; short: string; name: string }[] = [
    ...pickCrews.map((c) => ({ id: c.id as Assign, short: c.name.split(" ").pop() ?? c.name, name: c.name })),
    { id: "out", short: "Out", name: "Left out" },
  ];

  /** The crew every non-held row in a compartment shares, or null when they differ. */
  const compValue = (rs: PlanRow[]): Assign | null => {
    const open = rs.filter((r) => !r.holds.length && !r.booked);
    if (!open.length) return null;
    const first = assignOf(open[0].id);
    return open.every((r) => assignOf(r.id) === first) ? first : null;
  };

  const groups = COMPS.map((comp) => {
    const rs = rows.filter((r) => r.comp === comp).sort((a, b) => b.kg - a.kg);
    return { comp, rows: rs, kg: rs.reduce((n, r) => n + r.kg, 0), crop: COMP_CROP[comp] ?? "" };
  });

  return (
    <Page
      icon={<Scissors className="size-5" />}
      title="Harvest plan"
      meta="Rows, crews and hours"
     
      flush
      right={<Tabs label="Day" value={String(k)} onChange={(v) => chooseDay(Number(v))} options={[1, 2, 3].map((d) => ({ id: String(d), label: dayLabel(d) }))} />}
      footer={
        <>
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
            {sent
              ? "Sent. Later changes here do not change the tasks."
              : batch.length
                ? `${batch.length} ${batch.length === 1 ? "task" : "tasks"}, one per crew and compartment, go to ${pickCrews.map((c) => c.name).join(" and ")}.`
                : "Give a row to a crew to make its tasks."}
          </span>
          <Btn kind="quiet" icon={<Printer />} onClick={() => printList(k, list)}>
            Print
          </Btn>
          <Btn kind="quiet" icon={<Download />} onClick={() => downloadCsv(`pick-list-${dayName(k).replace(/ /g, "-").toLowerCase()}`, [["Crew", "Row", "Batch", "Ripe kg", "Team hours", "Note"], ...list.map((r) => [r.crew, r.row, r.batch, r.kg, r.hours, r.note])])}>
            Export CSV
          </Btn>
          {sent && unstarted.length ? (
            <Btn kind="quiet" icon={<Undo2 />} onClick={undoSend} title="Removes the tasks nobody has started">
              Undo send
            </Btn>
          ) : null}
          {sent ? (
            <Btn kind="primary" icon={<Check />} onClick={() => useStudio.getState().open("tasks", planned[0]?.id)}>
              Sent, open tasks
            </Btn>
          ) : (
            <Btn kind="primary" icon={<Send />} disabled={!batch.length} onClick={send}>
              Send to crews
            </Btn>
          )}
        </>
      }
    >
      {!rows.length ? (
        <EmptyState title="No cameras have scanned yet" body="The plan is built from the last camera pass." />
      ) : (
        <Split
          side={
            // The one place to give each row to a crew.
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              <div className="flex items-center gap-2 px-[var(--row-x,12px)] pt-3 text-[11.5px] font-medium text-muted">
                <span className="min-w-0 flex-1">Row</span>
                <span className="w-14 text-right">Ripe kg</span>
                <span className="w-[116px] text-center">Crew</span>
              </div>
              {groups.map((g) => {
                const openRows = g.rows.filter((r) => !r.holds.length && !r.booked);
                return (
                  <div key={g.comp}>
                    <div className="flex items-center gap-2 px-[var(--row-x,12px)] pt-4 pb-1.5">
                      <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                        {g.comp} {g.crop}
                      </span>
                      <span className="w-14 text-right text-[12px] whitespace-nowrap tabular text-muted">{formatNumber(g.kg)} kg</span>
                      <CrewSwitch
                        label={`All ${g.comp} rows`}
                        value={compValue(g.rows)}
                        options={crewOptions}
                        onChange={(a) => setAssign(openRows.map((r) => r.id), a)}
                      />
                    </div>
                    <ul className="flex flex-col gap-0.5">
                      {g.rows.map((r) => {
                        const a = assignOf(r.id);
                        return (
                          <li key={r.id} className={cn(rowCls({ clickable: a !== "out" }), "px-[var(--row-x,12px)] py-1.5", a === "out" && "text-muted")}>
                            <div className="flex items-center gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-1">
                                <Entity id={r.id} />
                                <button type="button" onClick={() => isolate(r.id)} aria-label={`Isolate ${r.id} in the twin`} title="Isolate in the twin" className="grid size-7 shrink-0 place-items-center rounded-[min(var(--radius-control),10px)] text-faint outline-none transition-colors hover:bg-panel-4 hover:text-ink focus-visible:ring-2 focus-visible:ring-select-line">
                                  <Focus className="size-3.5" />
                                </button>
                              </div>
                              <span className={cn("w-14 shrink-0 text-right font-mono text-[13px] tabular-nums", r.booked ? "text-muted" : "text-ink")}>{formatNumber(r.kg)}</span>
                              {r.booked ? (
                                <span className="w-[116px] shrink-0" aria-hidden />
                              ) : (
                                <CrewSwitch label={`Crew for ${r.id}`} value={a} options={crewOptions} onChange={(v) => setAssign([r.id], v)} />
                              )}
                            </div>
                            {r.booked ? <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{r.planned ? "Sent to" : "Already with"} {crewName(r.booked)}</div> : null}
                            {r.reason ? <div className="mt-0.5 text-[11.5px] leading-snug text-warn-ink">{r.reason}</div> : null}
                            {r.note ? <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{r.note}</div> : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          }
        >
          {/* The summary, each crew's plan, then the rows held back. */}
          <div className="flex flex-col gap-4 px-6 py-6">
            <div className="shrink-0">
            <StatStrip
              items={[
                { label: "Ripe to pick", value: formatNumber(includedKg), unit: "kg", hint: `${included.length} rows in the plan` },
                { label: "Crew hours", value: `${formatNumber(totalHours, 1)} of ${totalAvail}`, unit: "h", tone: anyOver ? "crit" : "neutral", hint: anyOver ? "A crew is over its shift" : `${PICK_RATE_KG_H} kg per picker-hour` },
                { label: "Left out", value: left.length, hint: holds ? `${holds} held for pests or a treatment recheck` : "Nothing held" },
              ]}
            />
            </div>

            <div className="grid shrink-0 grid-cols-2 items-start gap-3">
              {crewStats.map(({ crew, planned, booked: other, total, avail, over, kg, groups: cg, finish }) => (
                <Card key={crew.id} role="region" aria-label={crew.name} className="flex flex-col">
                  <header className="px-4 pt-3.5 pb-3">
                    <SectionTitle right={<span className={cn("font-mono text-[13px] tabular-nums whitespace-nowrap", over ? "text-crit-ink" : "text-ink")}>{formatNumber(total, 1)} of {avail} h</span>}>{crew.name}</SectionTitle>
                    <div className="-mt-2.5 text-[12px] text-muted">
                      {crew.size} pickers · {String(crew.shift[0]).padStart(2, "0")}:00–{String(crew.shift[1]).padStart(2, "0")}:00
                    </div>
                    <Bar value={total / avail} tone={over ? "crit" : "neutral"} className="mt-2.5 w-full" />
                    <div className="mt-2.5 flex items-baseline justify-between gap-3 text-[12.5px]">
                      <span className="font-mono text-[13px] whitespace-nowrap tabular-nums text-ink">{formatNumber(kg)} kg</span>
                      {planned ? (
                        <span className="text-muted">
                          Finishes <span className="font-mono text-ink tabular-nums">{hm(finish)}</span>
                        </span>
                      ) : null}
                    </div>
                    {over ? <div className="mt-1.5 text-[11.5px] text-crit-ink">Over by {formatNumber(total - avail, 1)} h. Move a row out.</div> : null}
                    {other ? <div className="mt-1 text-[11.5px] text-muted">{formatNumber(other, 1)} h of other tasks that day</div> : null}
                  </header>
                  <div className="flex flex-col gap-1.5 border-t border-line px-4 py-3">
                    {cg.length ? (
                      cg.map((g) => (
                        <div key={g.comp} className="text-[13px] text-ink">
                          <Entity id="GH" label={g.comp} />{" "}
                          rows <span className="font-mono tabular-nums">{rowNumbers(g.rows)}</span>
                        </div>
                      ))
                    ) : (
                      <EmptyState compact title="No rows yet" />
                    )}
                  </div>
                </Card>
              ))}
            </div>

            <Card role="region" aria-label="Held and left out" className="shrink-0">
              <header className="border-b border-line px-4 pt-3.5">
                <SectionTitle>Held and left out</SectionTitle>
              </header>
              <ul className="flex flex-col divide-y divide-line">
                {heldLines.map((line) => (
                  <li key={line.key} className="flex items-baseline gap-4 px-4 py-2.5">
                    <span className="w-[210px] shrink-0 text-[13px] text-ink">
                      {line.label} <span className="font-mono text-[12px] tabular-nums text-muted">{line.rows.length}</span>
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
                      {line.rows.map((r) => (
                        <Entity key={r.id} id={r.id} />
                      ))}
                    </span>
                  </li>
                ))}
                {byHand.length ? (
                  <li className="flex items-baseline gap-4 px-4 py-2.5">
                    <span className="w-[210px] shrink-0 text-[13px] text-ink">
                      Left out by hand <span className="font-mono text-[12px] tabular-nums text-muted">{byHand.length}</span>
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
                      {byHand.map((r) => (
                        <Entity key={r.id} id={r.id} />
                      ))}
                    </span>
                  </li>
                ) : null}
                {!left.length && !alreadyWith.length ? <li>
                    <EmptyState compact title="Every row is in the plan" />
                  </li> : null}
              </ul>
            </Card>
          </div>
        </Split>
      )}
    </Page>
  );
}
