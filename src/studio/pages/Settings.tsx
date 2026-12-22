import { Settings as SettingsIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { SITES, useBarrie, type SiteId } from "@/barrie/store";
import { CLOCK_TABS, SKY_TABS } from "@/hud/SkyChip";
import { clockMode, setClockMode } from "@/lib/clock";
import { useSkyMode } from "@/sim/sky";
import { useTimelineUi } from "@/hud/timeline-ui";
import { moveLuna, useStage, type LunaPlace } from "@/hud/luna-stage";
import { clockNow } from "@/lib/clock";
import { skinById, type Theme } from "@/lib/theme";
import { useComments } from "@/sim/comments";
import { useTwin, type Role } from "@/sim/store";
import { useViews } from "@/sim/views";
import { Btn, Card, Page, SectionTitle, Select, Tabs, Toggle } from "@/studio/kit";
import { useOps } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import { useRecipes } from "@/studio/data/recipes";
import { useHolds } from "@/studio/data/safety";
import { usePeople } from "@/studio/data/people";
import { savePlanned } from "@/studio/data/planning";
import { SHORTCUT_GROUPS, logTable, plural, savedOpsChanges, stamp, taskTable, toCsv, toJson, type Changes, type Table } from "@/studio/data/settings";

/**
 * Settings. Every control changes the app at once; there is no Save. Sections: Appearance, Twin,
 * Luna, Data, and the keyboard list. Alerts are not here: no setting can yet change which alerts
 * raise a toast (that lives in src/hud/Toasts.tsx).
 */

type Format = "csv" | "json";
type Confirm = "clear" | "restart" | null;

const LOOK_TABS: { id: string; label: string }[] = [
  { id: "studio", label: "Studio" },
  { id: "atlas", label: "Atlas" },
];
const THEME_TABS: { id: Theme; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];
const ROLE_TABS: { id: Role; label: string }[] = [
  { id: "GROWER", label: "Adam Greenberg" },
  { id: "MANAGER", label: "Dev Okafor" },
];
const VIEW_TABS: { id: "3d" | "2d"; label: string }[] = [
  { id: "3d", label: "3D" },
  { id: "2d", label: "Plan" },
];
const LUNA_TABS: { id: LunaPlace; label: string }[] = [
  { id: "canvas", label: "On the twin" },
  { id: "side", label: "Side panel" },
];
const FORMAT_TABS: { id: Format; label: string }[] = [
  { id: "csv", label: "CSV" },
  { id: "json", label: "JSON" },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <SectionTitle>{title}</SectionTitle>
      <Card className="px-4">{children}</Card>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-[56px] items-center gap-4 border-b border-line py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] text-ink">{label}</div>
        {hint ? <div className="mt-0.5 text-[12px] leading-snug text-muted">{hint}</div> : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  );
}

function Keycap({ k }: { k: string }) {
  return (
    <kbd className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[min(var(--radius-control),6px)] bg-panel-2 px-1.5 font-mono text-[11.5px] text-ink-2 ring-1 ring-line-2 ring-inset">
      {k}
    </kbd>
  );
}

