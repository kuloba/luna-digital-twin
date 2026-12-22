import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { RotateCcw, Undo2, UserPlus, UserX, Users, X } from "lucide-react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { useTwin, type Role } from "@/sim/store";
import { Btn, Card, Chip, EmptyState, Facts, Field, GroupHead, Input, LinkBtn, ListRow, ObjectTitle, Page, SearchField, Select, SectionTitle, Split, Tabs, openEntity } from "@/studio/kit";
import { usePageState } from "@/studio/page-state";
import { whenLabel } from "@/studio/data/tasks";
import {
  ACCESS_ROLES,
  CAPABILITIES,
  countAllowed,
  coversFor,
  doingOf,
  findMember,
  hhmm,
  isLateTask,
  activityOf,
  allMembers,
  nameOf,
  onShiftAt,
  openTodayOf,
  pendingMember,
  reviewedBy,
  reviewedDate,
  roleLabel,
  seededMembers,
  shiftLabel,
  shiftOf,
  todayTasksOf,
  usePeople,
  type AccessRole,
  type Member,
  type OutRecord,
} from "@/studio/data/people";
import { useOps, type CrewId, type PersonKey, type Task } from "@/studio/ops";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

/** People and access: who is on shift and what they are on, their day, and who can change what. */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const openTask = (id: string) => useStudio.getState().open("tasks", id);

