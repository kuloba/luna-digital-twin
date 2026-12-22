import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import {
  Bell,
  Bug,
  ClipboardList,
  Cpu,
  Droplets,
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

/** Every workspace page. A page fills the view beside the menu (see src/hud/Studio.tsx). */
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
}

/** One menu entry and its page. `label` is the menu text and the page's name; `sub` is the menu tooltip. */
export interface PageDef {
  id: PageId;
  label: string;
  sub: string;
  /** "Top" sits above the groups in the menu, beside the twin. */
  group: "Top" | "Grow" | "Run" | "Plan" | "Workspace";
  icon: LucideIcon;
  component: LazyExoticComponent<ComponentType<PageProps>>;
  /** Fetches the page's code ahead of time; the menu calls it, so moving between pages is instant. */
  load: () => Promise<unknown>;
}

type Load = () => Promise<{ default: ComponentType<PageProps> }>;
const page = (load: Load) => ({ component: lazy(load), load });

/** The pages, in nav order within each group. Each page file is src/studio/pages/<Name>.tsx with a default export. */
export const PAGES: PageDef[] = [
  { id: "crops", label: "Crops", sub: "Every batch, from sowing to truck", group: "Grow", icon: Sprout, ...page(() => import("./pages/Crops")) },
  { id: "yield", label: "Yield", sub: "Forecast against plan", group: "Grow", icon: LineChart, ...page(() => import("./pages/Yield")) },
  { id: "ipm", label: "Pests and scouting", sub: "What cameras and scouts found", group: "Grow", icon: Bug, ...page(() => import("./pages/Ipm")) },
  { id: "recipes", label: "Climate recipes", sub: "Setpoints through the day", group: "Grow", icon: Thermometer, ...page(() => import("./pages/Recipes")) },
  { id: "irrigation", label: "Water and feed", sub: "Tanks, shots and drain", group: "Grow", icon: Droplets, ...page(() => import("./pages/Irrigation")) },
  { id: "tasks", label: "Tasks and crews", sub: "Who does what today", group: "Run", icon: ClipboardList, ...page(() => import("./pages/Tasks")) },
  { id: "harvest", label: "Harvest plan", sub: "Rows, crews and hours", group: "Run", icon: Scissors, ...page(() => import("./pages/Harvest")) },
  { id: "dispatch", label: "Orders and trucks", sub: "What leaves, when", group: "Run", icon: Truck, ...page(() => import("./pages/Dispatch")) },
  { id: "equipment", label: "Equipment", sub: "Health and service", group: "Run", icon: Wrench, ...page(() => import("./pages/Equipment")) },
  { id: "sops", label: "Procedures", sub: "Step-by-step, on the floor", group: "Run", icon: ListChecks, ...page(() => import("./pages/Sops")) },
  { id: "safety", label: "Food safety", sub: "Trace, swabs and checks", group: "Run", icon: ShieldCheck, ...page(() => import("./pages/Safety")) },
  { id: "incidents", label: "Alerts", sub: "Open now, and what fixed the past ones", group: "Top", icon: Bell, ...page(() => import("./pages/Incidents")) },
  { id: "planning", label: "Space planning", sub: "Batches by room and week", group: "Plan", icon: LayoutGrid, ...page(() => import("./pages/Planning")) },
  { id: "energy", label: "Energy", sub: "Power, heat and CO₂", group: "Plan", icon: Zap, ...page(() => import("./pages/Energy")) },
  { id: "systems", label: "Connected systems", sub: "Sensors, controllers, edge", group: "Workspace", icon: Cpu, ...page(() => import("./pages/Systems")) },
  { id: "people", label: "People and access", sub: "Who can see and change what", group: "Workspace", icon: Users, ...page(() => import("./pages/People")) },
  { id: "settings", label: "Settings", sub: "Theme, site, data, shortcuts", group: "Workspace", icon: Settings, ...page(() => import("./pages/Settings")) },
];

/** Look up a page by id: `PAGE_BY_ID.crops.label`. */
export const PAGE_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p])) as Record<PageId, PageDef>;
