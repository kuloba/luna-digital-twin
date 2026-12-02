import { AnimatePresence, motion } from "motion/react";
import { Pin as PinIcon } from "lucide-react";
import type { DragEvent } from "react";
import { cn } from "@/lib/format";
import { twin, useTwin, type Pin } from "@/sim/store";
import type { MetricKey } from "@/sim/types";

/**
 * Pinning: drag any reading out of a table or tile and drop it on the twin,
 * and it becomes a live card floating over the thing it measures. On touch
 * screens (no drag) the pin button does the same.
 */

const MIME = "application/x-luna-pin";

export function pinLabel(assetId: string, key: MetricKey) {
  const m = twin().sim.assets[assetId]?.metrics[key];
  return `${assetId} · ${m?.label ?? key}`;
}

export function pinDrag(assetId: string, key: MetricKey) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      const label = pinLabel(assetId, key);
      e.dataTransfer.setData(MIME, JSON.stringify({ assetId, key }));
      e.dataTransfer.setData("text/plain", label);
      e.dataTransfer.effectAllowed = "copy";
      twin().setDragPin({ assetId, key, label });
    },
    onDragEnd: () => twin().setDragPin(undefined),
    title: "Drag onto the twin to pin it",
  };
}

/** Handlers for the canvas: accept a dragged reading and pin it. */
export const pinDrop = {
  onDragOver: (e: DragEvent) => {
    if (!e.dataTransfer.types.includes(MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  },
  onDrop: (e: DragEvent) => {
    const raw = e.dataTransfer.getData(MIME);
    if (!raw) return;
    e.preventDefault();
    try {
      const p = JSON.parse(raw) as Pin;
      if (twin().sim.assets[p.assetId]?.metrics[p.key]) twin().pin(p);
    } catch {
      /* not ours */
    }
    twin().setDragPin(undefined);
  },
};

export function PinButton({ assetId, metricKey, className }: { assetId: string; metricKey: MetricKey; className?: string }) {
  const pinned = useTwin((s) => s.pins.some((p) => p.assetId === assetId && p.key === metricKey));
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        const st = twin();
        if (pinned) st.unpin({ assetId, key: metricKey });
        else st.pin({ assetId, key: metricKey });
      }}
      title={pinned ? "Unpin from the twin" : "Pin onto the twin"}
      aria-label={pinned ? "Unpin from the twin" : "Pin onto the twin"}
      aria-pressed={pinned}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-[6px] transition",
        pinned ? "bg-select text-white" : "text-faint opacity-0 group-hover:opacity-100 hover:bg-panel-4 hover:text-ink focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
        className,
      )}
    >
      <PinIcon className="size-3" />
    </button>
  );
}

/** While a reading is being dragged, the twin outlines itself and says what will happen. */
export function PinDropHint() {
  const drag = useTwin((s) => s.dragPin);
  return (
    <AnimatePresence>
      {drag ? (
        <motion.div
          key="hint"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="pointer-events-none absolute inset-3 z-[6] rounded-[20px] border-2 border-dashed border-select/70 bg-select/[0.04]"
        >
          <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-select px-3.5 py-2 text-[12.5px] font-medium text-white shadow-[0_8px_24px_-8px_rgb(37_99_235/0.6)]">
            <PinIcon className="size-3.5" />
            Drop to pin <span className="font-mono text-[11.5px]">{drag.label}</span> over the twin
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