/** Ticks once every half minute so the shift state stays current. */
function useNow() {
  const [now, setNow] = useState(() => clockNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(clockNow()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const byName = (a: Member, b: Member) => a.name.localeCompare(b.name);

export default function People({ param }: PageProps) {
  const [tab, setTab] = usePageState<"people" | "access">("people.tab", "people");
  const [selected, setSelected] = usePageState("people.sel", "");
  const [inviting, setInviting] = usePageState("people.inviting", false);
  const [q, setQ] = usePageState("people.q", "");
  /** The address this page wrote itself, so that a pick is not mistaken for a link in. */
  const picked = useRef<string>(undefined);
  const now = useNow();

  const crews = useOps((s) => s.crews);
  const tasks = useOps((s) => s.tasks);
  const pending = usePeople((s) => s.pending);
  const out = usePeople((s) => s.out);

  // A new param opens that person (name, first name or id).
  useEffect(() => {
    if (param === picked.current) return;
    const m = findMember(param, allMembers());
    if (m) {
      setTab("people");
      setSelected(m.key);
      setInviting(false);
    }
  }, [param]);

  const members = useMemo<Member[]>(() => [...seededMembers(), ...pending.map(pendingMember)], [pending]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const keep = (m: Member) => !needle || m.name.toLowerCase().includes(needle) || m.title.toLowerCase().includes(needle);
    const seeded = members.filter((m) => !m.pending && keep(m));
    const on = seeded.filter((m) => !out[m.key] && onShiftAt(shiftOf(m, crews), now));
    const outNow = seeded.filter((m) => !!out[m.key]).sort(byName);
    const off = seeded.filter((m) => !out[m.key] && !onShiftAt(shiftOf(m, crews), now)).sort(byName);
    const invites = members.filter((m) => m.pending && keep(m));
    const crewGroups: { label: string; people: Member[] }[] = crews
      .map((c) => ({ label: c.name, people: on.filter((m) => m.crew === c.id).sort(byName) }))
      .concat([{ label: "Not in a crew", people: on.filter((m) => !m.crew).sort(byName) }])
      .filter((g) => g.people.length > 0);
    return { on, seededTotal: members.filter((m) => !m.pending).length, crewGroups, outNow, off, invites };
  }, [members, out, crews, now, q]);

  const order = [...groups.on, ...groups.outNow, ...groups.off, ...groups.invites];
  const active: Member | undefined = inviting ? undefined : members.find((m) => m.key === selected) ?? order[0];

  const pickMember = (key: string) => {
    setInviting(false);
    setSelected(key);
    picked.current = key;
    useStudio.getState().swap(key);
  };

  const side = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3 pb-1">
        <SearchField value={q} onChange={setQ} placeholder="Find someone" label="Find someone" />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {order.length === 0 ? <EmptyState compact title="No one matches." /> : null}

        {groups.on.length > 0 ? (
          <>
            <GroupHead label="On shift now" figure={`${groups.on.length} of ${groups.seededTotal}`} />
            {groups.crewGroups.map((g) => (
              <div key={g.label}>
                <GroupHead label={g.label} figure={`${g.people.length} on shift`} />
                {g.people.map((m) => (
                  <PersonRow key={m.key} m={m} tasks={tasks} out={out} now={now} selected={active?.key === m.key} onPick={() => pickMember(m.key)} />
                ))}
              </div>
            ))}
          </>
        ) : null}

        {groups.outNow.length > 0 ? (
          <>
            <GroupHead label="Out today" figure={plural(groups.outNow.length, "person", "people")} />
            {groups.outNow.map((m) => (
              <PersonRow key={m.key} m={m} tasks={tasks} out={out} now={now} selected={active?.key === m.key} onPick={() => pickMember(m.key)} />
            ))}
          </>
        ) : null}

        {groups.off.length > 0 ? (
          <>
            <GroupHead label="Off shift" figure={plural(groups.off.length, "person", "people")} />
            {groups.off.map((m) => (
              <PersonRow key={m.key} m={m} tasks={tasks} out={out} now={now} selected={active?.key === m.key} onPick={() => pickMember(m.key)} />
            ))}
          </>
        ) : null}

        {groups.invites.length > 0 ? (
          <>
            <GroupHead label="Pending" figure={plural(groups.invites.length, "invite", "invites")} />
            {groups.invites.map((m) => (
              <PersonRow key={m.key} m={m} tasks={tasks} out={out} now={now} selected={active?.key === m.key} onPick={() => pickMember(m.key)} />
            ))}
          </>
        ) : null}
      </div>
      <div className="border-t border-line p-3">
        <Btn icon={<UserPlus />} className="w-full" onClick={() => setInviting(true)}>
          Invite someone
        </Btn>
      </div>
    </div>
  );

  let main: ReactNode;
  if (inviting) {
    main = (
      <InviteForm onDone={pickMember} onCancel={() => setInviting(false)} />
    );
  } else if (!active) {
    main = <EmptyState title="Pick someone to see their day." />;
  } else if (active.pending) {
    main = (
      <PendingDetail
        m={active}
        onRemove={() => {
          usePeople.getState().removeInvite(active.key);
          setSelected("");
        }}
      />
    );
  } else {
    main = <PersonDetail m={active} members={members} now={now} />;
  }

  return (
    <Page icon={<Users className="size-5" />} title="People and access" meta="Who can see and change what" flush>
      <div className="flex h-12 shrink-0 items-center border-b border-line px-6">
        <Tabs value={tab} onChange={setTab} options={[{ id: "people", label: "People" }, { id: "access", label: "Access" }]} label="Section" />
      </div>
      {tab === "people" ? <Split side={side}>{main}</Split> : <AccessTab />}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Rows and detail                                                     */
/* ------------------------------------------------------------------ */

function PersonRow({ m, tasks, out, now, selected, onPick }: { m: Member; tasks: Task[]; out: Record<string, OutRecord>; now: number; selected: boolean; onPick: () => void }) {
  const crews = useOps((s) => s.crews);
  const open = openTodayOf(m.key, tasks, now);
  const late = todayTasksOf(m.key, tasks, now).filter((t) => isLateTask(t, now));
  const doing = doingOf(m.key, tasks);
  const shift = shiftOf(m, crews);
  const isOut = !!out[m.key];
  let note: string | undefined;
  if (m.pending) note = undefined;
  else if (late.length) note = `Late: ${late[0].title}`;
  else if (isOut) note = "Out today. Tasks moved to cover";
  else if (!onShiftAt(shift, now)) note = shift ? `On at ${String(shift[0]).padStart(2, "0")}:00` : undefined;
  else note = doing.length ? `${doing[0].title}${doing.length > 1 ? ` and ${doing.length - 1} more` : ""}` : "Nothing in progress";
  if (m.pending) return <ListRow title={m.name} sub={m.title || roleLabel(m.access)} selected={selected} onClick={onPick} />;
  return (
    <ListRow
      title={m.name}
      value={`${open} open`}
      // Only a late task is something wrong; the rest is just where they are.
      note={late.length ? note : undefined}
      sub={late.length ? undefined : note}
      tone={late.length ? "warn" : "neutral"}
      selected={selected}
      onClick={onPick}
    />
  );
}

function PersonDetail({ m, members, now }: { m: Member; members: Member[]; now: number }) {
  const tasks = useOps((s) => s.tasks);
  const crews = useOps((s) => s.crews);
  const decisions = useOps((s) => s.decisions);
  const access = usePeople((s) => s.access);
  const rec = usePeople((s) => s.out[m.key]);
  const outAll = usePeople((s) => s.out);
  const putBack = usePeople((s) => s.putBack);

  const crew = crews.find((c) => c.id === m.crew);
  const shift = shiftOf(m, crews);
  const onNow = onShiftAt(shift, now);
  const today = todayTasksOf(m.key, tasks, now);
  const doneToday = today.filter((t) => t.status === "done").length;
  const doing = doingOf(m.key, tasks);
  const reviewed = reviewedBy(m.key);
  const activity = activityOf(m.key, decisions);
  const status = rec ? "Out today" : onNow ? "On shift now" : "Off shift";

  return (
    <div className="flex flex-col gap-7 px-6 py-6">
      <div>
        <ObjectTitle>{m.name}</ObjectTitle>
        <div className="mt-1.5 flex items-center gap-2.5 text-[13px] text-muted">
          <span>{m.title}</span>
          <Chip>{status}</Chip>
        </div>
      </div>

      <Facts
        items={[
          ["Crew", crew?.name ?? "Not in a crew"],
          ["Shift", shiftLabel(shift)],
          ["Access", `${roleLabel(m.access)}, can do ${countAllowed(access, m.access)} of ${CAPABILITIES.length}`],
          [
            "Right now",
            doing.length ? (
              <LinkBtn onClick={() => openTask(doing[0].id)}>
                {doing[0].title}
                {doing.length > 1 ? ` and ${doing.length - 1} more` : ""}
              </LinkBtn>
            ) : (
              "Nothing in progress"
            ),
          ],
        ]}
      />

      <section>
        <SectionTitle right={<span className="font-mono text-[12px] tabular-nums text-muted">{`${doneToday} of ${today.length} done`}</span>}>Today</SectionTitle>
        {today.length ? (
          <div className="flex flex-col">
            {today.map((t) => {
              const late = isLateTask(t, now);
              return (
                <ListRow
                  key={t.id}
                  title={t.status === "done" ? <span className="text-muted line-through decoration-faint">{t.title}</span> : t.title}
                  value={t.status === "done" && t.doneAt ? hhmm(t.doneAt) : hhmm(t.dueAt)}
                  note={late ? "Late" : undefined}
                  tone={late ? "warn" : "neutral"}
                  onClick={() => openTask(t.id)}
                />
              );
            })}
          </div>
        ) : (
          <EmptyState compact title="No tasks today." />
        )}
      </section>

      {rec ? (
        <OutBlock rec={rec} personKey={m.key} tasks={tasks} onPutBack={() => putBack(m.key as PersonKey)} />
      ) : onNow ? (
        <MarkOut m={m} covers={coversFor(m.key, members, crews, outAll, now)} openToday={today.filter((t) => t.status !== "done").length} />
      ) : null}

      <section>
        <SectionTitle right={reviewed.length ? <span className="font-mono text-[12px] tabular-nums text-muted">{reviewed.length}</span> : undefined}>Procedures reviewed</SectionTitle>
        {reviewed.length ? (
          <div className="flex flex-col">
            {reviewed.map((s) => (
              <ListRow key={s.id} title={s.title} value={reviewedDate(s.reviewed?.daysAgo ?? 0)} onClick={() => useStudio.getState().open("sops", s.id)} />
            ))}
          </div>
        ) : (
          <EmptyState compact title="None reviewed yet." />
        )}
      </section>

      <section>
        <SectionTitle>Recent activity</SectionTitle>
        {activity.length ? (
          <div className="flex flex-col">
            {activity.map((d) => (
              <ListRow key={d.id} title={d.text} value={whenLabel(d.at, now)} onClick={d.target ? () => openEntity(d.target as string) : undefined} />
            ))}
          </div>
        ) : (
          <EmptyState compact title="Nothing logged yet." />
        )}
      </section>
    </div>
  );
}

function MarkOut({ m, covers, openToday }: { m: Member; covers: Member[]; openToday: number }) {
  const markOut = usePeople((s) => s.markOut);
  const [pick, setPick] = usePageState(`people.cover.${m.key}`, "");
  const cover = covers.some((c) => c.key === pick) ? pick : covers[0]?.key ?? "";
  return (
    <section>
      <SectionTitle>Mark out today</SectionTitle>
      <p className="mb-3 text-[13px] text-muted">
        Moves {plural(openToday, "open task", "open tasks")} due today to someone on shift. Tomorrow&apos;s stay with {m.name.split(" ")[0]}.
      </p>
      {covers.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select label="Cover by" value={cover} onChange={setPick} options={covers.map((c) => ({ value: c.key, label: c.name }))} />
          <Btn icon={<UserX />} disabled={!cover} onClick={() => markOut(m.key as PersonKey, cover as PersonKey)}>
            Mark out today
          </Btn>
        </div>
      ) : (
        <p className="text-[13px] text-muted">No one else is on shift to cover.</p>
      )}
    </section>
  );
}

function OutBlock({ rec, personKey, tasks, onPutBack }: { rec: OutRecord; personKey: string; tasks: Task[]; onPutBack: () => void }) {
  const n = rec.moves.length;
  return (
    <section>
      <SectionTitle right={<Btn kind="quiet" icon={<RotateCcw />} onClick={onPutBack}>Put back</Btn>}>Out today</SectionTitle>
      <p className="mb-2 text-[13px] text-muted">
        Out since {hhmm(rec.at)}. {n ? `${plural(n, "task", "tasks")} moved. Put back when ${nameOf(personKey).split(" ")[0]} returns.` : "No open tasks were due today."}
      </p>
      {rec.moves.length ? (
        <div className="flex flex-col">
          {rec.moves.map((mv) => {
            const t = tasks.find((x) => x.id === mv.taskId);
            return (
              <ListRow
                key={mv.taskId}
                title={mv.title}
                value={t ? hhmm(t.dueAt) : undefined}
                sub={`With ${nameOf(mv.to)}`}
                onClick={() => openTask(mv.taskId)}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function PendingDetail({ m, onRemove }: { m: Member; onRemove: () => void }) {
  const crews = useOps((s) => s.crews);
  const access = usePeople((s) => s.access);
  const crew = crews.find((c) => c.id === m.crew);
  return (
    <div className="flex max-w-[640px] flex-col gap-6 px-6 py-6">
      <div>
        <ObjectTitle>{m.name}</ObjectTitle>
        <div className="mt-1.5 flex items-center gap-2.5 text-[13px] text-muted">
          <span>{m.title || "No job title"}</span>
          <Chip>Pending</Chip>
        </div>
      </div>
      <Facts
        items={[
          ["Crew", crew?.name ?? "Not in a crew"],
          ["Access", `${roleLabel(m.access)}, can do ${countAllowed(access, m.access)} of ${CAPABILITIES.length}`],
        ]}
      />
      <p className="text-[13px] text-muted">Added on this device only. Sign-in isn&apos;t connected, so they can&apos;t sign in yet.</p>
      <div>
        <Btn icon={<X />} onClick={onRemove}>
          Remove invite
        </Btn>
      </div>
    </div>
  );
}

const EMPTY_INVITE = { name: "", title: "", crew: "none", access: "crew" as AccessRole };

function InviteForm({ onDone, onCancel }: { onDone: (id: string) => void; onCancel: () => void }) {
  const invite = usePeople((s) => s.invite);
  const crews = useOps((s) => s.crews);
  // The half-written invite is kept while you look elsewhere.
  const [draft, setDraft] = usePageState("people.invite", EMPTY_INVITE);
  const { name, title, crew, access } = draft;
  const edit = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  const ok = name.trim().length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const id = invite({ name, title, crew: crew === "none" ? undefined : (crew as CrewId), access });
    setDraft(EMPTY_INVITE);
    onDone(id);
  };

  return (
    <form onSubmit={submit} className="flex max-w-[480px] flex-col gap-5 px-6 py-6">
      <div>
        <ObjectTitle>Invite someone</ObjectTitle>
        <p className="mt-1.5 text-[13px] text-muted">They are added as pending on this device, with no message sent.</p>
      </div>
      <Field label="Full name">
        <Input value={name} onChange={(e) => edit({ name: e.target.value })} placeholder="Full name" />
      </Field>
      <Field label="Job title">
        <Input value={title} onChange={(e) => edit({ title: e.target.value })} placeholder="Optional" />
      </Field>
      <Field label="Crew">
        <Select
          label="Crew"
          value={crew}
          onChange={(v) => edit({ crew: v })}
          className="w-full max-w-none"
          options={[{ value: "none", label: "Not in a crew" }, ...crews.map((c) => ({ value: c.id, label: c.name }))]}
        />
      </Field>
      <Field label="Access">
        <Select label="Access" value={access} onChange={(v) => edit({ access: v as AccessRole })} options={ACCESS_ROLES.map((r) => ({ value: r.id, label: r.label }))} className="w-full max-w-none" />
      </Field>
      <div className="flex gap-2">
        <Btn kind="primary" type="submit" disabled={!ok} icon={<UserPlus />}>
          Add as pending
        </Btn>
        <Btn
          kind="ghost"
          onClick={() => {
            setDraft(EMPTY_INVITE);
            onCancel();
          }}
        >
          Cancel
        </Btn>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

function AccessTab() {
  const access = usePeople((s) => s.access);
  const history = usePeople((s) => s.history);
  const toggle = usePeople((s) => s.toggleAccess);
  const undo = usePeople((s) => s.undoAccess);
  const role = useTwin((s) => s.role);

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-6">
      <div className="flex max-w-[760px] flex-col gap-7">
        <section>
          <SectionTitle>View the app as</SectionTitle>
          <div className="flex flex-wrap items-center gap-4">
            <Tabs<Role>
              value={role}
              onChange={(v) => useTwin.getState().setRole(v)}
              options={[
                { id: "GROWER", label: "Head Grower" },
                { id: "MANAGER", label: "Facility Manager" },
              ]}
              label="View the app as"
            />
            <p className="text-[13px] text-muted">The app acts as that role. The Mine filter on Tasks follows it.</p>
          </div>
        </section>

        <section>
          <SectionTitle right={<Btn kind="quiet" icon={<Undo2 />} disabled={!history.length} onClick={undo}>Undo</Btn>}>What each role can do</SectionTitle>
          <p className="mb-3 text-[13px] text-muted">A front-end record until sign-in is connected. Nothing is locked yet.</p>
          <Card>
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-panel-2">
                  <th scope="col" className="px-4 py-2.5 text-left text-[11.5px] font-medium text-muted">
                    Capability
                  </th>
                  {ACCESS_ROLES.map((r) => (
                    <th key={r.id} scope="col" className="px-2 py-2.5 text-right text-[11.5px] font-medium text-muted">
                      {r.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CAPABILITIES.map((c) => (
                  <tr key={c.id} className="border-t border-line">
                    <th scope="row" className="px-4 py-1.5 text-left font-normal text-ink">
                      {c.label}
                    </th>
                    {ACCESS_ROLES.map((r) => {
                      const on = access[c.id][r.id];
                      return (
                        <td key={r.id} className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            aria-pressed={on}
                            aria-label={`${c.label}: ${r.label}, ${on ? "yes" : "no"}`}
                            onClick={() => toggle(c.id, r.id)}
                            className={cn(
                              "h-8 min-w-[76px] rounded-[var(--radius-control)] px-3 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-select-line",
                              on ? "bg-panel-3 text-ink ring-1 ring-line-2 ring-inset hover:bg-panel-4" : "text-muted hover:bg-panel-3",
                            )}
                          >
                            {on ? "Yes" : "No"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      </div>
    </div>
  );
}

