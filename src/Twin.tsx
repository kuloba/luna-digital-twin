import { AnimatePresence, motion } from "motion/react";
import { startTransition, useEffect, useState, type ReactNode } from "react";
import { ExecView } from "@/hud/ExecView";
import { cn } from "@/lib/format";
import { BatchTracker } from "@/hud/BatchTracker";
import { ExitFullScreen } from "@/hud/ZoomControls";
import { KpiStrip } from "@/hud/KpiStrip";
import { PinDropHint, pinDrop } from "@/hud/pins";
import { RightPanel } from "@/hud/RightPanel";
import { ViewTriggers } from "@/hud/ViewTriggers";
import { lookFrom } from "@/hud/ViewCube";
import { Toolbar } from "@/hud/Toolbar";
import { TimeScrubber } from "@/hud/TimeScrubber";
import { STEPS, Tour } from "@/hud/Tour";
import { ZoneTable } from "@/hud/ZoneTable";
import { LookAtmosphere } from "@/hud/looks";
import { ContextDock, LookHero } from "@/hud/dock";
import { useDockLook } from "@/lib/look";
import { SliceMap } from "@/hud/SliceMap";
import { XrayPill } from "@/hud/Xray";
import { useCovered, useStudio } from "@/studio/state";
import { AtlasPanel } from "@/hud/Atlas";
import { LunaCanvas } from "@/hud/LunaCanvas";
import { Scene } from "@/scene/Scene";
import { useBarrie } from "@/barrie/store";
import { BarrieHud } from "@/hud/BarriePanel";
import { twin, useTwin, useViewMode } from "@/sim/store";

// The view cube's faces from a script: window.lunaLookFrom("n").
(window as unknown as { lunaLookFrom: typeof lookFrom }).lunaLookFrom = lookFrom;

/**
 * The twin: the 3D campus and everything docked around it. It is fetched on its own (App.tsx), so a
 * page can be on screen and in use before any of the 3D code has arrived.
 */
export default function Twin() {
  const exec = useTwin((s) => s.exec);
  const focusMode = useTwin((s) => s.focusMode);
  const dockLook = useDockLook();
  const barrie = useBarrie((s) => s.site) === "barrie";
  const atlas = useTwin((s) => s.skin === "atlas");
  const onPage = useStudio((s) => s.panel !== null);
  const hud = useHudIn(useCovered());
  useTourLink();
  return (
    <>
      {/* The 3D canvas ends at the time bar, which docks along the bottom like the top bar. */}
      <div data-canvas-wrap className={cn("absolute inset-x-0 top-0 z-0 overflow-hidden bg-canvas", exec || barrie ? "bottom-0" : "bottom-[var(--tb)]")} {...pinDrop}>
        <Scene />
        <LookAtmosphere />
        {/* Dock looks: a faint gradient edge and blur framing the twin (src/looks.css [data-canvas-frame]). */}
        <div data-canvas-frame aria-hidden className="pointer-events-none absolute inset-0 z-[2] hidden" />
        {barrie || atlas ? null : <span data-osm-credit className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 font-mono text-[9.5px] text-muted opacity-70">Map context © OpenStreetMap contributors</span>}
      </div>
      {exec || barrie ? null : <TimeFrame />}
      {/* Everything over the twin; out of reach while a page is up. */}
      <div inert={onPage} data-hud-layer className="pointer-events-none absolute inset-0 z-10">
        {hud ? (
          <>
            <PinDropHint />
            <AnimatePresence>
              {barrie ? (
                <motion.div key="barrie" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 0.2 }}>
                  <BarrieHud />
                </motion.div>
              ) : exec ? (
                <ExecView key="today" />
              ) : (
                // Landing from Today, the cockpit's panels settle in after the camera.
                <motion.div key="cockpit" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: 0.3 }}>
                  <TimeScrubber />
                  <LookHero />
                  <Docks hidden={focusMode}>
                    <KpiStrip />
                    <Toolbar />
                    <RightPanel />
                    {/* Ember, Halo and Pulse fold the batch card and the tables into one dock along the bottom.
                        Atlas lists the same pages in a layers panel on the left, under the mode they belong to. */}
                    {atlas ? (
                      <>
                        <AtlasPanel />
                        <LunaCanvas />
                      </>
                    ) : dockLook ? (
                      <ContextDock />
                    ) : (
                      <>
                        <BatchTracker />
                        <ZoneTable />
                      </>
                    )}
                  </Docks>
                  <ExitFullScreen />
                  <XrayPill />
                  <SliceMap />
                </motion.div>
              )}
            </AnimatePresence>
            <ViewTriggers />
            <Tour />
          </>
        ) : null}
      </div>
    </>
  );
}

/** The panels round the twin wait until the campus is drawn when it loads behind something to read, or until that is closed. */
function useHudIn(covered: boolean) {
  const ready = useTwin((s) => s.sceneReady);
  const [hud, setHud] = useState(!covered);
  useEffect(() => {
    if (!covered) setHud(true);
    else if (ready) startTransition(() => setHud(true));
  }, [covered, ready]);
  return hud || !covered;
}

/** `?tour` starts the guided demo (`?tour=8` opens step 8), so a shared link can land straight on the story. */
function useTourLink() {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("tour");
    if (q === null) return;
    const n = Math.min(STEPS.length, Math.max(1, Number.parseInt(q, 10) || 1));
    // Let the scene mount before the first camera move.
    const t = window.setTimeout(() => twin().setTour({ active: true, step: n - 1 }), 600);
    return () => window.clearTimeout(t);
  }, []);
}

/**
 * Everything docked around the twin: the KPI cards, the icon rail, the right
 * panel, the batch card and the table. Full screen fades them all out at once.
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

/** Off live, the frame around the twin takes the time bar's colour: blue for forecast, orange for history. */
function TimeFrame() {
  const mode = useViewMode();
  // The frame takes the time bar's colours from the theme: forecast in the select colour, history in the replay colour.
  const color = mode === "forecast" ? "var(--color-frame-forecast, rgb(79 134 255))" : "var(--color-hist)";
  return (
    <div
      aria-hidden
      data-time-frame
      className="pointer-events-none absolute inset-x-0 top-14 bottom-[var(--tb)] z-[5] transition-opacity duration-300"
      style={{ opacity: mode === "live" ? 0 : 1, boxShadow: `inset 0 0 0 4px ${color}, inset 0 0 48px color-mix(in srgb, ${color} 22%, transparent)` }}
    />
  );
}
