import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import {
  Bug,
  ClipboardList,
  Cpu,
  Droplets,
  History,
  LayoutGrid,
  LineChart,
  ListChecks,
  Scissors,
  Settings,
  ShieldCheck,
  Sprout,
  Thermometer,
  Truck,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

/** Every workspace page. A page opens in the Studio modal (see src/hud/Studio.tsx). */
export type PageId =
  | "crops"
  | "yield"
  | "harvest"
  | "ipm"
  | "tasks"
  | "sops"
  | "safety"
  | "recipes"
  | "irrigation"
  | "energy"
  | "equipment"
  | "dispatch"
  | "planning"
  | "incidents"
  | "systems"
  | "people"
  | "settings";

/** Props every page receives. `param` is set when the page is opened with an id (see `useStudio().open`). */
export interface PageProps {
  param?: string;
  onClose: () => void;
}

/** One nav entry and modal page. `label` is the nav text and the dialog's aria-label; `sub` is the nav tooltip. */
export interface PageDef {
  id: PageId;
  label: string;
  sub: string;
  group: "Grow" | "Run" | "Plan" | "Workspace";
  icon: LucideIcon;
  component: LazyExoticComponent<ComponentType<PageProps>>;
}

/** The pages, in nav order within each group. Each page file is src/studio/pages/<Name>.tsx with a default export. */
export const PAGES: PageDef[] = [
  { id: "crops", label: "Crops", sub: "Every batch, seed to truck", group: "Grow", icon: Sprout, component: lazy(() => import("./pages/Crops")) },
  { id: "yield", label: "Yield", sub: "Forecast against plan", group: "Grow", icon: LineChart, component: lazy(() => import("./pages/Yield")) },
  { id: "ipm", label: "Pests and scouting", sub: "What cameras and scouts found", group: "Grow", icon: Bug, component: lazy(() => import("./pages/Ipm")) },
  { id: "recipes", label: "Climate recipes", sub: "Setpoints through the day", group: "Grow", icon: Thermometer, component: lazy(() => import("./pages/Recipes")) },
  { id: "irrigation", label: "Water and feed", sub: "Tanks, shots and drain", group: "Grow", icon: Droplets, component: lazy(() => import("./pages/Irrigation")) },
  { id: "tasks", label: "Tasks and crews", sub: "Who does what today", group: "Run", icon: ClipboardList, component: lazy(() => import("./pages/Tasks")) },
  { id: "harvest", label: "Harvest plan", sub: "Rows, crews and hours", group: "Run", icon: Scissors, component: lazy(() => import("./pages/Harvest")) },
  { id: "dispatch", label: "Orders and trucks", sub: "What leaves, when", group: "Run", icon: Truck, component: lazy(() => import("./pages/Dispatch")) },
  { id: "equipment", label: "Equipment", sub: "Health and service", group: "Run", icon: Wrench, component: lazy(() => import("./pages/Equipment")) },
  { id: "sops", label: "Procedures", sub: "Step-by-step, on the floor", group: "Run", icon: ListChecks, component: lazy(() => import("./pages/Sops")) },
  { id: "safety", label: "Food safety", sub: "Trace, swabs, checks", group: "Run", icon: ShieldCheck, component: lazy(() => import("./pages/Safety")) },
  { id: "incidents", label: "Alert history", sub: "What went wrong and what fixed it", group: "Run", icon: History, component: lazy(() => import("./pages/Incidents")) },
  { id: "planning", label: "Space planning", sub: "Batches by room and week", group: "Plan", icon: LayoutGrid, component: lazy(() => import("./pages/Planning")) },
  { id: "energy", label: "Energy", sub: "Power, heat and CO2", group: "Plan", icon: Zap, component: lazy(() => import("./pages/Energy")) },
  { id: "systems", label: "Connected systems", sub: "Sensors, controllers, edge", group: "Workspace", icon: Cpu, component: lazy(() => import("./pages/Systems")) },
  { id: "people", label: "People and access", sub: "Who can see and change what", group: "Workspace", icon: Users, component: lazy(() => import("./pages/People")) },
  { id: "settings", label: "Settings", sub: "Units, thresholds, notifications", group: "Workspace", icon: Settings, component: lazy(() => import("./pages/Settings")) },
];

/** Look up a page by id: `PAGE_BY_ID.crops.label`. */
export const PAGE_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p])) as Record<PageId, PageDef>;
