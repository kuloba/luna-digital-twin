import { AnimatePresence, motion } from "motion/react";
import { Box, CornerDownLeft, Layers, MapPin, Play, Sprout } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { cropColor, statusColor } from "@/lib/theme";
import { ZONES } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { STAGES } from "@/sim/types";
import { PRESETS } from "@/sim/luna";
import { openLunaPanel } from "./dock";
import { askLuna } from "./luna-chat";
import { Kbd, LunaMark } from "./ui";

/**
 * ⌘K: the one place to type. It finds things (batch IDs, towers, rows,
 * sensors, robots, zones, layers) and it asks Luna. A query that reads like
 * a question puts "Ask Luna" first; anything else lists matches first.
 * Luna's answer opens in the side panel, where the conversation continues.
 */

let seed = "";
/** Open the box, optionally with text already in it (the hero's suggestions). */
export function openAsk(q = "") {
  seed = q;
  twin().setSearchOpen(true);
}

const QUESTION = /^(what|why|how|when|where|which|who|is|are|can|could|should|will|would|do|does|did|show|tell|explain|give|list|compare)\b|\?\s*$/i;
/** True when the text reads like a question for Luna rather than an ID to find. */
export function isQuestion(q: string) {
  const t = q.trim();
  return QUESTION.test(t) || t.split(/\s+/).length >= 4;
}

function ask(q: string) {
  openLunaPanel();
  askLuna(q);
}

const GROUPS = ["Luna", "Batches", "Assets", "Zones", "Actions"] as const;

interface Item {
  key: string;
  group: (typeof GROUPS)[number];
  title: string;
  sub: string;
  icon: ReactNode;
  run: () => void;
  score: number;
}