/** Downloads text as a file straight away. */
function download(name: string, text: string, format: Format) {
  const url = URL.createObjectURL(new Blob([text], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ConfirmBox({ title, lines, action, onAction, onCancel }: { title: string; lines: string[]; action: string; onAction: () => void; onCancel: () => void }) {
  return (
    <Card className="mb-3 bg-panel-2 px-4 py-3">
      <div className="text-[12.5px] font-semibold text-ink-2">{title}</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px] text-ink">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="mt-3 flex justify-end gap-2">
        <Btn onClick={onCancel}>Cancel</Btn>
        <Btn kind="primary" onClick={onAction}>
          {action}
        </Btn>
      </div>
    </Card>
  );
}

export default function Settings() {
  // Appearance
  const skin = useTwin((s) => s.skin);
  const setSkin = useTwin((s) => s.setSkin);
  const theme = useTwin((s) => s.theme);
  const setTheme = useTwin((s) => s.setTheme);
  const timelineOpen = useTimelineUi((s) => s.open);
  const setTimelineOpen = useTimelineUi((s) => s.setOpen);

  // Twin
  const site = useBarrie((s) => s.site);
  const skyMode = useSkyMode((s) => s.mode);
  const setSkyMode = useSkyMode((s) => s.set);
  const setSite = useBarrie((s) => s.setSite);
  const role = useTwin((s) => s.role);
  const setRole = useTwin((s) => s.setRole);
  const camView = useTwin((s) => s.camView);
  const setCamView = useTwin((s) => s.setCamView);
  const layers = useTwin((s) => s.layers);
  const setLayer = useTwin((s) => s.setLayer);

  // Luna
  const lunaAt = useStage((s) => s.at);

  // Data
  const tour = useTwin((s) => s.tour);
  const setTour = useTwin((s) => s.setTour);
  const ops = useOps();
  const drafts = useRecipes((s) => s.drafts);
  const comments = useComments((s) => s.comments);
  const removeNote = useComments((s) => s.remove);
  const [format, setFormat] = usePageState<Format>("settings.format", "csv");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [done, setDone] = useState<string | null>(null);

  const now = clockNow();
  const today = taskTable(ops.tasks, now);
  const log = logTable(ops.decisions, now);
  const ownNotes = comments.filter((c) => c.own);
  const draftCount = Object.keys(drafts).length;
  // Counted from the saved overlay, so it moves with every change the operations store makes.
  const changes: Changes = useMemo(() => ({ ...savedOpsChanges(now), drafts: draftCount, notes: ownNotes.length }), [ops, draftCount, ownNotes.length, now]);
  const anyChange = changes.tasks + changes.other + changes.log + changes.drafts + changes.notes > 0;

  const look = skin === "studio" || skin === "atlas" ? skin : "";
  const lookName = skinById(skin)?.name ?? "Another look";
  const stamped = stamp(now).slice(0, 10);

  const exportTable = (name: string, t: Table) => {
    const file = `luna-${name}-${stamped}.${format}`;
    download(file, format === "csv" ? toCsv(t) : toJson(t), format);
  };

  const pick = (c: Confirm) => {
    setConfirm(c);
    setDone(null);
  };

  const clearChanges = () => {
    if (changes.tasks + changes.other + changes.log > 0) useOps.getState().reset();
    if (changes.drafts > 0) useRecipes.setState({ drafts: {}, working: {} });
    for (const c of ownNotes) removeNote(c.id);
    setConfirm(null);
    setDone("Cleared on this device.");
  };

  const restartDay = () => {
    // Each store resets itself; the twin's reset also clears the Stock B order and the feed lines it left.
    useTwin.getState().reset();
    useOps.getState().reset();
    useHolds.getState().reset();
    usePeople.getState().reset();
    savePlanned([]);
    setConfirm(null);
    setDone("The day has started again.");
  };

  const startTour = () => {
    setTour({ active: true, step: 0 });
  };

  return (
    <Page icon={<SettingsIcon className="size-5" />} title="Settings" meta="Theme, site, data, shortcuts">
      <div className="flex w-full max-w-[760px] flex-col gap-8 px-6 py-6">
        <Section title="Appearance">
          <Row label="Theme" hint={look ? "More themes are under Views and theme." : `Now: ${lookName}. Studio and Atlas are here; the others are under Views and theme.`}>
            <Tabs value={look} onChange={(v) => setSkin(v)} options={LOOK_TABS} label="Theme" />
            <Btn onClick={() => useViews.getState().setOpen(true)}>All themes and saved views</Btn>
          </Row>
          <Row label="Light or dark" hint="Dark suits a control-room wall.">
            <Tabs value={theme} onChange={setTheme} options={THEME_TABS} label="Light or dark" />
          </Row>
          <Row label="Timeline bar" hint="The time bar with past and coming days.">
            <Toggle checked={timelineOpen} onChange={setTimelineOpen} label="Timeline bar" />
          </Row>
        </Section>

        <Section title="Twin">
          <Row label="Site" hint={SITES.find((s) => s.id === site)?.sub}>
            <Select value={site} onChange={(v) => setSite(v as SiteId)} options={SITES.map((s) => ({ value: s.id, label: s.name }))} label="Site" />
          </Row>
          <Row label="Viewing as" hint="Your name on tasks, notes and approvals.">
            <Tabs value={role} onChange={setRole} options={ROLE_TABS} label="Viewing as" />
          </Row>
          <Row label="View" hint="Plan looks straight down at the site.">
            <Tabs value={camView} onChange={setCamView} options={VIEW_TABS} label="View" />
          </Row>
          <Row label="Labels" hint="Names on the spaces and equipment.">
            <Toggle checked={layers.labels} onChange={(v) => setLayer("labels", v)} label="Labels" />
          </Row>
          <Row label="Material flows" hint="Shows material moving between places.">
            <Toggle checked={layers.flows} onChange={(v) => setLayer("flows", v)} label="Material flows" />
          </Row>
        </Section>

        <Section title="Sun, weather and clock">
          <Row label="Light the twin with" hint="The real sun and weather at the site, or the look's own steady light.">
            <Tabs value={skyMode} onChange={setSkyMode} options={SKY_TABS.map((o) => ({ id: o.value, label: o.label }))} label="Light the twin with" />
          </Row>
          <Row label="Clock" hint="The demo day always opens mid-morning. Changing this reopens the twin.">
            <Tabs value={clockMode} onChange={setClockMode} options={CLOCK_TABS.map((o) => ({ id: o.value, label: o.label }))} label="Clock" />
          </Row>
        </Section>

        <Section title="Luna">
          <Row label="Where Luna answers" hint={skin === "atlas" ? "Her answers open over the twin, or in the side panel." : "Used in Atlas. Switch the look to see it."}>
            <Tabs value={lunaAt} onChange={(v) => moveLuna(v)} options={LUNA_TABS} label="Where Luna answers" />
          </Row>
        </Section>

        <Section title="Data">
          <Row label="Export format" hint="Applies to both downloads below.">
            <Tabs value={format} onChange={setFormat} options={FORMAT_TABS} label="Export format" />
          </Row>
          <Row label="Today's tasks" hint={`${plural(today.rows.length, "task")} due today`}>
            <Btn onClick={() => exportTable("tasks", today)} disabled={!today.rows.length}>
              Download
            </Btn>
          </Row>
          <Row label="Today's log" hint={`${plural(log.rows.length, "entry", "entries")} logged today`}>
            <Btn onClick={() => exportTable("log", log)} disabled={!log.rows.length}>
              Download
            </Btn>
          </Row>

          <Row
            label="Clear what changed on this device"
            hint={anyChange ? "Tasks, work orders, the log, recipe drafts and team notes you saved here." : "Nothing has changed on this device."}
          >
            {confirm !== "clear" ? (
              <Btn onClick={() => pick("clear")} disabled={!anyChange}>
                Clear
              </Btn>
            ) : null}
          </Row>
          {confirm === "clear" ? (
            <ConfirmBox
              title="This removes"
              lines={[
                changes.tasks ? `${plural(changes.tasks, "task")} you added or changed` : "",
                changes.other ? `${plural(changes.other, "change")} to work orders, treatments, scouting, crews and procedure runs` : "",
                changes.log ? plural(changes.log, "log line") : "",
                changes.drafts ? plural(changes.drafts, "recipe draft") : "",
                changes.notes ? `${plural(changes.notes, "team note")} you wrote` : "",
              ].filter(Boolean)}
              action="Clear these"
              onAction={clearChanges}
              onCancel={() => setConfirm(null)}
            />
          ) : null}

          <Row label="Start the day again" hint="The twin goes back to its first view, and the day's records go back to the start.">
            {confirm !== "restart" ? <Btn onClick={() => pick("restart")}>Restart</Btn> : null}
          </Row>
          {confirm === "restart" ? (
            <ConfirmBox
              title="This resets"
              lines={[
                "The camera, the selection, pinned metrics and the conversation with Luna",
                "Tasks, work orders, treatments, scouting, crews, procedure runs and the log",
                "Food-safety holds, people marked out today and planned sowings",
                "Stock B and other orders placed in the twin",
              ]}
              action="Start the day again"
              onAction={restartDay}
              onCancel={() => setConfirm(null)}
            />
          ) : null}

          <Row label="Guided demo" hint="Walks through the twin one step at a time.">
            {tour.active ? (
              <Btn onClick={() => setTour({ active: false })}>Exit guided demo</Btn>
            ) : (
              <Btn kind="primary" onClick={startTour}>
                Start
              </Btn>
            )}
          </Row>
          {done ? (
            <div role="status" className="py-2.5 text-[12.5px] text-muted">
              {done}
            </div>
          ) : null}
        </Section>

        <section>
          <SectionTitle>Keyboard</SectionTitle>
          <div className="grid items-start gap-4 @min-[640px]:grid-cols-2">
            {[SHORTCUT_GROUPS.slice(0, 2), SHORTCUT_GROUPS.slice(2)].map((col, ci) => (
              <div key={ci} className="flex flex-col gap-4">
                {col.map((g) => (
                  <Card key={g.title} className="px-4 py-3">
                    <div className="pb-1 text-[12px] font-semibold text-ink-2">{g.title}</div>
                    {g.rows.map((r, i) => (
                      <div key={i} className="flex min-h-[32px] items-center justify-between gap-4 border-b border-line py-1.5 last:border-b-0">
                        <span className="min-w-0">
                          <span className="block text-[12.5px] text-muted">{r.label}</span>
                          {r.note ? <span className="block pt-0.5 text-[11.5px] leading-snug text-muted">{r.note}</span> : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {r.keys.map((k) => (
                            <Keycap key={k} k={k} />
                          ))}
                        </span>
                      </div>
                    ))}
                  </Card>
                ))}
              </div>
            ))}
          </div>
        </section>
      </div>
    </Page>
  );
}
