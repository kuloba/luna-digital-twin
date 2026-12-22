import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import { PEOPLE } from "@/sim/comments";
import { ops, useOps, type CrewId, type Crew, type Decision, type PersonKey, type Sop, type Task } from "@/studio/ops";
import { dayStart } from "@/studio/data/tasks";
import { SOPS } from "./sops";

/**
 * People and access: the people the app already knows (the operators, the crew leads and the team note
 * authors), their shifts and today's tasks, the access record, and invites kept on this device.
 * Nothing here is sent anywhere. Saved in localStorage; the access record is a front-end record until
 * sign-in is connected.
 */

export const DAY = 86_400_000;

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

export type AccessRole = "grower" | "manager" | "crew";

export const ACCESS_ROLES: { id: AccessRole; label: string }[] = [
  { id: "grower", label: "Head Grower" },
  { id: "manager", label: "Facility Manager" },
  { id: "crew", label: "Crew" },
];

export type CapabilityId = "see" | "log" | "procedures" | "setpoints" | "recipes" | "supplies" | "people";

export const CAPABILITIES: { id: CapabilityId; label: string }[] = [
  { id: "see", label: "See the twin" },
  { id: "log", label: "Log counts" },
  { id: "procedures", label: "Start procedures" },
  { id: "setpoints", label: "Change setpoints" },
  { id: "recipes", label: "Approve recipes" },
  { id: "supplies", label: "Order supplies" },
  { id: "people", label: "Manage people" },
];

export type AccessMatrix = Record<CapabilityId, Record<AccessRole, boolean>>;

export const DEFAULT_ACCESS: AccessMatrix = {
  see: { grower: true, manager: true, crew: true },
  log: { grower: true, manager: true, crew: true },
  procedures: { grower: true, manager: true, crew: true },
  setpoints: { grower: true, manager: true, crew: false },
  recipes: { grower: true, manager: false, crew: false },
  supplies: { grower: false, manager: true, crew: false },
  people: { grower: false, manager: true, crew: false },
};

export const roleLabel = (role: AccessRole) => ACCESS_ROLES.find((r) => r.id === role)?.label ?? role;

export const countAllowed = (access: AccessMatrix, role: AccessRole) => CAPABILITIES.filter((c) => access[c.id][role]).length;

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

/** Where each seeded person works. Crew members take their crew's shift; the others have their own. */
const SEED_PEOPLE: Record<PersonKey, { crew?: CrewId; shift?: [number, number]; access: AccessRole }> = {
  maya: { shift: [6, 15], access: "grower" },
  dev: { crew: "technical", access: "manager" },
  luis: { crew: "crop-care", access: "crew" },
  priya: { crew: "technical", access: "crew" },
  ana: { crew: "harvest-a", access: "crew" },
  sam: { shift: [21, 5], access: "crew" },
};

export interface Member {
  /** A person key for the people the app knows, or the id of an invite. */
  key: string;
  name: string;
  title: string;
  crew?: CrewId;
  /** Own shift, [start, end] in whole hours on the local clock. End before start means it runs overnight. */
  shift?: [number, number];
  access: AccessRole;
  pending?: boolean;
}

export interface PendingPerson {
  id: string;
  name: string;
  title: string;
  crew?: CrewId;
  access: AccessRole;
  at: number;
}

export function seededMembers(): Member[] {
  return (Object.keys(SEED_PEOPLE) as PersonKey[]).map((k) => ({
    key: k,
    name: PEOPLE[k]?.name ?? k,
    title: PEOPLE[k]?.title ?? "",
    ...SEED_PEOPLE[k],
  }));
}

export const pendingMember = (p: PendingPerson): Member => ({ key: p.id, name: p.name, title: p.title, crew: p.crew, access: p.access, pending: true });

/** Everyone the page lists, read from the store (for lookups that run once, such as a param). */
export const allMembers = (): Member[] => [...seededMembers(), ...usePeople.getState().pending.map(pendingMember)];

/** A person by key, first name or full name, case ignored. `param` on the page may be any of these. */
export function findMember(param: string | undefined, members: Member[]): Member | undefined {
  if (!param) return undefined;
  const q = param.trim().toLowerCase();
  if (!q) return undefined;
  return members.find((m) => m.key.toLowerCase() === q || m.name.toLowerCase() === q || m.name.split(" ")[0].toLowerCase() === q);
}