export function CommandSearch() {
  const open = useTwin((s) => s.searchOpen);
  const setOpen = useTwin((s) => s.setSearchOpen);
  return (
    <AnimatePresence>
      {open ? (
        <motion.div key="search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="pointer-events-auto fixed inset-0 z-50 bg-[#0f1b2a]/12 backdrop-blur-[2px]" onMouseDown={() => setOpen(false)}>
          <motion.div initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }} transition={{ duration: 0.16 }} data-ask-palette className="mx-auto mt-[84px] w-[min(640px,92vw)] overflow-hidden panel" onMouseDown={(e) => e.stopPropagation()}>
            <Palette onClose={() => setOpen(false)} />
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(() => {
    const v = seed;
    seed = "";
    return v;
  });
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const items = useMemo(() => search(q, onClose), [q, onClose]);
  useEffect(() => setCursor(0), [q]);
  const ordered = GROUPS.flatMap((g) => items.filter((i) => i.group === g));
  let flat = 0;
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setCursor((c) => Math.min(ordered.length - 1, c + 1));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setCursor((c) => Math.max(0, c - 1));
        } else if (e.key === "Enter") {
          e.preventDefault();
          ordered[cursor]?.run();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-luna-soft ring-1 ring-luna-line ring-inset">
          <LunaMark className="h-[10px] w-[12px]" />
        </span>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask Luna, or find a batch, tower, row, sensor…" aria-label="Ask Luna or find" data-ask-input className="h-13 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint" />
        <Kbd>Esc</Kbd>
      </div>
      <div className="scroll-thin max-h-[420px] overflow-y-auto p-1.5">
                {GROUPS.map((g) => {
          const list = items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <div key={g} className="pb-1">
              <div className="px-2.5 pt-2 pb-1 text-[10px] font-medium tracking-[0.08em] text-faint uppercase">{g}</div>
              {list.map((it) => {
                const idx = flat++;
                return (
                  <button
                    key={it.key}
                    type="button"
                    onMouseEnter={() => setCursor(idx)}
                    onClick={it.run}
                    className={cn("flex w-full items-center gap-3 rounded-[7px] px-2.5 py-2 text-left", idx === cursor ? "bg-panel-3" : "")}
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-panel-2 text-ink-2 ring-1 ring-line ring-inset">{it.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-ink">{it.title}</span>
                      <span className="block truncate text-[11px] text-muted">{it.sub}</span>
                    </span>
                    {idx === cursor ? <CornerDownLeft className="size-3.5 text-faint" /> : null}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3 border-t border-line bg-panel-2 px-4 py-2 text-[10.5px] text-faint">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> {ordered[cursor]?.group === "Luna" ? "ask" : "open"}
        </span>
        <span className="ml-auto">Questions go to Luna · names fly the camera there</span>
      </div>
    </div>
  );
}

const KIND_WORDS: Record<string, string> = {
  TOWER: "grow tower vertical",
  ROW: "row glasshouse crop vision camera tomato",
  AMR: "robot amr fleet",
  TANK: "tank fertigation level",
  CAMERA: "camera rail vision",
  EDGE: "edge node inference bandwidth",
  QA: "quality qa grader",
  COLD_ROOM: "cold room storage",
  TRUCK: "truck reefer dispatch",
  HVAC: "hvac climate cooling",
  DOSING: "dosing nutrient ec ph",
  ROOM: "room climate vpd",
  COMPARTMENT: "compartment glasshouse tomato climate",
};

function score(q: string, id: string, text: string) {
  const ql = q.toLowerCase();
  const il = id.toLowerCase();
  if (il === ql) return 100;
  if (il.startsWith(ql)) return 80;
  if (il.includes(ql)) return 60;
  const tl = text.toLowerCase();
  if (tl.includes(ql)) return 40;
  const words = ql.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => tl.includes(w) || il.includes(w))) return 30;
  return 0;
}

function search(q: string, close: () => void): Item[] {
  const st = twin();
  const s = st.sim;
  const out: Item[] = [];
  const query = q.trim();
  const go = (fn: () => void) => () => {
    fn();
    close();
  };
  if (!query) {
    for (const p of PRESETS.slice(0, 3)) out.push({ key: `ask-${p.title}`, group: "Luna", title: p.prompt, sub: "Ask Luna", icon: <LunaMark className="h-[9px] w-[11px]" />, run: go(() => ask(p.prompt)), score: 1 });
    for (const id of ["LET-1124", "TOM-1092"]) {
      const b = s.batches[id];
      out.push({ key: id, group: "Batches", title: `${b.id} · ${b.cropName} ${b.variety}`, sub: STAGES.find((x) => x.key === b.stage)!.label, icon: <Sprout className="size-3.5" style={{ color: cropColor[b.cropType].leaf }} />, run: go(() => st.selectBatch(id, { trace: true, fly: true })), score: 1 });
    }
    for (const id of ["V2", "G2-R04", "EDGE-01", "TANK-B", "AMR-08"]) {
      const a = s.assets[id];
      out.push({ key: id, group: "Assets", title: `${a.id} · ${a.name}`, sub: a.activity, icon: <Box className="size-3.5" style={{ color: statusColor[a.status] }} />, run: go(() => st.select(id, { fly: true })), score: 1 });
    }
    out.push({ key: "tour", group: "Actions", title: "Start the guided demo", sub: "Thirteen steps through the twin", icon: <Play className="size-3.5" />, run: go(() => st.setTour({ active: true, step: 0 })), score: 1 });
    out.push({ key: "heat", group: "Actions", title: "Show VPD heat map", sub: "Layer", icon: <Layers className="size-3.5" />, run: go(() => st.setLayer("heat", "vpd")), score: 1 });
    return out;
  }
  for (const b of Object.values(s.batches)) {
    const sc = score(query, b.id, `${b.cropName} ${b.variety} ${b.stage} ${b.order?.customer ?? ""} ${b.order?.id ?? ""}`);
    if (sc) out.push({ key: b.id, group: "Batches", title: `${b.id} · ${b.cropName} ${b.variety}`, sub: `${STAGES.find((x) => x.key === b.stage)!.label}${b.order ? ` · ${b.order.customer}` : ""}`, icon: <Sprout className="size-3.5" style={{ color: cropColor[b.cropType].leaf }} />, run: go(() => st.selectBatch(b.id, { trace: true, fly: true })), score: sc + 5 });
  }
  for (const a of Object.values(s.assets)) {
    const sc = score(query, a.id, `${a.name} ${a.activity} ${KIND_WORDS[a.kind] ?? a.kind.toLowerCase()} ${a.batchId ?? ""}`);
    if (sc) out.push({ key: a.id, group: "Assets", title: `${a.id} · ${a.name}`, sub: a.activity, icon: <Box className="size-3.5" style={{ color: statusColor[a.status] }} />, run: go(() => st.select(a.id, { fly: true })), score: sc });
  }
  const plant = query.toUpperCase().match(/^(G[1-3]-R\d{2})-P\d{2}$/);
  if (plant) {
    const comp = s.cv[plant[1].slice(0, 2)];
    if (comp?.plants[query.toUpperCase()]) out.push({ key: query, group: "Assets", title: `${query.toUpperCase()} · plant`, sub: "Computer-vision plant record", icon: <Sprout className="size-3.5" />, run: go(() => (st.selectPlant(query.toUpperCase(), plant[1]), st.flyToAsset(plant[1]))), score: 99 });
  }
  for (const z of ZONES) {
    const sc = score(query, z.short, `${z.name} ${z.id}`);
    if (sc) out.push({ key: z.id, group: "Zones", title: z.short, sub: z.name, icon: <MapPin className="size-3.5" />, run: go(() => st.flyToZone(z.id)), score: sc });
  }
  const sorted = out.sort((x, y) => y.score - x.score);
  const capped: Item[] = [];
  const counts: Record<string, number> = {};
  for (const it of sorted) {
    counts[it.group] = (counts[it.group] ?? 0) + 1;
    if (counts[it.group] <= (it.group === "Assets" ? 7 : 4)) capped.push(it);
  }
  const askItem: Item = { key: "ask", group: "Luna", title: `Ask Luna: “${query}”`, sub: "Answers from the live twin, in the side panel", icon: <LunaMark className="h-[9px] w-[11px]" />, run: go(() => ask(query)), score: 0 };
  // A question goes to Luna first; an ID or a name finds things first and Luna waits at the bottom.
  if (isQuestion(query) || !capped.length) return [askItem, ...capped];
  return [...capped, { ...askItem, group: "Actions" }];
}
