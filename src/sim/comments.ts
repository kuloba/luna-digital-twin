import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import type { Role } from "./store";

/**
 * Team notes: short comments people leave on anything in the twin (a row, a
 * tank, a robot, a room) for the rest of the crew. The seeded notes stand in
 * for the team; the viewer's own notes are kept in this browser.
 */

export interface Person {
  key: string;
  name: string;
  title: string;
  /** Avatar gradient and ink. */
  tint: [string, string, string];
}

export const PEOPLE: Record<string, Person> = {
  maya: { key: "maya", name: "Adam Greenberg", title: "Head Grower", tint: ["#fde2b5", "#f6b85a", "#6b3e00"] },
  dev: { key: "dev", name: "Dev Okafor", title: "Facility Manager", tint: ["#d4e4fb", "#8fb0ef", "#1d3f8a"] },
  luis: { key: "luis", name: "Luis Ortega", title: "IPM Scout", tint: ["#dcf1d6", "#8fcf86", "#1f5b1a"] },
  priya: { key: "priya", name: "Priya Raman", title: "Fertigation Tech", tint: ["#efe0fb", "#c29bef", "#4b2382"] },
  sam: { key: "sam", name: "Sam Whitaker", title: "Night Shift Lead", tint: ["#dfe5ec", "#9fb0c4", "#24364d"] },
  ana: { key: "ana", name: "Ana Ruiz", title: "Harvest Lead", tint: ["#fde0dc", "#f19a8d", "#7a2318"] },
};

export const ME_BY_ROLE: Record<Role, string> = { GROWER: "maya", MANAGER: "dev" };

export interface TeamComment {
  id: string;
  author: string;
  at: number;
  /** Asset, row or zone id the note is pinned to. */
  target: string;
  text: string;
  /** The plant the note was left on, so it can sit at that spot in 3D. */
  spot?: string;
  resolved?: boolean;
  /** Left by the viewer in this browser (kept in localStorage). */
  own?: boolean;
}

const MIN = 60_000;
function seed(): TeamComment[] {
  const now = clockNow();
  const c = (id: string, author: string, ago: number, target: string, text: string, spot?: string): TeamComment => ({ id, author, at: now - ago * MIN, target, text, spot });
  return [
    c("s1", "sam", 7 * 60 + 40, "HVAC-V2", "Fan coil 2 was short-cycling around 03:00. Reset it and logged a work order. If [[V2]] drifts warm again it is probably the same unit."),
    c("s2", "maya", 3 * 60 + 5, "G3", "Cucumbers here are sizing faster than plan. Pull the next pick forward a day if the camera agrees.", "G3-R06-P09"),
    c("s3", "priya", 110, "TANK-B", "Stock B delivery is confirmed for tomorrow 07:00. Enough for about two days at current dosing, so no need to cut EC."),
    c("s4", "dev", 55, "AMR-08", "Battery pack swap is booked for Friday. Keep it on short missions until then."),
    c("s5", "luis", 38, "G2-R04", "Checked the camera's pest flag by hand: whitefly on the yellow cards around P11 to P14. Released Encarsia this morning, recount on Thursday.", "G2-R04-P13"),
    c("s6", "ana", 26, "TRK-2", "Loading the 14:00 order now. Pallet 6 is 40 kg short on trusses, topping it up from [[CR-2]]."),
    c("s7", "maya", 21, "G2-R04", "Thanks Luis. Hold the deleafing on this row until the recount."),
  ];
}

const KEY = "luna.team-notes.v1";
interface Saved {
  own: TeamComment[];
  resolved: string[];
  seenAt: number;
  /** 3D note cards the viewer pinned open ("open") or closed to their avatar pin ("closed"). */
  cards?: Record<string, "open" | "closed">;
}
function load(): Saved | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : undefined;
  } catch {
    return undefined;
  }
}
function save(s: { comments: TeamComment[]; seenAt: number; cards: Record<string, "open" | "closed"> }) {
  try {
    const data: Saved = { own: s.comments.filter((c) => c.own), resolved: s.comments.filter((c) => c.resolved).map((c) => c.id), seenAt: s.seenAt, cards: s.cards };
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* private mode: notes last for the session */
  }
}

interface CommentsState {
  comments: TeamComment[];
  /** Notes newer than this are unread. */
  seenAt: number;
  /** Bumped to ask the inspector's composer to take focus. */
  composeTick: number;
  /** Asks the note's thread to scroll it into view and flash it. */
  flash?: { id: string; n: number };
  /**
   * 3D note cards pinned open or closed by the viewer, keyed by thread root
   * and its last note, so a new reply puts the card back to its default.
   */
  cards: Record<string, "open" | "closed">;
  setCard(key: string, state: "open" | "closed"): void;
  add(target: string, author: string, text: string, spot?: string): void;
  reveal(id: string): void;
  toggleResolved(id: string): void;
  remove(id: string): void;
  markSeen(): void;
  compose(): void;
}

function initial(): Pick<CommentsState, "comments" | "seenAt" | "cards"> {
  const saved = load();
  const resolved = new Set(saved?.resolved ?? []);
  const comments = [...seed(), ...(saved?.own ?? [])].map((c) => (resolved.has(c.id) ? { ...c, resolved: true } : c)).sort((a, b) => a.at - b.at);
  // First visit: the last hour of team notes shows as new.
  return { comments, seenAt: saved?.seenAt ?? clockNow() - 60 * MIN, cards: saved?.cards ?? {} };
}

export const useComments = create<CommentsState>((set, get) => ({
  ...initial(),
  composeTick: 0,
  add(target, author, text, spot) {
    const clean = text.trim();
    if (!clean) return;
    const c: TeamComment = { id: `c${Date.now().toString(36)}`, author, at: clockNow(), target, text: clean, own: true, ...(spot ? { spot } : {}) };
    set({ comments: [...get().comments, c], seenAt: Math.max(get().seenAt, c.at) });
    save(get());
  },
  toggleResolved(id) {
    set({ comments: get().comments.map((c) => (c.id === id ? { ...c, resolved: !c.resolved } : c)) });
    save(get());
  },
  remove(id) {
    set({ comments: get().comments.filter((c) => c.id !== id || !c.own) });
    save(get());
  },
  markSeen() {
    set({ seenAt: clockNow() });
    save(get());
  },
  compose() {
    set({ composeTick: get().composeTick + 1 });
  },
  setCard(key, state) {
    set({ cards: { ...get().cards, [key]: state } });
    save(get());
  },
  reveal(id) {
    set({ flash: { id, n: (get().flash?.n ?? 0) + 1 } });
  },
}));

/** Bare ids typed in a note (G2-R04, TANK-B, V2) become chips. */
export function linkIds(text: string, known: (id: string) => boolean) {
  return text.replace(/(\[\[[^\]]+\]\])|\b([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)\b/g, (m, chip: string | undefined, id: string | undefined) => (chip ? chip : id && known(id) ? `[[${id}]]` : m));
}
