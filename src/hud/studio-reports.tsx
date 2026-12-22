import { ArrowRight, BookOpenText, Check, Download, Printer, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { twin } from "@/sim/store";
import { BarChart, BatchLink, Btn, Card, GroupHead, Header, Input, ListRow, ObjectTitle, Select, Split, StatStrip, Tabs, downloadCsv, openEntity, SectionTitle, Toggle } from "@/studio/kit";
import { useOps } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import {
  PLAN_KEYS,
  REPORT_KEYS,
  ROLE_LABEL,
  TITLE,
  buildReports,
  loadSchedules,
  nextRun,
  reportCsv,
  saveSchedules,
  whenLabel,
  type Cell,
  type Go,
  type ReportDoc,
  type ReportKey,
  type RoleKey,
  type RowAction,
  type Schedule,
  type Section,
} from "@/studio/data/reports";
import { isoDay } from "@/studio/data/yield";
import { goTo, useStudio } from "@/studio/state";

/**
 * Reports desk: the reports and plans written from the live twin, on the left;
 * the one open report on the right, readable on screen, printable, and downloadable
 * as CSV. A Schedule tab says which reports go out when, and to whom.
 */

const cellText = (c: Cell) => (typeof c === "string" ? c : c.text);
const TONE_TEXT = { neutral: "text-ink", ok: "text-ok", warn: "text-warn-ink", crit: "text-crit-ink" } as const;

/** Clicking a place, batch or page: the twin for assets, zones and batches; the workspace for pages. */
export function runGo(go: Go) {
  if ("page" in go) return useStudio.getState().open(go.page, go.param);
  if ("batch" in go) return openEntity(go.batch);
  if ("zone" in go) return goTo({ zone: go.zone });
  return goTo({ asset: go.asset });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Opens the report as a clean page in a new window and prints it. Returns false if the browser blocked the window. */
function printReport(doc: ReportDoc): boolean {
  const kpis = doc.kpis
    .map((k) => `<div class="kpi"><div class="kl">${esc(k.label)}</div><div class="kv">${esc(k.value)}${k.unit ? ` <span>${esc(k.unit)}</span>` : ""}</div>${k.hint ? `<div class="kh">${esc(k.hint)}</div>` : ""}</div>`)
    .join("");
  const table = (head: string[], right: boolean[], body: string[][]) =>
    `<table><thead><tr>${head.map((h, i) => `<th class="${right[i] ? "r" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${body
      .map((r) => `<tr>${r.map((c, i) => `<td class="${right[i] ? "r" : ""}">${esc(c)}</td>`).join("")}</tr>`)
      .join("")}</tbody></table>`;
  const sections = doc.sections
    .map((s: Section) => {
      if (s.kind === "table") {
        const body = s.rows.map((r) => r.cells.map(cellText));
        return `<h2>${esc(s.title)}</h2>${s.rows.length ? table(s.columns.map((c) => c.label), s.columns.map((c) => !!c.right), body) : `<p>${esc(s.empty)}</p>`}`;
      }
      if (s.kind === "bars") {
        return `<h2>${esc(s.title)}</h2>${table(["Day", s.unit, "Plan"], [false, true, true], s.bars.map((b) => [b.label, String(b.value), b.compare != null ? String(b.compare) : ""]))}`;
      }
      return `<h2>${esc(s.title)}</h2><p>${esc(s.body)}</p>`;
    })
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>
    @page { margin: 16mm; }
    body { font: 13px/1.5 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #141814; margin: 0; }
    .meta { font-size: 11px; color: #5d665f; }
    h1 { font: 400 30px/1.1 Georgia, "Times New Roman", serif; margin: 6px 0 4px; }
    .lede { font-size: 14px; margin: 0 0 14px; }
    .kpis { display: grid; grid-template-columns: repeat(${Math.max(1, doc.kpis.length)}, 1fr); border: 1px solid #d9dcd6; margin-bottom: 8px; }
    .kpi { padding: 8px 10px; border-right: 1px solid #d9dcd6; }
    .kpi:last-child { border-right: 0; }
    .kl { font-size: 11px; color: #5d665f; }
    .kv { font: 600 17px/1.3 "SFMono-Regular", Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .kv span { font: 11px/1 sans-serif; color: #5d665f; }
    .kh { font-size: 10.5px; color: #5d665f; }
    h2 { font: 400 18px/1.2 Georgia, "Times New Roman", serif; margin: 18px 0 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #e3e6e0; }
    th { font-size: 11px; color: #5d665f; font-weight: 500; }
    .r { text-align: right; font-family: "SFMono-Regular", Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    p { margin: 4px 0; }
    .foot { margin-top: 20px; font-size: 10.5px; color: #5d665f; }
  </style></head><body>
    <div class="meta">As of ${esc(doc.asOf)}</div>
    <h1>${esc(doc.title)}</h1>
    <p class="lede">${esc(doc.lede)}</p>
    <div class="kpis">${kpis}</div>
    ${sections}
    <p class="foot">Simulated data, written from the live twin.</p>
  </body></html>`;
  const w = window.open("", "_blank", "width=920,height=1000");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 150);
  return true;
}