export const nameOf = (key: string) => PEOPLE[key]?.name ?? key;

export function shiftOf(m: Member, crews: Crew[]): [number, number] | undefined {
  if (m.crew) return crews.find((c) => c.id === m.crew)?.shift;
  return m.shift;
}

const hourOf = (t: number) => {
  const d = new Date(t);
  return d.getHours() + d.getMinutes() / 60;
};

export function onShiftAt(shift: [number, number] | undefined, t: number): boolean {
  if (!shift) return false;
  const [s, e] = shift;
  const h = hourOf(t);
  return s < e ? h >= s && h < e : h >= s || h < e;
}

const pad = (n: number) => String(n).padStart(2, "0");

export const hhmm = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const shiftLabel = (s?: [number, number]) => (s ? `${pad(s[0])}:00 to ${pad(s[1])}:00` : "Not set");

/* ------------------------------------------------------------------ */
/* Tasks, procedures and activity for one person                       */
/* ------------------------------------------------------------------ */

const todayBounds = (now: number): [number, number] => {
  const s = dayStart(now);
  return [s, s + DAY];
};

/** Tasks not done yet, on any day. */
export const openTasksOf = (key: string, tasks: Task[]) => tasks.filter((t) => t.assignee === key && t.status !== "done");

/** Tasks still open that are due today: the count the People page shows everywhere. */
export const openTodayOf = (key: string, tasks: Task[], now: number) => todayTasksOf(key, tasks, now).filter((t) => t.status !== "done").length;

/** Tasks due today, earliest first (done ones included). */
export function todayTasksOf(key: string, tasks: Task[], now: number): Task[] {
  const [s, e] = todayBounds(now);
  return tasks.filter((t) => t.assignee === key && t.dueAt >= s && t.dueAt < e).sort((a, b) => a.dueAt - b.dueAt);
}

export const isLateTask = (t: Task, now: number) => t.status === "todo" && t.dueAt < now;

/** What the person is doing right now: their tasks in progress. */
export const doingOf = (key: string, tasks: Task[]) => tasks.filter((t) => t.assignee === key && t.status === "doing");

/** Procedures this person reviewed, most recent first. */
export const reviewedBy = (key: string): Sop[] => SOPS.filter((s) => s.reviewed?.by === key).sort((a, b) => (a.reviewed?.daysAgo ?? 0) - (b.reviewed?.daysAgo ?? 0));

