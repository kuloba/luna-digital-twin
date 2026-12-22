import { LunaThreadKeeper } from "@/hud/LunaThreads";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { ExecView } from "@/hud/ExecView";
import { cn } from "@/lib/format";
import { PREVIEW } from "@/lib/embed";
import { BatchTracker } from "@/hud/BatchTracker";
import { ExitFullScreen } from "@/hud/ZoomControls";
import { CommandSearch, openAsk } from "@/hud/CommandSearch";
import { KpiStrip } from "@/hud/KpiStrip";
import { PinDropHint, pinDrop } from "@/hud/pins";
import { RightPanel } from "@/hud/RightPanel";
import { Toasts } from "@/hud/Toasts";
import { ViewTriggers } from "@/hud/ViewTriggers";
import { Toolbar } from "@/hud/Toolbar";
import { AppBar } from "@/hud/TopBar";
import { TimeScrubber } from "@/hud/TimeScrubber";
import { Tour } from "@/hud/Tour";
import { SceneLoader } from "@/hud/SceneLoader";
import { SmallScreen, useSmallScreen } from "@/hud/SmallScreen";
import { Welcome } from "@/hud/Welcome";
import { ZoneTable } from "@/hud/ZoneTable";
import { LookAtmosphere } from "@/hud/looks";
import { ContextDock, LookHero } from "@/hud/dock";
import { focusComposer, hasComposer } from "@/hud/PanelAsk";
import { useDockLook } from "@/lib/look";
import { useStructures } from "@/sim/structures";
import { useXray } from "@/sim/xray";
import { XrayPill } from "@/hud/Xray";
import { PageView } from "@/hud/Studio";
import { NavMenu } from "@/hud/NavMenu";
import { useStudio } from "@/studio/state";
import { AtlasPanel } from "@/hud/Atlas";
import { endConversation, LunaCanvas } from "@/hud/LunaCanvas";
import { stage } from "@/hud/luna-stage";
import { cameraNav } from "@/scene/navigation";
import { Scene } from "@/scene/Scene";
import { useBarrie } from "@/barrie/store";
import { BarrieHud } from "@/hud/BarriePanel";
import { GraphiteTuner } from "@/hud/GraphiteTuner";
import { ZONES } from "@/sim/layout";
import { twin, useTwin, useViewMode, type CvLens, type HeatLayer } from "@/sim/store";