export function Reports() {
  // The reports are written when the desk opens and when someone asks for the time now, so a page does not reflow while it is read.
  // Always the live site, so "Approve the fix" acts on the alert that is open now, whatever the time bar shows.
  const [snap, setSnap] = useState(() => ({ sim: twin().live, now: clockNow() }));
  const docs = useMemo(() => buildReports(snap.sim, snap.now), [snap]);
  const refresh = () => setSnap({ sim: twin().live, now: clockNow() });
  const [sel, setSel] = usePageState<ReportKey>("reports.report", "brief");
  const [view, setView] = usePageState<"report" | "schedule">("reports.view", "report");
  // The address names the open report; another page's param is none of this one's business.
  const param = useStudio((s) => (s.panel === "reports" ? s.param : undefined));
  useEffect(() => {
    if (param && param in TITLE) {
      setSel(param as ReportKey);
      setView("report");
    }
  }, [param, setSel, setView]);
  const [msg, setMsg] = useState("");
  const doc = docs[sel];

  const openReport = (k: ReportKey) => {
    setSel(k);
    setView("report");
    setMsg("");
    useStudio.getState().swap(k);
  };

  const act = () => {
    const n = doc.next;
    if (n.select) return openReport(n.select);
    if (n.go) return runGo(n.go);
    if (n.run) {
      n.run();
      refresh();
    }
  };

  const onPrint = () => {
    setMsg(printReport(doc) ? "" : "Allow pop-ups for this page to print.");
  };
  const onCsv = () => downloadCsv(`luna-${doc.id}-${isoDay(snap.now)}`, reportCsv(doc));

  return (
    <>
      <Header icon={<BookOpenText className="size-5" />} title="Reports and plans" meta="Written from the live twin" />
      <Split
        side={
        <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
          <GroupHead label="Reports" />
          {REPORT_KEYS.map((k) => {
            const d = docs[k];
            return <ListRow key={k} title={TITLE[k]} value={figureOf(d)} tone={d.kpis[0]?.tone === "crit" ? "crit" : "neutral"} selected={view === "report" && sel === k} onClick={() => openReport(k)} />;
          })}
          <GroupHead label="Plans" />
          {PLAN_KEYS.map((k) => {
            const d = docs[k];
            return <ListRow key={k} title={TITLE[k]} value={figureOf(d)} selected={view === "report" && sel === k} onClick={() => openReport(k)} />;
          })}
          <div className="mt-auto pt-4">
            <ListRow
              title={<span className="text-select-ink">Schedule reports</span>}
              value={<ArrowRight className="size-4 text-select-ink" />}
              valueMin={false}
              selected={view === "schedule"}
              onClick={() => setView("schedule")}
            />
          </div>
        </div>
        }
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-6">
            <Tabs
              label="Report or schedule"
              value={view}
              onChange={setView}
              options={[
                { id: "report", label: "Report" },
                { id: "schedule", label: "Schedule" },
              ]}
            />
            {view === "report" ? (
              <div className="ml-auto flex items-center gap-2">
                {msg ? <span role="status" className="text-[12px] text-muted">{msg}</span> : null}
                <Btn kind="ghost" icon={<RefreshCw />} onClick={refresh}>Update to now</Btn>
                <Btn icon={<Download />} onClick={onCsv}>Download CSV</Btn>
                <Btn icon={<Printer />} onClick={onPrint}>Print</Btn>
              </div>
            ) : null}
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            {view === "report" ? <ReportView doc={doc} onAct={act} /> : <ScheduleView now={clockNow()} />}
          </div>
          <div className="flex h-14 shrink-0 items-center gap-3 border-t border-line bg-panel-2 px-6 text-[11.5px] text-muted">
            <span className="font-medium text-select-ink">Simulated data</span>
            <span>Written from the twin's own readings, not reviewed by a grower.</span>
          </div>
        </div>
      </Split>
    </>
  );
}