export const reviewedDate = (daysAgo: number) => new Date(clockNow() - daysAgo * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** This person's recent decisions from the activity log, newest first. */
export const activityOf = (key: string, decisions: Decision[], n = 8) =>
  decisions
    .filter((d) => d.by === key)
    .sort((a, b) => b.at - a.at)
    .slice(0, n);

/** Seeded people on shift now who could take over tasks: not the person, not already out. */
export function coversFor(key: string, members: Member[], crews: Crew[], out: Record<string, OutRecord>, now: number): Member[] {
  return members.filter((m) => !m.pending && m.key !== key && !out[m.key] && onShiftAt(shiftOf(m, crews), now));
}

/* ------------------------------------------------------------------ */
/* Store: access record, invites, and who is out today                  */
/* ------------------------------------------------------------------ */

const ACCESS_KEY = "luna.people.access.v1";
const PENDING_KEY = "luna.people.pending.v1";
const OUT_KEY = "luna.people.out.v1";

export interface Move {
  taskId: string;
  title: string;
  from: PersonKey;
  to: PersonKey;
}

export interface OutRecord {
  at: number;
  moves: Move[];
}

interface Change {
  cap: CapabilityId;
  role: AccessRole;
  was: boolean;
}

export interface PeopleState {
  access: AccessMatrix;
  /** Changes to the access record this visit, newest last. */
  history: Change[];
  pending: PendingPerson[];
  /** People marked out today, by key. Cleared on the next day. */
  out: Record<string, OutRecord>;
  toggleAccess(cap: CapabilityId, role: AccessRole): void;
  undoAccess(): void;
  invite(p: Omit<PendingPerson, "id" | "at">): string;
  removeInvite(id: string): void;
  /** Moves the person's open tasks due today to `cover`. Returns how many moved. */
  markOut(key: PersonKey, cover: PersonKey): number;
  /** Moves back the tasks that are still with the cover person, and clears the out flag. */
  putBack(key: PersonKey): void;
  /** Clears everyone's out flag (the start of a new day). The tasks are put back by the ops reset. */
  reset(): void;
}

const storage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

function read<T>(key: string): T | undefined {
  try {
    const raw = storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown | null) {
  try {
    if (value === null) storage()?.removeItem(key);
    else storage()?.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: kept for this visit only */
  }
}

const dayKey = (t = clockNow()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const ROLE_IDS = ACCESS_ROLES.map((r) => r.id);
const CAP_IDS = CAPABILITIES.map((c) => c.id);

function loadAccess(): AccessMatrix {
  const saved = read<Partial<Record<CapabilityId, Partial<Record<AccessRole, boolean>>>>>(ACCESS_KEY);
  const out = {} as AccessMatrix;
  for (const cap of CAP_IDS) {
    const row = { ...DEFAULT_ACCESS[cap] };
    for (const role of ROLE_IDS) {
      const v = saved?.[cap]?.[role];
      if (typeof v === "boolean") row[role] = v;
    }
    out[cap] = row;
  }
  return out;
}

function loadPending(): PendingPerson[] {
  const saved = read<PendingPerson[]>(PENDING_KEY);
  if (!Array.isArray(saved)) return [];
  return saved.filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && ROLE_IDS.includes(p.access));
}

function loadOut(): Record<string, OutRecord> {
  const saved = read<{ day: string; out: Record<string, OutRecord> }>(OUT_KEY);
  if (!saved || saved.day !== dayKey() || typeof saved.out !== "object" || saved.out === null) return {};
  return saved.out;
}

const saveAccess = (access: AccessMatrix) => write(ACCESS_KEY, access);
const savePending = (pending: PendingPerson[]) => write(PENDING_KEY, pending.length ? pending : null);
const saveOut = (out: Record<string, OutRecord>) => write(OUT_KEY, Object.keys(out).length ? { day: dayKey(), out } : null);

export const usePeople = create<PeopleState>()((set, get) => ({
  access: loadAccess(),
  history: [],
  pending: loadPending(),
  out: loadOut(),

  toggleAccess(cap, role) {
    const was = get().access[cap][role];
    const access = { ...get().access, [cap]: { ...get().access[cap], [role]: !was } };
    set({ access, history: [...get().history, { cap, role, was }] });
    saveAccess(access);
  },

  undoAccess() {
    const h = get().history;
    const last = h[h.length - 1];
    if (!last) return;
    const access = { ...get().access, [last.cap]: { ...get().access[last.cap], [last.role]: last.was } };
    set({ access, history: h.slice(0, -1) });
    saveAccess(access);
  },

  invite(p) {
    const id = `invite-${clockNow().toString(36)}-${get().pending.length}`;
    const next: PendingPerson = { ...p, id, name: p.name.trim(), title: p.title.trim(), at: clockNow() };
    const pending = [...get().pending, next];
    set({ pending });
    savePending(pending);
    return id;
  },

  removeInvite(id) {
    const pending = get().pending.filter((p) => p.id !== id);
    set({ pending });
    savePending(pending);
  },

  markOut(key, cover) {
    const now = clockNow();
    const [s, e] = todayBounds(now);
    const moves: Move[] = useOps
      .getState()
      .tasks.filter((t) => t.assignee === key && t.status !== "done" && t.dueAt >= s && t.dueAt < e)
      .map((t) => ({ taskId: t.id, title: t.title, from: key, to: cover }));
    for (const m of moves) useOps.getState().updateTask(m.taskId, { assignee: cover });
    ops().log(`Marked ${nameOf(key)} out today. ${moves.length} open ${moves.length === 1 ? "task" : "tasks"} moved to ${nameOf(cover)}.`);
    const out = { ...get().out, [key]: { at: now, moves } };
    set({ out });
    saveOut(out);
    return moves.length;
  },

  putBack(key) {
    const rec = get().out[key];
    if (!rec) return;
    let n = 0;
    for (const m of rec.moves) {
      const t = useOps.getState().tasks.find((x) => x.id === m.taskId);
      if (t && t.assignee === m.to && t.status !== "done") {
        useOps.getState().updateTask(m.taskId, { assignee: m.from });
        n++;
      }
    }
    ops().log(`Put ${nameOf(key)} back on today's tasks. ${n} moved back.`);
    const { [key]: _gone, ...rest } = get().out;
    set({ out: rest });
    saveOut(rest);
  },

  reset() {
    saveOut({});
    set({ out: {} });
  },
}));