import { dockLeads, TOOLS } from "@/sim/tools";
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
  const dockLook = useDockLook();
  const barrie = useBarrie((s) => s.site) === "barrie";
  const atlas = useTwin((s) => s.skin === "atlas");
  const onPage = useStudio((s) => s.panel !== null);
  const [anyway, setAnyway] = useState(false);
  if (small && !anyway && !PREVIEW) return <SmallScreen onContinue={() => setAnyway(true)} />;
  return (
    <div data-app className="relative h-full w-full bg-canvas">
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
        <SceneLoader />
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
            </motion.div>
          )}
        </AnimatePresence>
        <LunaThreadKeeper />
        <ViewTriggers />
        <Tour />
        {barrie ? null : <Welcome />}
      </div>
      <AppBar />
      {/* Pages fill the view beside the menu, under the same bar; news of an alert still shows over them. */}
      <PageView />
      <div className={cn("pointer-events-none absolute inset-0", onPage ? "z-30" : "z-10")}>
        <Toasts />
      </div>
      <NavMenu />
      <CommandSearch />
      <GraphiteTuner />
    </div>
  );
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

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      const st = twin();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!useStudio.getState().panel && hasComposer()) focusComposer();
        else st.setSearchOpen(!st.searchOpen);
        return;
      }
      // On a page the twin's keys rest: / asks or finds, D changes the theme, Esc steps back out of a field.
      if (useStudio.getState().panel) {
        if (e.key === "Escape") {
          if (st.searchOpen) st.setSearchOpen(false);
          else if (typing) t?.blur();
        } else if (typing || t?.tagName === "SELECT" || e.metaKey || e.ctrlKey || e.altKey || st.searchOpen) return;
        else if (e.key === "/") {
          e.preventDefault();
          openAsk();
        } else if (e.key.toLowerCase() === "d") st.setTheme(st.theme === "dark" ? "light" : "dark");
        return;
      }
      if (e.key === "Escape" && useBarrie.getState().site === "barrie" && !st.searchOpen && !typing) {
        const b = useBarrie.getState();
        if (b.selected) b.select(undefined);
        else b.setSite("barrie");
        return;
      }
      if (e.key === "Escape") {
        if (st.searchOpen) st.setSearchOpen(false);
        else if (!typing && useXray.getState().mode) useXray.getState().set(null);
        else if (typing) t?.blur();
        else if (stage().talk) endConversation();
        else if (st.tour.active) st.setTour({ active: false });
        else if (st.focusMode) st.setFocusMode(false);
        else if (st.selectedId) st.select(undefined);
        else if (st.focus !== "SITE") st.flyToZone("SITE");
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || st.searchOpen) return;
      // Barrie is one room: no Kent zones, tools or layers. Plan/3D, turn, zoom and theme still work.
      if (useBarrie.getState().site === "barrie") {
        const k = e.key.toLowerCase();
        if (k === "p") st.setCamView(st.camView === "2d" ? "3d" : "2d");
        else if (k === "r") cameraNav.rotateStep?.(e.shiftKey ? -1 : 1);
        else if (k === "d") st.setTheme(st.theme === "dark" ? "light" : "dark");
        else if (k === "+" || k === "=") cameraNav.zoomStep?.(1);
        else if (k === "-" || k === "_") cameraNav.zoomStep?.(-1);
        else if (k === "0") useBarrie.getState().setSite("barrie");
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        openAsk();
        return;
      }
      if (e.key === "0") return st.flyToZone("SITE");
      if (e.key === "+" || e.key === "=") return cameraNav.zoomStep?.(1);
      if (e.key === "-" || e.key === "_") return cameraNav.zoomStep?.(-1);
      const zone = ZONES.find((z) => z.hotkey === e.key);
      if (zone) return st.flyToZone(zone.id);
      switch (e.key.toLowerCase()) {
        case "r":
          cameraNav.rotateStep?.(e.shiftKey ? -1 : 1);
          break;
        case "p":
          if (st.exec) st.setTodayView(st.todayView === "2d" ? "3d" : "2d");
          else st.setCamView(st.camView === "2d" ? "3d" : "2d");
          break;
        case "z":
          if (!st.exec) st.setFocusMode(!st.focusMode);
          break;
        case "e":
          if (st.exec) st.land("SITE");
          else st.setExec(true);
          break;
        case "d":
          st.setTheme(st.theme === "dark" ? "light" : "dark");
          break;
        case "l":
          st.setLayer("labels", !st.layers.labels);
          break;
        // Take the glasshouse and the tower hardware out of the way of the plants, or put them back.
        case "b":
          useStructures.getState().toggleAll();
          break;
        case "h":
          // Dock looks: H opens the Climate tool, then steps through its metrics.
          if (dockLeads()) {
            if (st.dockTool !== "climate") st.openTool("climate");
            else {
              const hs = TOOLS.climate.heats!;
              st.setToolSetting("climate", { heat: hs[(hs.indexOf(st.layers.heat as never) + 1) % hs.length] });
            }
            break;
          }
          st.setLayer("heat", HEAT_CYCLE[(HEAT_CYCLE.indexOf(st.layers.heat) + 1) % HEAT_CYCLE.length]);
          break;
        case "v":
          // V opens crop vision; once open it steps through the lenses.
          if (dockLeads()) {
            const ls = TOOLS[st.dockTool].lenses;
            if (!ls) st.openTool("rows");
            else st.setToolSetting(st.dockTool, { lens: ls[(ls.indexOf(st.cvLens) + 1) % ls.length] });
            break;
          }
          if (!st.cropVision) st.setCropVision(true);
          else st.setCvLens(LENS_CYCLE[(LENS_CYCLE.indexOf(st.cvLens) + 1) % LENS_CYCLE.length]);
          break;
        case "f":
          st.setLayer("flows", !st.layers.flows);
          break;
        case "t":
          st.setLayer("trace", !st.layers.trace);
          break;
        case "a":
          e.preventDefault();
          openAsk();
          break;
        // Ghost, isolate and hide what the panel is about (the selection, else the place in focus).
        case "g":
          useXray.getState().toggle("ghost");
          break;
        case "i":
          useXray.getState().toggle("isolate");
          break;
        case "x":
          useXray.getState().toggle("hide");
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
