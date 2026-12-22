import { Bell, Check, ClipboardList, ExternalLink, ListChecks, NotebookPen, Rewind } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { twin, useTwin } from "@/sim/store";
import { fmtTime } from "@/sim/timetravel";
import type { SimState } from "@/sim/types";
import { openTaskLike, ops, useOps, type Decision } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import { SOP_BY_ID } from "@/studio/data/seed-ops";
import { personName } from "@/studio/data/tasks";
import { chartFor, durationLabel, incidentSummary, incidentsFor, typicalRecoveryMin, whenLabel, type Incident } from "@/studio/data/incidents";
import { goTo, revealTwin, useStudio } from "@/studio/state";
import {
  BatchLink,
  Btn,
  Card,
  Chip,
  CopyBtn,
  DataTable,
  EmptyState,
  Entity,
  Facts,
  GroupHead,
  ListRow,
  LineChart,
  ObjectTitle,
  openEntity,
  Page,
  PersonLink,
  SectionTitle,
  Split,
  Tabs,
  Textarea,
  type Column,
  type Tone,
} from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

type Tab = "alerts" | "decisions";

const STATUS_CHIP: Record<Incident["status"], { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "warn" },
  recovering: { label: "Recovering", tone: "neutral" },
  resolved: { label: "Back in band", tone: "neutral" },
};

const ONE_HOUR_MS = 3_600_000;

/** Alerts, open and past: what went wrong, what was done about it, and whether it came back in band. */
export default function Incidents({ param }: PageProps) {
  const [tab, setTab] = usePageState<Tab>("incidents.tab", "alerts");
  // A link to one alert lands on the alerts list, whatever view was last open.
  useEffect(() => {
    if (param) setTab("alerts");
  }, [param, setTab]);
  const pick = (key: string) => useStudio.getState().swap(key);
  const sim = useTwin((s) => s.live);
  const t = clockNow();
  const list = useMemo(() => incidentsFor(sim, t), [sim, t]);
  const decisions = useOps((s) => s.decisions);
  const typical = typicalRecoveryMin(list);
  const openCount = list.filter((i) => i.status === "open").length;
  const recoveringCount = list.filter((i) => i.status === "recovering").length;

  const open = list.filter((i) => i.status === "open");
  const recovering = list.filter((i) => i.status === "recovering");
  const past = list.filter((i) => i.status === "resolved");
  // With nothing picked the top one shows, and stays when a new alert arrives above it.
  const [first] = useState(() => list[0]?.key);
  const current = list.find((i) => i.key === param) ?? list.find((i) => i.key === first) ?? list[0];

  const top = (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-6 py-3 text-[13px] text-ink-2">
      <span className="tabular text-ink">{openCount}</span>
      <span>open</span>
      {recoveringCount ? (
        <>
          <span className="text-faint">·</span>
          <span className="tabular text-ink">{recoveringCount}</span>
          <span>recovering</span>
        </>
      ) : null}
      <span className="text-faint">·</span>
      <span>typical time to recover</span>
      <span className="tabular text-ink">{typical != null ? durationLabel(typical) : "none closed yet"}</span>
    </div>
  );

  return (
    <Page
      icon={<Bell className="size-5" />}
      title="Alerts"
      meta="Open now, and what fixed the past ones"
      flush
      right={
        <Tabs
          label="View"
          value={tab}
          onChange={setTab}
          options={[
            { id: "alerts", label: "Alerts", count: list.length },
            { id: "decisions", label: "Decisions", count: decisions.length },
          ]}
        />
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === "decisions" ? (
          <>
            {top}
            <DecisionsTable decisions={decisions} now={t} />
          </>
        ) : list.length === 0 ? (
          <EmptyState title="Nothing has gone out of band" body="Alerts appear here when a reading leaves its band, with what was done and whether it came back." />
        ) : (
          <Split
            side={
              <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3">
                {open.length ? <Group label="Open now" items={open} now={t} selected={current?.key} onPick={pick} /> : null}
                {recovering.length ? <Group label="Recovering" items={recovering} now={t} selected={current?.key} onPick={pick} /> : null}
                {past.length ? <Group label="Past 7 days" items={past} now={t} selected={current?.key} onPick={pick} /> : null}
              </div>
            }
          >
            {top}
            {current ? <Detail key={current.key} inc={current} sim={sim} now={t} /> : null}
          </Split>
        )}
      </div>
    </Page>
  );
}

function Group({
  label,
  items,
  now,
  selected,
  onPick,
}: {
  label: string;
  items: Incident[];
  now: number;
  selected?: string;
  onPick: (key: string) => void;
}) {
  return (
    <>
      <GroupHead label={label} />
      {items.map((i) => (
        <ListRow
          key={i.key}
          title={i.title}
          sub={i.status === "open" ? undefined : `${i.place} · ${whenLabel(i.noticedAt, now)}`}
          note={i.status === "open" ? `${i.place} · ${whenLabel(i.noticedAt, now)}` : undefined}
          tone={i.status === "open" ? (i.severity === "CRITICAL" ? "crit" : "warn") : "neutral"}
          selected={selected === i.key}
          onClick={() => onPick(i.key)}
        />
      ))}
    </>
  );
}

