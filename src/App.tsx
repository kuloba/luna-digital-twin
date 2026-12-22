import { LunaThreadKeeper } from "@/hud/LunaThreads";
import { startTransition, useEffect, useState, type ComponentType } from "react";
import { cn } from "@/lib/format";
import { PREVIEW } from "@/lib/embed";
import { CommandSearch, openAsk } from "@/hud/CommandSearch";
import { OpeningReport } from "@/hud/OpeningReport";
import { Toasts } from "@/hud/Toasts";
import { AppBar } from "@/hud/TopBar";
import { SceneLoader } from "@/hud/SceneLoader";
import { SmallScreen, useSmallScreen } from "@/hud/SmallScreen";
import { focusComposer, hasComposer } from "@/hud/PanelAsk";
import { useStructures } from "@/sim/structures";
import { useXray } from "@/sim/xray";
import { PageView } from "@/hud/Studio";
import { NavMenu } from "@/hud/NavMenu";
import { useCovered, useStudio } from "@/studio/state";
import { endConversation } from "@/hud/luna-chat";
import { stage } from "@/hud/luna-stage";
import { slideAcross, stepSlice } from "@/hud/slice-ui";
import { cameraNav } from "@/lib/camera-nav";
import { useTwinLoad } from "@/lib/twin-load";
import { useBarrie } from "@/barrie/store";
import { GraphiteTuner } from "@/hud/GraphiteTuner";
import { ZONES } from "@/sim/layout";
import { twin, useTwin, type CvLens, type HeatLayer } from "@/sim/store";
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
  const onPage = useStudio((s) => s.panel !== null);
  const [anyway, setAnyway] = useState(false);
  if (small && !anyway && !PREVIEW) return <SmallScreen onContinue={() => setAnyway(true)} />;
  return (
    <div data-app className="relative h-full w-full bg-canvas">
      {/* The twin's own code comes after the first view is on screen (TwinHost below). Its loader sits under the panels. */}
      <div inert={onPage} className="pointer-events-none absolute inset-0 z-10">
        <SceneLoader />
      </div>
      <TwinHost />
      <LunaThreadKeeper />
      <AppBar />
      {/* Pages fill the view beside the menu, under the same bar; news of an alert still shows over them. */}
      <PageView />
      <div className={cn("pointer-events-none absolute inset-0", onPage ? "z-30" : "z-10")}>
        <Toasts />
      </div>
      <NavMenu />
      <CommandSearch />
      <OpeningReport />
      <GraphiteTuner />
    </div>
  );
}

/** The 3D code, asked for once. A failed fetch can be asked for again. */
let asked: Promise<typeof import("./Twin")> | undefined;
const loadTwin = () =>
  (asked ??= import("./Twin").catch((e) => {
    asked = undefined;
    throw e;
  }));

/**
 * Brings the twin in. Opened on the twin, at once; behind the opening report or a page, only when that has
 * been painted, so the first thing to read never waits for the campus.
 */
function TwinHost() {
  const covered = useCovered();
  const failed = useTwinLoad((s) => s.failed);
  const [Twin, setTwin] = useState<ComponentType>();
  useEffect(() => {
    if (Twin || failed) return;
    let off = false;
    const start = () =>
      void loadTwin().then(
        (m) => off || startTransition(() => setTwin(() => m.default)),
        (e) => {
          console.error("[twin] could not be loaded", e);
          if (!off) useTwinLoad.setState({ failed: true });
        },
      );
    const t = window.setTimeout(start, covered ? 250 : 0);
    return () => {
      off = true;
      window.clearTimeout(t);
    };
  }, [Twin, failed, covered]);
  return Twin ? <Twin /> : null;
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      const st = twin();
      // The opening report is up: ⌘K closes it and asks; its own window handles the rest.
      if (st.welcomeOpen) {
        if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) return;
        useTwin.setState({ welcomeOpen: false });
      }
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
      // Side views: up and down slice through the campus, left and right move along it.
      const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(e.key)?.[1];
      if (arrow) {
        if (st.tour.active || e.defaultPrevented || t?.closest("[role=slider],[role=menu],[role=tablist],[role=radiogroup],[role=listbox],select")) return;
        if (arrow === "Up" || arrow === "Down" ? stepSlice(arrow === "Up" ? 1 : -1) : slideAcross(arrow === "Right" ? 1 : -1)) e.preventDefault();
        return;
      }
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
