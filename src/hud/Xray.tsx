import { AnimatePresence, motion } from "motion/react";
import { Box, EyeOff, Layers, LocateFixed, Undo2 } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { useXray, XRAY_KEY, XRAY_LABEL, xrayTarget, type XrayMode } from "@/sim/xray";

/** Frame the target close up: the object, else the place. */
function focusTarget() {
  const t = xrayTarget();
  if (!t) return;
  if (t.kind === "asset") twin().flyToAsset(t.id);
  else twin().flyToZone(t.id as never);
}

/** Re-render when the selection or place changes, so the target's name is current. */
function useTargetKey() {
  useTwin((s) => s.selectedId);
  useTwin((s) => s.focus);
  useTwin((s) => s.exec);
}

/**
 * The selection's view tools at the foot of the inspector: Isolate as the
 * main action, then Focus, Ghost and Hide. Each is a toggle, and the one that
 * is on shows tinted, so the panel always says how the twin is drawn.
 */
export function XrayBar({ className }: { className?: string }) {
  useTargetKey();
  const mode = useXray((s) => s.mode);
  const toggle = useXray((s) => s.toggle);
  const iso = mode === "isolate";
  return (
    <div data-xray-bar className={cn("sticky bottom-0 z-10 flex flex-col gap-1.5 border-t border-line bg-panel/95 px-4 pt-3 pb-3.5 backdrop-blur", className)}>
      <button
        type="button"
        onClick={() => toggle("isolate")}
        title={iso ? "Bring everything back (I or Esc)" : "Show only this (I)"}
        className={cn(
          "flex h-9 items-center justify-center gap-2 rounded-[var(--radius-control,8px)] text-[13px] font-medium transition-[filter,background-color] pointer-coarse:h-11",
          iso ? "bg-select-soft text-select-ink ring-1 ring-select-line ring-inset" : "bg-solid text-on-solid hover:brightness-110 active:brightness-95",
        )}
      >
        {iso ? <Undo2 className="size-4" /> : <Box className="size-4" />}
        {iso ? "Show everything" : "Isolate"}
      </button>
      <div className="grid grid-cols-3 gap-1.5">
        <Tool label="Focus" tip="Frame it close up" onClick={focusTarget}>
          <LocateFixed className="size-3.5" />
        </Tool>
        <Tool label="Ghost" tip={mode === "ghost" ? "Restore the surroundings (G)" : "Fade the surroundings (G)"} on={mode === "ghost"} onClick={() => toggle("ghost")}>
          <Layers className="size-3.5" />
        </Tool>
        <Tool label="Hide" tip={mode === "hide" ? "Show it again (X)" : "Hide it to see behind (X)"} on={mode === "hide"} onClick={() => toggle("hide")}>
          <EyeOff className="size-3.5" />
        </Tool>
      </div>
    </div>
  );
}

function Tool({ label, tip, on, onClick, children }: { label: string; tip: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={tip}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-control,8px)] text-[12.5px] font-medium ring-1 ring-inset transition-colors pointer-coarse:h-10",
        on ? "bg-select-soft text-select-ink ring-select-line" : "text-ink-2 ring-line-2 hover:bg-panel-3 hover:text-ink",
      )}
    >
      {children}
      {label}
    </button>
  );
}

/**
 * On the canvas while a mode is on: what is ghosted / isolated / hidden, and
 * one click (or Esc) to bring everything back. It is the way out wherever the
 * panel is, folded or on another tab.
 */
export function XrayPill() {
  useTargetKey();
  const mode = useXray((s) => s.mode);
  const set = useXray((s) => s.set);
  const t = mode ? xrayTarget() : undefined;
  // Nothing left to act on (deselected at the whole-campus view, or off to Today): the mode ends.
  useEffect(() => {
    if (mode && !t) set(null);
  }, [mode, t, set]);
  const show = !!(mode && t);
  return (
    <div data-xray-pill className="pointer-events-none absolute left-1/2 z-30 -translate-x-1/2" style={{ top: "var(--xray-top, 72px)" }}>
      <AnimatePresence>
        {show ? (
          <motion.div
            key="xray"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            className="pointer-events-auto flex h-9 items-center gap-1 rounded-full py-1 pr-1 pl-3.5 text-[12.5px] panel"
          >
            <span className="font-medium text-ink">{XRAY_LABEL[mode as XrayMode]}</span>
            <span className="max-w-[220px] truncate text-muted">· {t!.label}</span>
            <span className="mx-1.5 h-4 w-px bg-line" />
            {(["ghost", "isolate", "hide"] as XrayMode[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                title={`${m[0].toUpperCase()}${m.slice(1)} (${XRAY_KEY[m]})`}
                onClick={() => set(m)}
                className={cn("h-7 rounded-full px-2.5 text-[12px] font-medium capitalize transition-colors", mode === m ? "bg-select-soft text-select-ink" : "text-ink-2 hover:bg-panel-3")}
              >
                {m}
              </button>
            ))}
            <button type="button" onClick={() => set(null)} title="Bring everything back (Esc)" className="ml-0.5 flex h-7 items-center gap-1.5 rounded-full bg-solid px-3 text-[12px] font-medium text-on-solid hover:brightness-110">
              Restore
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
