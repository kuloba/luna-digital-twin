import type { Crew, Decision, Scouting, Sop, SopRun, Task, Treatment, WorkOrder, OpsState } from "../ops";
import { clockNow } from "@/lib/clock";

/**
 * Seed for the shared operations store (src/studio/ops.ts). Every time is
 * built from the demo clock, so the day always reads as today at 10:40.
 * Ids here are real ids from the simulation (assets, batches, people).
 */

const MIN = 60_000;

/** Local time at HH:MM on a demo day (0 = today, 1 = tomorrow, -1 = yesterday). */
export function at(day: number, hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(clockNow());
  d.setDate(d.getDate() + day);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/** Minutes before the demo clock. */
const ago = (min: number) => clockNow() - min * MIN;

/** Day offset of the next occurrence of a weekday (0 = Sunday), always after today. */
function nextWeekday(dow: number): number {
  const today = new Date(clockNow()).getDay();
  return (dow - today + 7) % 7 || 7;
}

/** The recount and the deleafing hold both follow the seeded comments: recount Thursday, deleaf Friday. */
const THU = nextWeekday(4);
const FRI = THU + 1;

export const SOPS: Sop[] = [
  { id: "sop-deleaf", title: "Deleaf a row", steps: ["Count whitefly and Botrytis on the row first", "Strip leaves below the lowest ripe truss", "Bag leaves in the crop bin", "Log the row in the grow record"] },
  { id: "sop-scout", title: "Scout a compartment", steps: ["Run the rail pass at the scheduled interval", "Check the yellow cards in flagged rows", "Count pests per card or per plant", "Log the count and the row ID"] },
  { id: "sop-harvest-pre", title: "Pre-harvest checks", steps: ["Check blades and vision on the harvester", "Match the tray count to the order", "Confirm the cold room slot", "Start the line"] },
  { id: "sop-truck-load", title: "Load a reefer", steps: ["Pre-cool the reefer to 2 °C", "Check pallet count against the order", "Fit the door seal and record the seal number"] },
];

export const SOP_BY_ID: Record<string, Sop> = Object.fromEntries(SOPS.map((s) => [s.id, s]));

export const CREWS: Crew[] = [
  { id: "harvest-a", name: "Harvest A", lead: "ana", size: 6, shift: [5, 13] },
  { id: "harvest-b", name: "Harvest B", lead: "ana", size: 5, shift: [13, 21] },
  { id: "crop-care", name: "Crop care", lead: "luis", size: 4, shift: [6, 16] },
  { id: "technical", name: "Technical", lead: "dev", size: 3, shift: [7, 17] },
];

function tasks(): Task[] {
  return [
    // Done this morning.
    { id: "task-01", title: "Release Encarsia on G2-R04", kind: "crop work", target: "G2-R04", batchId: "TOM-1092", crew: "crop-care", assignee: "luis", dueAt: at(0, "07:30"), doneAt: at(0, "07:52"), estMin: 25, status: "done", source: "scout" },
    { id: "task-02", title: "Pick G3 rows 4 to 6", kind: "harvest", target: "G3", batchId: "CUC-1118", crew: "harvest-a", assignee: "ana", dueAt: at(0, "06:30"), doneAt: at(0, "08:40"), estMin: 90, status: "done", source: "plan" },
    { id: "task-03", title: "Clean the QA-02 optical lenses", kind: "cleaning", target: "QA-02", crew: "technical", assignee: "dev", dueAt: at(0, "07:30"), doneAt: at(0, "07:48"), estMin: 20, status: "done", source: "plan" },
    // In progress.
    { id: "task-04", title: "Confirm HVAC-V2 holds setpoint after the reset", kind: "maintenance", target: "HVAC-V2", crew: "technical", assignee: "dev", dueAt: at(0, "11:00"), estMin: 15, status: "doing", source: "alert" },
    { id: "task-05", title: "Harvest LET-1124 on HRV-01", kind: "harvest", target: "HRV-01", batchId: "LET-1124", crew: "harvest-a", assignee: "ana", dueAt: at(0, "11:20"), estMin: 60, status: "doing", source: "plan", sopId: "sop-harvest-pre" },
    { id: "task-06", title: "Load TRK-1 for Puget Provisions", kind: "dispatch", target: "TRK-1", batchId: "BAS-1115", crew: "harvest-a", assignee: "ana", dueAt: at(0, "11:30"), estMin: 40, status: "doing", source: "plan", sopId: "sop-truck-load", priority: true },
    { id: "task-07", title: "Load TRK-2 for the 14:00 Cascade order", kind: "dispatch", target: "TRK-2", batchId: "LET-1124", crew: "harvest-b", assignee: "ana", dueAt: at(0, "14:00"), estMin: 45, status: "doing", source: "plan", sopId: "sop-truck-load", priority: true },
    { id: "task-08", title: "Scout G2 rows 3 to 5 for whitefly", kind: "scouting", target: "G2", batchId: "TOM-1092", crew: "crop-care", assignee: "luis", dueAt: at(0, "11:00"), estMin: 40, status: "doing", source: "alert", sopId: "sop-scout" },
    // To do today. One is late.
    { id: "task-09", title: "Recalibrate DOS-V1 pump 2", kind: "maintenance", target: "DOS-V1", crew: "technical", assignee: "priya", dueAt: at(0, "09:30"), estMin: 30, status: "todo", source: "alert", priority: true },
    { id: "task-10", title: "Flush tower B-04 at 1.4 mS/cm", kind: "irrigation", target: "B-04", batchId: "KAL-1135", crew: "technical", assignee: "priya", dueAt: at(0, "13:00"), estMin: 35, status: "todo", source: "luna" },
    { id: "task-11", title: "Move LET-1138 into towers C-01 to C-04", kind: "crop work", target: "C-01", batchId: "LET-1138", crew: "crop-care", assignee: "maya", dueAt: at(0, "13:30"), estMin: 45, status: "todo", source: "plan" },
    { id: "task-12", title: "Deleaf G1 rows 3 to 6", kind: "crop work", target: "G1", batchId: "TOM-1088", crew: "crop-care", assignee: "luis", dueAt: at(0, "14:00"), estMin: 120, status: "todo", source: "plan", sopId: "sop-deleaf" },
    { id: "task-13", title: "Check tipburn on the C-03 heads", kind: "scouting", target: "C-03", batchId: "LET-1124", crew: "crop-care", assignee: "maya", dueAt: at(0, "15:00"), estMin: 30, status: "todo", source: "luna" },
    { id: "task-14", title: "Read micro swab results for LET-1119", kind: "quality", target: "QA-03", batchId: "LET-1119", assignee: "maya", dueAt: at(0, "11:40"), estMin: 10, status: "todo", source: "plan" },
    // Coming up.
    { id: "task-15", title: "Receive stock B delivery at TANK-B", kind: "maintenance", target: "TANK-B", crew: "technical", assignee: "dev", dueAt: at(1, "07:00"), estMin: 30, status: "todo", source: "plan" },
    { id: "task-16", title: "Clean canopy sensor boxes in G3", kind: "cleaning", target: "G3", crew: "technical", assignee: "dev", dueAt: at(1, "08:30"), estMin: 45, status: "todo", source: "plan" },
    { id: "task-17", title: "Recheck aphids on G3-R09", kind: "scouting", target: "G3-R09", crew: "crop-care", assignee: "luis", dueAt: at(1, "09:00"), estMin: 25, status: "todo", source: "scout" },
    { id: "task-18", title: "Sanitise the DOS-V2 supply lines", kind: "maintenance", target: "DOS-V2", crew: "technical", assignee: "priya", dueAt: at(1, "14:00"), estMin: 40, status: "todo", source: "plan" },
    { id: "task-19", title: "Pick G3 rows 1 to 3", kind: "harvest", target: "G3", batchId: "CUC-1118", crew: "harvest-a", assignee: "ana", dueAt: at(1, "06:30"), estMin: 90, status: "todo", source: "plan" },
    { id: "task-20", title: "Pick G2 rows 1 to 3", kind: "harvest", target: "G2", batchId: "TOM-1092", crew: "harvest-a", assignee: "ana", dueAt: at(2, "06:30"), estMin: 120, status: "todo", source: "plan" },
    { id: "task-21", title: "Recount whitefly on G2-R04 yellow cards", kind: "scouting", target: "G2-R04", batchId: "TOM-1092", crew: "crop-care", assignee: "luis", dueAt: at(THU, "08:00"), estMin: 30, status: "todo", source: "scout", sopId: "sop-scout" },
    { id: "task-22", title: "Deleaf G2-R04", kind: "crop work", target: "G2-R04", batchId: "TOM-1092", crew: "crop-care", assignee: "luis", dueAt: at(FRI, "09:00"), estMin: 60, status: "todo", source: "plan", sopId: "sop-deleaf", note: "On hold until the recount." },
    { id: "task-23", title: "Replace the AMR-08 battery pack", kind: "maintenance", target: "AMR-08", crew: "technical", assignee: "dev", dueAt: at(FRI, "10:00"), estMin: 60, status: "todo", source: "plan" },
    { id: "task-24", title: "Harvest ARU-1129 in its order window", kind: "harvest", target: "HRV-02", batchId: "ARU-1129", crew: "harvest-a", assignee: "ana", dueAt: at(3, "06:30"), estMin: 90, status: "todo", source: "plan" },
  ];
}

function workOrders(): WorkOrder[] {
  return [
    { id: "wo-01", assetId: "HVAC-V2", title: "Fan coil 2 short-cycling", type: "repair", status: "open", openedAt: at(0, "03:00"), dueAt: at(0, "13:00"), assignee: "dev", note: "Reset at 03:00. Root cause not found yet." },
    { id: "wo-02", assetId: "AMR-08", title: "Replace battery pack", type: "service", status: "scheduled", openedAt: at(-2, "16:00"), dueAt: at(FRI, "10:00"), assignee: "dev", parts: ["24 V battery pack"] },
    { id: "wo-03", assetId: "AMR-08", title: "Inspect rear caster", type: "repair", status: "open", openedAt: ago(70), dueAt: at(1, "12:00"), assignee: "dev", note: "Battery drain runs at four times the fleet average." },
    { id: "wo-04", assetId: "QA-01", title: "Calibrate to reference weights", type: "calibration", status: "done", openedAt: at(0, "05:50"), dueAt: at(0, "06:30"), doneAt: at(0, "06:10"), assignee: "dev" },
    { id: "wo-05", assetId: "CR-1", title: "Reset door seal", type: "repair", status: "done", openedAt: ago(95), dueAt: ago(60), doneAt: ago(74), assignee: "dev", note: "Room back to 2.0 °C within 6 min." },
    { id: "wo-06", assetId: "DOS-V2", title: "Calibrate dosing pump 2", type: "calibration", status: "done", openedAt: at(-2, "14:00"), dueAt: at(-2, "14:30"), doneAt: at(-2, "14:40"), assignee: "priya" },
    { id: "wo-07", assetId: "HVAC-V1", title: "Replace MERV-13 filter", type: "service", status: "open", openedAt: at(-1, "15:00"), dueAt: at(THU, "12:00"), assignee: "dev" },
    { id: "wo-08", assetId: "DRAIN-01", title: "Replace UV lamp", type: "service", status: "scheduled", openedAt: at(-1, "09:00"), dueAt: at(2, "10:00"), assignee: "dev", parts: ["UV-C lamp"] },
    { id: "wo-09", assetId: "TRK-1", title: "Pre-trip reefer check", type: "service", status: "open", openedAt: ago(30), dueAt: at(0, "11:30"), assignee: "dev" },
    { id: "wo-10", assetId: "G2", title: "Calibrate supply pH probe", type: "calibration", status: "done", openedAt: at(-20, "09:00"), dueAt: at(-20, "10:30"), doneAt: at(-20, "10:30"), assignee: "priya" },
  ];
}

function treatments(): Treatment[] {
  return [
    { id: "trt-01", target: "G2-R04", pest: "Whitefly", kind: "biocontrol", product: "Encarsia formosa wasps", at: at(0, "07:52"), by: "luis", recheckAt: at(THU, "08:00") },
    { id: "trt-02", target: "G2", pest: "Whitefly", kind: "spray", product: "Insecticidal soap, 1 %", at: at(-6, "17:00"), by: "luis", recheckAt: at(-3, "09:00"), result: "better" },
    { id: "trt-03", target: "G2-R07", pest: "Botrytis", kind: "cultural", product: "Leaf removal and extra venting", at: at(-5, "08:30"), by: "maya", recheckAt: at(-2, "08:30"), result: "same" },
    { id: "trt-04", target: "G3", pest: "Powdery mildew", kind: "spray", product: "Potassium bicarbonate spray", at: at(-12, "16:00"), by: "luis", recheckAt: at(-10, "09:00"), result: "better" },
    { id: "trt-05", target: "G3-R09", pest: "Aphids", kind: "biocontrol", product: "Aphidius colemani wasps", at: at(-4, "07:40"), by: "luis", recheckAt: at(1, "09:00") },
    { id: "trt-06", target: "G2-R07", pest: "Botrytis", kind: "spray", product: "Bacillus biofungicide", at: at(-3, "18:00"), by: "luis", recheckAt: at(0, "15:00") },
  ];
}

function scouting(): Scouting[] {
  return [
    { id: "scn-01", target: "G2-R03", pest: "Whitefly", count: 41, unit: "adults per card", at: at(-14, "08:20"), by: "luis", note: "Yellow cards on rows 3 and 4." },
    { id: "scn-02", target: "G3", pest: "Powdery mildew", count: 3, unit: "lesions per 10 leaves", at: at(-13, "09:00"), by: "luis", note: "Found by the gable on G3-R06." },
    { id: "scn-03", target: "G3", pest: "Powdery mildew", count: 0, unit: "lesions per 10 leaves", at: at(-9, "09:00"), by: "luis", note: "Clear on the rail pass." },
    { id: "scn-04", target: "G2-R07", pest: "Botrytis", count: 3, unit: "plants", at: at(-8, "09:30"), by: "luis", note: "Grey mould on lower leaves." },
    { id: "scn-05", target: "G2-R04", pest: "Whitefly", count: 96, unit: "adults per card", at: at(-6, "08:30"), by: "luis", note: "Before the soap spray on G2." },
    { id: "scn-06", target: "G2", pest: "Whitefly", count: 58, unit: "adults per card", at: at(-2, "08:45"), by: "luis", note: "Down from the week before." },
    { id: "scn-07", target: "G2-R07", pest: "Botrytis", count: 1, unit: "plants", at: at(-2, "10:00"), by: "luis", note: "One plant after the biofungicide." },
    { id: "scn-08", target: "G3-R09", pest: "Aphids", count: 12, unit: "colonies", at: at(-4, "07:20"), by: "luis", note: "Hot spot on the top wire." },
    { id: "scn-09", target: "G3-R06", count: 2.9, unit: "kg per m²", at: at(-1, "16:00"), by: "maya", note: "Pick weight on the rail pass." },
    { id: "scn-10", target: "G2-R04", pest: "Whitefly", count: 74, unit: "adults per card", at: at(0, "08:10"), by: "luis", note: "Yellow cards P11 to P14, after the release." },
  ];
}

function sopRuns(): SopRun[] {
  return [
    { id: "run-01", sopId: "sop-harvest-pre", startedAt: at(0, "06:00"), by: "ana", target: "HRV-01", done: [0, 1, 2, 3], finishedAt: at(0, "06:35") },
    { id: "run-02", sopId: "sop-scout", startedAt: at(0, "10:10"), by: "luis", target: "G2", done: [0, 1] },
    { id: "run-03", sopId: "sop-truck-load", startedAt: at(0, "10:05"), by: "ana", target: "TRK-1", done: [0, 1] },
  ];
}

function decisions(): Decision[] {
  return [
    { id: "dec-01", at: at(0, "03:00"), by: "sam", text: "Reset HVAC-V2 fan coil 2 after it short-cycled. Work order logged.", target: "HVAC-V2" },
    { id: "dec-02", at: at(0, "06:10"), by: "dev", text: "Calibrated the QA-01 checkweigher against reference weights.", target: "QA-01" },
    { id: "dec-03", at: at(0, "07:52"), by: "luis", text: "Released Encarsia on G2-R04. Recount on Thursday.", target: "G2-R04" },
    { id: "dec-04", at: ago(110), by: "priya", text: "Confirmed Stock B delivery for tomorrow 07:00.", target: "TANK-B" },
    { id: "dec-05", at: ago(74), by: "dev", text: "Closed the CR-1 door seal repair. Room back to 2.0 °C.", target: "CR-1" },
    { id: "dec-06", at: ago(55), by: "dev", text: "Booked the AMR-08 battery swap for Friday.", target: "AMR-08" },
    { id: "dec-07", at: ago(35), by: "ana", text: "Started loading TRK-1 for Puget Provisions.", target: "TRK-1" },
    { id: "dec-08", at: ago(21), by: "maya", text: "Held the deleafing on G2-R04 until the recount.", target: "G2-R04" },
  ];
}

export type OpsSeed = OpsState;

/** The shared operations data as it is at the start of the demo. */
export function seedOps(): OpsSeed {
  return {
    tasks: tasks(),
    workOrders: workOrders(),
    treatments: treatments(),
    scouting: scouting(),
    crews: CREWS.map((c) => ({ ...c, shift: [...c.shift] as [number, number] })),
    sopRuns: sopRuns(),
    decisions: decisions(),
  };
}