function figureOf(d: ReportDoc) {
  if (d.figure) return d.figure;
  const k = d.kpis[0];
  return k ? `${k.value}${k.unit ? ` ${k.unit}` : ""}` : undefined;
}

function ReportView({ doc, onAct }: { doc: ReportDoc; onAct: () => void }) {
  const isPlan = PLAN_KEYS.includes(doc.id);
  return (
    <article className="flex max-w-[780px] flex-col px-6 py-6">
      <div className="text-[12.5px] text-muted">
        {isPlan ? "Plan" : "Report"} · as of {doc.asOf}
      </div>
      <ObjectTitle className="mt-1.5">{doc.title}</ObjectTitle>
      <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">{doc.lede}</p>
      <ReportBody doc={doc} />
      <Card className="mt-8 flex items-center gap-4 bg-panel-2 px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] text-muted">Next</div>
          <div className="text-[14px] text-ink">{doc.next.text}</div>
        </div>
        <Btn kind="primary" onClick={onAct} icon={<ArrowRight />}>
          {doc.next.label}
        </Btn>
      </Card>
    </article>
  );
}

/** A report's figures and sections, as the desk and the opening report both show them. */
export function ReportBody({ doc }: { doc: ReportDoc }) {
  return (
    <>
        <div className="mt-6">
          <StatStrip items={doc.kpis.map((k) => ({ label: k.label, value: k.value, unit: k.unit, tone: k.tone, hint: k.hint }))} />
        </div>
        <div className="mt-2 flex flex-col">
          {doc.sections.map((s) => (
            <SectionView key={s.title} s={s} />
          ))}
        </div>
    </>
  );
}

