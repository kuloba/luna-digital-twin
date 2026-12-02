import { AnimatePresence, motion } from "motion/react";
import { Minimize2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ExecView } from "@/hud/ExecView";
import { cn } from "@/lib/format";
import { CommandSearch } from "@/hud/CommandSearch";
import { KpiStrip } from "@/hud/KpiStrip";
import { PinDropHint, pinDrop } from "@/hud/pins";
import { RightPanel } from "@/hud/RightPanel";
import { Toasts } from "@/hud/Toasts";
import { Toolbar } from "@/hud/Toolbar";
import { TopBar } from "@/hud/TopBar";
import { TimeScrubber } from "@/hud/TimeScrubber";
import { Tour } from "@/hud/Tour";
import { SceneLoader } from "@/hud/SceneLoader";
import { SmallScreen, useSmallScreen } from "@/hud/SmallScreen";
import { Welcome } from "@/hud/Welcome";
import { ZoneTable } from "@/hud/ZoneTable";
import { cameraNav } from "@/scene/navigation";
import { Scene } from "@/scene/Scene";
import { ZONES } from "@/sim/layout";
import { twin, useTwin, useViewMode, type CvLens, type HeatLayer } from "@/sim/store";

const HEAT_CYCLE: HeatLayer[] = [null, "vpd", "temp", "rh", "co2", "ppfd"];
const LENS_CYCLE: CvLens[] = ["ripeness", "yield", "pests", "growth"];

export function App() {
  const tick = useTwin((s) => s.tick);
  useEffect(() => {
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [tick]);
  useShortcuts();
  const small = useSmallScreen();
  const exec = useTwin((s) => s.exec);
  const focusMode = useTwin((s) => s.focusMode);
  const [anyway, setAnyway] = useState(false);
  if (small && !anyway) return <SmallScreen onContinue={() => setAnyway(true)} />;
  return (
    <div className="relative h-full w-full bg-black">
      {/* The 3D canvas sits inside a black frame: the time bar below it is the frame's bottom edge. */}
      <div className={cn("absolute inset-x-0 top-0 z-0 overflow-hidden bg-canvas", exec ? "bottom-0" : "bottom-14 rounded-b-[22px]")} {...pinDrop}>
        <Scene />
      </div>
      {exec ? null : <TimeFrame />}
      <div className="pointer-events-none absolute inset-0 z-10">
        <SceneLoader />
        <PinDropHint />
        <TopBar />
        {exec ? (
          <ExecView />
        ) : (
          <>
            <TimeScrubber />
            <Docks hidden={focusMode}>
              <KpiStrip />
              <Toolbar />
              <RightPanel />
              <ZoneTable />
            </Docks>
            <FocusExit />
          </>
        )}
        <Toasts />
        <Tour />
        <Welcome />
      </div>
      <CommandSearch />
    </div>
  );
}

/**
 * Everything docked around the twin: the KPI strip, the icon rail, the right
 * panel and the bottom drawer. Focus mode fades them all out at once.
 */
function Docks({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  // Visibility flips after the fade on the way out, at once on the way in.
  const style = hidden ? { opacity: 0, visibility: "hidden" as const, transition: "opacity 200ms ease, visibility 0s linear 200ms" } : { opacity: 1, visibility: "visible" as const, transition: "opacity 200ms ease" };
  return (
    <div aria-hidden={hidden || undefined} className="absolute inset-0" style={style}>
      {children}
    </div>
  );
}

/** Focus mode's only control: a quiet pill bottom-left to bring the docks back. */
function FocusExit() {
  const on = useTwin((s) => s.focusMode);
  const setFocusMode = useTwin((s) => s.setFocusMode);
  return (
    <AnimatePresence>
      {on ? (
        <motion.button
          key="exit-focus"
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={{ duration: 0.18 }}
          onClick={() => setFocusMode(false)}
          className="pointer-events-auto absolute bottom-[72px] left-4 z-20 flex h-9 items-center gap-2 pr-2 pl-3 text-[12px] font-medium text-ink-2 panel hover:text-ink"
        >
          <Minimize2 className="size-3.5" /> Exit focus
          <span className="rounded-[4px] bg-panel-3 px-1 font-mono text-[10px] leading-4 text-muted">Z</span>
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}

/** Off live, the frame around the twin takes the time bar's colour: blue for forecast, orange for history. */
function TimeFrame() {
  const mode = useViewMode();
  const color = mode === "forecast" ? "79 134 255" : "240 112 47";
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-14 bottom-14 z-[5] rounded-b-[22px] transition-opacity duration-300"
      style={{ opacity: mode === "live" ? 0 : 1, boxShadow: `inset 0 0 0 4px rgb(${color}), inset 0 0 48px rgb(${color} / 0.22)` }}
    />
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      const st = twin();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        st.setSearchOpen(!st.searchOpen);
        return;
      }
      if (e.key === "Escape") {
        if (st.searchOpen) st.setSearchOpen(false);
        else if (typing) t?.blur();
        else if (st.tour.active) st.setTour({ active: false });
        else if (st.focusMode) st.setFocusMode(false);
        else if (st.selectedId) st.select(undefined);
        else if (st.focus !== "SITE") st.flyToZone("SITE");
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || st.searchOpen) return;
      if (e.key === "/") {
        e.preventDefault();
        st.setSearchOpen(true);
        return;
      }
      if (e.key === "0") return st.flyToZone("SITE");
      if (e.key === "+" || e.key === "=") return cameraNav.zoomStep?.(1);
      if (e.key === "-" || e.key === "_") return cameraNav.zoomStep?.(-1);
      const zone = ZONES.find((z) => z.hotkey === e.key);
      if (zone) return st.flyToZone(zone.id);
      switch (e.key.toLowerCase()) {
        case "z":
          if (!st.exec) st.setFocusMode(!st.focusMode);
          break;
        case "e":
          st.setExec(!st.exec);
          break;
        case "d":
          st.setTheme(st.theme === "dark" ? "light" : "dark");
          break;
        case "l":
          st.setLayer("labels", !st.layers.labels);
          break;
        case "h":
          st.setLayer("heat", HEAT_CYCLE[(HEAT_CYCLE.indexOf(st.layers.heat) + 1) % HEAT_CYCLE.length]);
          break;
        case "v":
          st.setCvLens(LENS_CYCLE[(LENS_CYCLE.indexOf(st.cvLens) + 1) % LENS_CYCLE.length]);
          break;
        case "f":
          st.setLayer("flows", !st.layers.flows);
          break;
        case "t":
          st.setLayer("trace", !st.layers.trace);
          break;
        case "a":
          e.preventDefault();
          st.setRightPanel("luna");
          window.setTimeout(() => document.querySelector<HTMLInputElement>("[data-luna-input]")?.focus(), 220);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
