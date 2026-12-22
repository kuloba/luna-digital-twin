import { ZONES } from "@/sim/layout";
import type { Decision, Task, TaskStatus } from "@/studio/ops";
import { KIND_LABEL, dayStart, personName } from "./tasks";

/**
 * Helpers for the Settings page: the keyboard list (taken from the real key handlers in
 * src/App.tsx, src/hud/*.tsx), today's export rows, and counts of what this device has changed.
 */

/* ------------------------------------------------------------------ */
/* Keyboard                                                            */
/* ------------------------------------------------------------------ */

export interface Shortcut {
  /** Each key is one keycap; "⇧" and "⌘" are modifiers written in front. */
  keys: string[];
  label: string;
  /** A line of small print under the label. */
  note?: string;
}

export interface ShortcutGroup {
  title: string;
  rows: Shortcut[];
}

const zoneKeys: Shortcut = {
  keys: ["1–9"],
  label: "Fly to a place",
  note: ZONES.filter((z) => z.hotkey).map((z) => `${z.hotkey} ${z.short}`).join(" · "),
};

/** Every shortcut the app answers to, grouped. Checked against the handlers in App.tsx, Tour.tsx, dock.tsx, TimeScrubber.tsx and ViewTriggers.tsx. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Move around",
    rows: [
      zoneKeys,
      { keys: ["0"], label: "Whole campus" },
      { keys: ["+", "−"], label: "Zoom in and out" },
      { keys: ["R"], label: "Rotate the view (⇧ turns the other way)" },
      { keys: ["P"], label: "Plan view or 3D" },
      { keys: ["↑", "↓"], label: "In a side view, slice further in or back out" },
      { keys: ["←", "→"], label: "In a side view, move across" },
      { keys: ["Z"], label: "Full screen" },
      { keys: ["E"], label: "Today view, or back to the campus from it" },
      { keys: ["Esc"], label: "Close what is open, then deselect, then back to the campus" },
    ],
  },
  {
    title: "Find and ask",
    rows: [
      { keys: ["⌘", "K"], label: "Search anything" },
      { keys: ["/", "A"], label: "Ask Luna" },
      { keys: ["[", "]"], label: "Previous or next tool in the dock" },
    ],
  },
  {
    title: "Layers",
    rows: [
      { keys: ["L"], label: "Labels on or off" },
      { keys: ["B"], label: "Only the plants: glasshouse and tower hardware on or off" },
      { keys: ["H"], label: "Climate heat map: step through its metrics" },
      { keys: ["V"], label: "Crop vision, then the next lens" },
      { keys: ["F"], label: "Material flows" },
      { keys: ["T"], label: "Batch trace" },
      { keys: ["G"], label: "Ghost everything but the selection" },
      { keys: ["I"], label: "Isolate the selection" },
      { keys: ["X"], label: "Hide the selection" },
    ],
  },
  {
    title: "Look and time",
    rows: [
      { keys: ["D"], label: "Light or dark" },
      { keys: ["⇧", "1–9"], label: "Jump to a saved view" },
      { keys: ["←", "→"], label: "Time bar: an hour back or forward (⇧ for a day)" },
      { keys: ["Home"], label: "Time bar: back to now" },
      { keys: ["Page Up", "Page Down"], label: "Time bar: previous or next event" },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

const STATUS_LABEL: Record<TaskStatus, string> = { todo: "To do", doing: "In progress", done: "Done" };

/** Local date and time as "2026-12-21 14:05". */
export function stamp(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The day that starts at dayStart(now) and runs 24 hours on the demo clock. */
export function todayRange(now: number): [number, number] {
  const from = dayStart(now);
  return [from, from + 24 * 60 * 60_000];
}

export interface Table {
  columns: string[];
  rows: (string | number)[][];
}

/** Tasks due today, earliest first. Same columns for CSV and JSON. */
export function taskTable(tasks: Task[], now: number): Table {
  const [from, to] = todayRange(now);
  const today = tasks.filter((t) => t.dueAt >= from && t.dueAt < to).sort((a, b) => a.dueAt - b.dueAt);
  return {
    columns: ["Task", "Type", "Status", "Due", "Done", "Place", "Batch", "Person", "Crew", "Minutes", "Note"],
    rows: today.map((t) => [
      t.title,
      KIND_LABEL[t.kind] ?? t.kind,
      STATUS_LABEL[t.status],
      stamp(t.dueAt),
      t.doneAt ? stamp(t.doneAt) : "",
      t.target ?? "",
      t.batchId ?? "",
      personName(t.assignee),
      t.crew ?? "",
      t.estMin,
      t.note ?? "",
    ]),
  };
}

/** Decision log lines from today, oldest first. */
export function logTable(decisions: Decision[], now: number): Table {
  const [from, to] = todayRange(now);
  const today = decisions.filter((d) => d.at >= from && d.at < to).sort((a, b) => a.at - b.at);
  return {
    columns: ["Time", "Person", "Entry", "Place"],
    rows: today.map((d) => [stamp(d.at), personName(d.by), d.text, d.target ?? ""]),
  };
}

/** CSV text (with a BOM so Excel reads the accents). */
export function toCsv(t: Table): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [t.columns, ...t.rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}

/** JSON text: an array of objects keyed by the column names. */
export function toJson(t: Table): string {
  return JSON.stringify(
    t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]]))),
    null,
    2,
  );
}

/* ------------------------------------------------------------------ */
/* What this device has changed                                        */
/* ------------------------------------------------------------------ */

/** The saved overlay the operations store writes for changes made today (src/studio/ops.ts). */
const OPS_KEY = "luna.ops.v1";
const OVERLAY_COLLECTIONS = ["tasks", "workOrders", "treatments", "scouting", "crews", "sopRuns", "decisions"] as const;

export interface Changes {
  tasks: number;
  /** Work orders, treatments, scouting, crew changes and procedure runs. */
  other: number;
  log: number;
  drafts: number;
  notes: number;
}

/** The store's own day key: local date without padding, as ops.ts writes it. */
const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/**
 * How much of today's operations work this device holds, counted from the saved overlay: the
 * items added, edited or removed against the day's first state. Anything from another day is
 * ignored, the same as the store does when it loads.
 */
export function savedOpsChanges(now: number): Pick<Changes, "tasks" | "other" | "log"> {
  const none = { tasks: 0, other: 0, log: 0 };
  try {
    const raw = globalThis.localStorage?.getItem(OPS_KEY);
    if (!raw) return none;
    const o = JSON.parse(raw) as Record<string, { set?: unknown[]; del?: unknown[] } | number | string>;
    if (o.v !== 1 || o.day !== dayKey(now)) return none;
    const n = (c: string) => {
      const part = o[c] as { set?: unknown[]; del?: unknown[] } | undefined;
      return (part?.set?.length ?? 0) + (part?.del?.length ?? 0);
    };
    return {
      tasks: n("tasks"),
      other: OVERLAY_COLLECTIONS.filter((c) => c !== "tasks" && c !== "decisions").reduce((sum, c) => sum + n(c), 0),
      log: n("decisions"),
    };
  } catch {
    return none;
  }
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
