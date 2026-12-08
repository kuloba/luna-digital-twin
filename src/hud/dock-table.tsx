import { ArrowDown, ArrowUp } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import type { DockTone } from "./dock-kit";

/**
 * The dock looks' table: Classic's scannability (one row per thing, aligned
 * columns, real values, a status column, sort by any column) in the look's
 * own surfaces and numerals. The dock is wide and short, so when the width
 * allows it the rows flow into side-by-side parts (like newspaper columns),
 * each with its own header, instead of a few columns stretched across 1,600px
 * or a list that has to scroll.
 */

export interface DockCol<T> {
  key: string;
  label: ReactNode;
  /** CSS grid track, e.g. "64px" or "minmax(120px,1.4fr)". */
  w: string;
  align?: "left" | "right";
  /** Value to sort by; columns without one aren't sortable. */
  sort?: (r: T) => number | string;
  cell: (r: T) => ReactNode;
  /** Optional title on the header (what the column means, its unit). */
  hint?: string;
  /** The column the open overlay is about: its header stands out. */
  hot?: boolean;
}

export const TONE_RANK: Record<DockTone, number> = { crit: 0, warn: 1, info: 2, ok: 3, idle: 4 };

export function DockTable<T>({
  rows,
  cols,
  rowId,
  rowTone,
  defaultSort,
  minPart = 560,
  maxParts = 2,
  rowMax = 40,
  className,
}: {
  rows: T[];
  cols: DockCol<T>[];
  /** The asset a row flies to and lights. */
  rowId: (r: T) => string;
  rowTone?: (r: T) => DockTone;
  defaultSort?: { key: string; dir: 1 | -1 };
  /** Narrowest a part may get before the rows stop splitting. */
  minPart?: number;
  maxParts?: number;
  /** Tallest a row may grow when there are few of them. */
  rowMax?: number;
  className?: string;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | undefined>(defaultSort);
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sorted = useMemo(() => {
    const col = sort && cols.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const f = col.sort;
    return rows
      .map((r, i) => ({ r, i, v: f(r) }))
      .sort((a, b) => {
        const d = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), undefined, { numeric: true });
        return d * sort!.dir || a.i - b.i;
      })
      .map((x) => x.r);
  }, [rows, cols, sort]);

  // Split into parts only when each part keeps at least two rows and its minimum width.
  const parts = Math.max(1, Math.min(maxParts, Math.floor((w + 10) / (minPart + 10)) || 1, Math.ceil(sorted.length / 2)));
  const per = Math.ceil(sorted.length / parts);
  const chunks = Array.from({ length: parts }, (_, i) => sorted.slice(i * per, (i + 1) * per));
  const template = cols.map((c) => c.w).join(" ");

  const onHead = (c: DockCol<T>) => {
    if (!c.sort) return;
    setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }));
  };

  return (
    <div ref={ref} className={cn("flex min-h-0 min-w-0 flex-1 gap-2.5", className)}>
      {chunks.map((chunk, pi) => (
        <div key={pi} data-dock-group data-dock-table className="scroll-thin flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          <div data-dock-thead className="sticky top-0 z-[1] grid shrink-0 items-center gap-x-3 px-3.5 pt-2 pb-1" style={{ gridTemplateColumns: template }}>
            {cols.map((c) => {
              const on = sort?.key === c.key;
              const Arrow = sort?.dir === -1 ? ArrowDown : ArrowUp;
              return (
                <button
                  key={c.key}
                  type="button"
                  disabled={!c.sort}
                  onClick={() => onHead(c)}
                  title={c.hint ?? (c.sort ? "Sort" : undefined)}
                  className={cn(
                    "flex min-w-0 items-center gap-1 text-[10.5px] leading-none whitespace-nowrap",
                    c.align === "right" && "justify-end",
                    c.hot ? "font-medium text-ink" : on ? "text-ink-2" : "text-faint",
                    c.sort ? "cursor-pointer hover:text-ink-2" : "cursor-default",
                  )}
                >
                  <span className="truncate">{c.label}</span>
                  {on ? <Arrow className="size-[10px] shrink-0" strokeWidth={2.2} /> : null}
                </button>
              );
            })}
          </div>
          <div className="flex min-h-0 flex-1 flex-col px-1.5 pb-1.5">
            {chunk.map((r) => (
              <TableRow key={rowId(r)} id={rowId(r)} tone={rowTone?.(r)} template={template} max={rowMax}>
                {cols.map((c) => (
                  <span key={c.key} className={cn("flex min-w-0 items-center", c.align === "right" && "justify-end text-right")}>
                    {c.cell(r)}
                  </span>
                ))}
              </TableRow>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TableRow({ id, tone, template, max, children }: { id: string; tone?: DockTone; template: string; max: number; children: ReactNode }) {
  const selected = useTwin((s) => s.selectedId === id);
  const hovered = useTwin((s) => s.hoveredId === id);
  return (
    <div
      role="button"
      tabIndex={0}
      data-dock-row
      data-on={selected || undefined}
      data-hot={hovered || undefined}
      data-tone={tone === "warn" || tone === "crit" ? tone : undefined}
      onClick={() => twin().select(id, { fly: true })}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          twin().select(id, { fly: true });
        }
      }}
      onMouseEnter={() => twin().hover(id)}
      onMouseLeave={() => twin().hover(undefined)}
      className="grid min-h-[26px] flex-1 cursor-pointer items-center gap-x-3 rounded-[8px] px-2 text-[12px] text-ink-2 outline-none"
      style={{ gridTemplateColumns: template, maxHeight: max }}
    >
      {children}
    </div>
  );
}