function Detail({ inc, sim, now }: { inc: Incident; sim: SimState; now: number }) {
  const [noteOpen, setNoteOpen] = usePageState(`incidents.noteOpen.${inc.key}`, false);
  const [note, setNote] = usePageState(`incidents.note.${inc.key}`, "");
  const [msg, setMsg] = useState<string | null>(null);
  const [madeId, setMadeId] = useState<string | null>(null);
  const tasks = useOps((s) => s.tasks);
  const approveAlert = useTwin((s) => s.approveAlert);

  const chart = useMemo(() => chartFor(sim, inc, now), [sim, inc, now]);
  const sop = inc.sopId ? SOP_BY_ID[inc.sopId] : undefined;
  const chip = STATUS_CHIP[inc.status];
  const canReplay = inc.replayDays != null;

  const taskTitle = `Follow up on ${inc.place}`;
  const followUp = openTaskLike({ title: taskTitle, target: inc.assetId }, tasks);
  const needsApproval = !inc.past && !inc.acted;

  const approve = () => {
    approveAlert(inc.key);
    setMsg("Fix approved. The twin is checking that the reading comes back.");
  };

  const makeTask = () => {
    const dueAt = clockNow() + ONE_HOUR_MS;
    const id = ops().addTask({
      title: taskTitle,
      kind: sop?.taskKind ?? "maintenance",
      target: inc.assetId,
      dueAt,
      estMin: 30,
      source: "alert",
      note: inc.fix,
    });
    setMadeId(id);
    setMsg(`Task added, due ${fmtTime(dueAt)}.`);
  };

  const undoTask = () => {
    if (!madeId) return;
    ops().removeTask(madeId);
    setMadeId(null);
    setMsg("Task removed.");
  };

  const saveNote = () => {
    const text = note.trim();
    if (!text) return;
    ops().log(text, inc.assetId);
    setNote("");
    setNoteOpen(false);
    setMsg("Note saved to the decisions log.");
  };

  const replay = () => {
    if (inc.replayDays == null) return;
    revealTwin();
    twin().setViewDays(inc.replayDays);
    goTo({ asset: inc.assetId });
  };

  const timeline: [string, ReactNode][] = [
    ["Noticed", <Row key="n" at={whenLabel(inc.noticedAt, now)} text={inc.severity === "CRITICAL" ? "Critical alert raised" : "Alert raised"} />],
    [
      "Action",
      <span key="a" className="flex flex-col items-start gap-2">
        <Row text={needsApproval ? `Waiting for approval: ${inc.fix}` : inc.fix} sub={inc.actionBy} />
        {needsApproval ? (
          <Btn kind="primary" icon={<Check />} onClick={approve}>
            Approve the fix
          </Btn>
        ) : null}
      </span>,
    ],
    ["Back in band", <Row key="b" at={inc.backAt != null ? whenLabel(inc.backAt, now) : undefined} text={inc.backAt != null ? "Reading back in band" : "Not yet"} />],
    ["Checked", <Row key="c" text={inc.check || "Not checked yet"} />],
  ];

  return (
    <div className="flex flex-col gap-7 px-6 py-6">
      <div className="flex w-full max-w-[720px] flex-col gap-7">
        <header className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Chip tone={chip.tone}>{chip.label}</Chip>
            <span className="text-[12.5px] text-muted">{whenLabel(inc.noticedAt, now)}</span>
          </div>
          <ObjectTitle>{inc.title}</ObjectTitle>
          <p className="text-[14px] leading-[1.6] text-ink-2">{inc.summary}</p>
        </header>

        <Facts
          items={[
            ["Place", <Entity key="p" id={inc.assetId} label={inc.place} />],
            ...(inc.batchIds.length
              ? [["Batches", <span key="b" className="flex flex-wrap gap-x-3 gap-y-1">{inc.batchIds.map((b) => <BatchLink key={b} id={b} />)}</span>] as [string, ReactNode]]
              : []),
          ]}
        />

        <section className="flex flex-col gap-3">
          <SectionTitle>Timeline</SectionTitle>
          <Facts items={timeline} />
        </section>

        {chart ? (
          <section className="flex flex-col gap-3">
            <SectionTitle>{`${chart.metric.label} over that time`}</SectionTitle>
            <div className="relative">
              <LineChart
                series={[{ id: "m", label: chart.metric.label, values: chart.values }]}
                labels={chart.labels}
                band={[chart.metric.low, chart.metric.high]}
                unit={chart.metric.unit}
                height={200}
                nowIndex={chart.live ? chart.labels.length - 1 : undefined}
              />
              {chart.from != null && chart.to != null ? (
                <>
                  <ChartMark t={inc.noticedAt} from={chart.from} to={chart.to} label={`Noticed ${fmtTime(inc.noticedAt)}`} />
                  {inc.backAt != null ? <ChartMark t={inc.backAt} from={chart.from} to={chart.to} label={`Back in band ${fmtTime(inc.backAt)}`} /> : null}
                </>
              ) : null}
            </div>
            <p className="text-[12px] text-muted">{chart.live ? "The last 90 seconds the twin keeps." : "An hour before the alert to an hour after it was back in band, replayed from the record."}</p>
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <SectionTitle>Cause and fix</SectionTitle>
          {inc.cause ? <p className="text-[13.5px] leading-[1.6] text-ink-2">{inc.cause}</p> : null}
          <p className="text-[13.5px] text-ink">
            <span className="text-muted">Fix: </span>
            {inc.fix}
          </p>
          {inc.steps.length ? (
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-[1.55] text-ink-2 marker:text-faint">
              {inc.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          ) : null}
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle>Actions</SectionTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Btn icon={<ExternalLink />} onClick={() => openEntity(inc.assetId)}>
              Show in the twin
            </Btn>
            {sop ? (
              <Btn kind={needsApproval ? "quiet" : "primary"} icon={<ListChecks />} onClick={() => useStudio.getState().open("sops", sop.id)}>
                Run the procedure
              </Btn>
            ) : null}
            {followUp ? (
              <Btn icon={<ClipboardList />} onClick={() => useStudio.getState().open("tasks", followUp.id)}>
                Open task
              </Btn>
            ) : (
              <Btn icon={<ClipboardList />} onClick={makeTask}>
                Create follow-up task
              </Btn>
            )}
            <Btn icon={<NotebookPen />} onClick={() => setNoteOpen((v) => !v)} aria-expanded={noteOpen}>
              Add a note
            </Btn>
            {canReplay ? (
              <Btn icon={<Rewind />} onClick={replay}>
                Replay this moment
              </Btn>
            ) : null}
            <CopyBtn text={incidentSummary(inc, now)} label="Copy summary" />
          </div>
          {msg ? (
            <p className="flex items-center gap-3 text-[13px] text-muted" aria-live="polite">
              {msg}
              {madeId && followUp?.id === madeId ? (
                <Btn kind="ghost" className="h-8" onClick={undoTask}>
                  Undo
                </Btn>
              ) : null}
            </p>
          ) : null}
          {noteOpen ? (
            <Card className="flex flex-col gap-2 bg-panel-2 p-3">
              <label className="text-[12px] text-muted" htmlFor="incident-note">
                Note on this alert
              </label>
              <Textarea
                id="incident-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                className="scroll-thin resize-y"
                placeholder="What you saw, or what you changed"
              />
              <div className="flex justify-end gap-2">
                <Btn kind="ghost" onClick={() => (setNote(""), setNoteOpen(false))}>
                  Cancel
                </Btn>
                <Btn kind="primary" onClick={saveNote} disabled={!note.trim()}>
                  Save note
                </Btn>
              </div>
            </Card>
          ) : null}
        </section>
      </div>
    </div>
  );
}

/** A dashed marker on a replayed chart. The plot runs from 44 px (left axis) to 14 px short of the right edge, as LineChart draws it. */
function ChartMark({ t, from, to, label }: { t: number; from: number; to: number; label: string }) {
  const f = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return (
    <div className="pointer-events-none absolute top-0 bottom-[26px] w-px border-l border-dashed border-muted" style={{ left: `calc(44px + (100% - 58px) * ${f})` }}>
      <span className="absolute top-0 left-1.5 whitespace-nowrap text-[11px] tabular text-muted">{label}</span>
    </div>
  );
}

function Row({ at, text, sub }: { at?: string; text: string; sub?: string }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-baseline gap-x-3">
        {at ? <span className="text-[12.5px] tabular text-muted">{at}</span> : null}
        <span className="text-ink">{text}</span>
      </span>
      {sub ? <span className="text-[12px] text-muted">{sub}</span> : null}
    </span>
  );
}

function DecisionsTable({ decisions, now }: { decisions: Decision[]; now: number }) {
  const rows = useMemo(() => [...decisions].sort((a, b) => b.at - a.at), [decisions]);
  const columns: Column<Decision>[] = [
    { key: "when", header: "When", width: 150, sort: (r) => -r.at, render: (r) => <span className="text-[12.5px] tabular text-muted">{whenLabel(r.at, now)}</span> },
    { key: "who", header: "Who", width: 160, sort: (r) => personName(r.by), render: (r) => <PersonLink who={r.by}>{personName(r.by)}</PersonLink> },
    { key: "what", header: "What", render: (r) => r.text },
    { key: "place", header: "Place", width: 150, sort: (r) => r.target ?? "", render: (r) => (r.target ? <Entity id={r.target} /> : null) },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DataTable flush columns={columns} rows={rows} rowKey={(r) => r.id} empty="No decisions logged yet." />
    </div>
  );
}