function SectionView({ s }: { s: Section }) {
  if (s.kind === "note") {
    return (
      <section className="mt-6">
        <SectionTitle>{s.title}</SectionTitle>
        <p className="text-[14px] leading-[1.55] text-ink-2">{s.body}</p>
      </section>
    );
  }
  if (s.kind === "bars") {
    return (
      <section className="mt-6">
        <SectionTitle>{s.title}</SectionTitle>
        <Card className="px-4 pt-4 pb-2">
          <BarChart bars={s.bars} unit={s.unit} height={200} />
          <div className="mt-2 flex items-center gap-4 text-[11.5px] text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-solid" />Harvested</span>
            {s.bars.some((b) => b.compare != null) ? <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-ink" />Plan</span> : null}
          </div>
        </Card>
      </section>
    );
  }
  const hasAction = s.rows.some((r) => r.action);
  // Nothing to list: one quiet line, no empty table.
  if (!s.rows.length) return <p className="mt-6 text-[13px] text-muted">{s.empty}</p>;
  return (
    <section className="mt-6">
      <SectionTitle>{s.title}</SectionTitle>
      <Card>
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {s.columns.map((c) => (
                <th key={c.label} scope="col" className={cn("border-b border-line px-3 py-2 text-[11.5px] font-medium text-muted", c.right ? "text-right" : "text-left")}>
                  {c.label}
                </th>
              ))}
              {hasAction ? <th className="border-b border-line" /> : null}
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r, i) => (
              // Keyed by what the row says, so a button's state does not move to another row on refresh.
              <tr key={cellText(r.cells[0]) || i}>
                {r.cells.map((c, j) => {
                  const col = s.columns[j];
                  const text = cellText(c);
                  const tone = typeof c === "string" ? undefined : c.tone;
                  const go = typeof c === "string" ? undefined : c.go;
                  return (
                    <td key={j} className={cn("h-10 border-b border-line px-3 align-middle", col?.right ? "text-right font-mono tabular-nums" : "text-left", tone ? TONE_TEXT[tone] : "text-ink")}>
                      {go && "page" in go && go.page === "crops" && go.param ? (
                        <BatchLink id={go.param} />
                      ) : go ? (
                        <button type="button" onClick={() => runGo(go)} className="rounded-[4px] text-left text-select-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-select-line">
                          {text}
                        </button>
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}
                {hasAction ? (
                  <td className="h-10 border-b border-line px-3 text-right align-middle">
                    {r.action ? <RowActionButton action={r.action} /> : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}

function RowActionButton({ action }: { action: RowAction }) {
  const [done, setDone] = useState(false);
  const [made, setMade] = useState<string>();
  const taskId = made ?? action.taskId;
  const exists = useOps((s) => !!taskId && s.tasks.some((t) => t.id === taskId));
  if (exists && taskId) {
    return (
      <span className="inline-flex items-center gap-1">
        <Btn onClick={() => useStudio.getState().open("tasks", taskId)}>Open task</Btn>
        {made ? (
          <Btn
            kind="ghost"
            onClick={() => {
              useOps.getState().removeTask(made);
              setMade(undefined);
            }}
          >
            Undo
          </Btn>
        ) : null}
      </span>
    );
  }
  if (action.done || done) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
        <Check className="size-3.5" />
        {action.doneLabel ?? "Done"}
      </span>
    );
  }
  return (
    <Btn
      onClick={() => {
        const id = action.run();
        if (id) setMade(id);
        else setDone(true);
      }}
    >
      {action.label}
    </Btn>
  );
}

/* ------------------------------------------------------------------ */
/* Schedule                                                            */
/* ------------------------------------------------------------------ */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function ordinal(n: number) {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

function cadenceText(s: Schedule) {
  if (s.cadence === "daily") return "Every day";
  if (s.cadence === "weekly") return `Every ${WEEKDAYS[s.day]}`;
  return `On the ${ordinal(s.day)} of the month`;
}

function ScheduleView({ now }: { now: number }) {
  const [list, setList] = useState<Schedule[]>(() => loadSchedules());
  const update = (id: Schedule["id"], patch: Partial<Schedule>) => {
    const next = list.map((s) => (s.id === id ? { ...s, ...patch } : s));
    setList(next);
    saveSchedules(next);
  };
  const toggleRole = (s: Schedule, r: RoleKey) => {
    const roles = s.roles.includes(r) ? s.roles.filter((x) => x !== r) : [...s.roles, r];
    update(s.id, { roles });
  };
  return (
    <div className="flex max-w-[780px] flex-col px-6 py-6">
      <ObjectTitle>Automatic reports</ObjectTitle>
      <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">Reports are made at these times. Sending them needs an email connection, which this workspace does not have yet.</p>
      <div className="mt-6 flex flex-col gap-3">
        {list.map((s) => {
          const at = nextRun(s, now);
          return (
            <Card key={s.id} role="region" aria-label={s.name} className="p-4">
              <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium text-ink">{s.name}</div>
                  <div className="mt-0.5 text-[12.5px] text-muted">
                    {s.on ? `Next: ${whenLabel(at, now)}` : "Off"}
                  </div>
                </div>
                <Toggle label={`${s.name} on`} checked={s.on} onChange={(v) => update(s.id, { on: v })} />
              </div>
              <div className={cn("mt-4 grid grid-cols-[120px_minmax(0,1fr)] gap-x-5 gap-y-3 border-t border-line pt-4 text-[13px]", !s.on && "opacity-60")}>
                <span className="self-center text-muted">Time</span>
                <Input
                  type="time"
                  lang="en-GB"
                  aria-label={`${s.name} time`}
                  disabled={!s.on}
                  value={s.time}
                  onChange={(e) => e.target.value && update(s.id, { time: e.target.value })}
                  className="w-[120px] tabular-nums disabled:opacity-60"
                />
                <span className="self-center text-muted">Day</span>
                {s.cadence === "daily" ? (
                  <span className="self-center text-ink-2">{cadenceText(s)}</span>
                ) : (
                  <Select
                    label={`${s.name} day`}
                    className="w-[200px] max-w-none"
                    value={String(s.day)}
                    onChange={(v) => update(s.id, { day: Number(v) })}
                    options={
                      s.cadence === "weekly"
                        ? WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))
                        : Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `${ordinal(i + 1)} of the month` }))
                    }
                  />
                )}
                <span className="self-start pt-1 text-muted">Sent to</span>
                <div className="flex flex-col gap-2">
                  {(["grower", "manager"] as RoleKey[]).map((r) => (
                    <label key={r} className="flex items-center gap-2 text-ink-2">
                      <input type="checkbox" className="size-4 accent-solid" checked={s.roles.includes(r)} onChange={() => toggleRole(s, r)} />
                      {ROLE_LABEL[r]}
                    </label>
                  ))}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      <p className="mt-4 text-[12px] text-muted">Changes save in this browser.</p>
    </div>
  );
}
