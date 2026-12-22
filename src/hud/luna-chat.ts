import { clockNow } from "@/lib/clock";
import { answerTarget, findId, PRESETS, reply } from "@/sim/luna";
import { msgId, threads, type LunaThread, type ThreadMessage } from "@/sim/luna-threads";
import { twin, useTwin, type LunaTarget } from "@/sim/store";
import { batchHome as homeOf, beginTalk, endTalk, firstStop, goTo, lunaPlace, stage, stopsIn, useStage, wordAt } from "./luna-stage";
import { textLength } from "./RichText";

/**
 * Ask Luna: posts the user's prompt, shows a short "reading the twin" beat,
 * then types the answer out. Answers are composed from live sim state.
 *
 * Every conversation is a thread about one place or thing (or the whole
 * site). Once Luna's answer is written out, the thread is pinned on that
 * place or thing in the twin. A follow-up from the panel continues the open
 * thread; a new question about the same thing continues its open thread too.
 *
 * While she answers, the thing the question is about plays a scan in the twin
 * (src/scene/LunaScan.tsx) in Luna's amber: a sweep up an object, a light
 * curtain across a place. With something to scan she reads for 4 s (about two
 * passes of the sweep) before words appear, and the scan holds 2 s after the
 * last word before it fades.
 */
export function askLuna(prompt: string, opts: { open?: boolean; followUp?: boolean; about?: string } = {}) {
  const st = twin();
  if (opts.open !== false) present();
  const T = threads();
  // A question asked on a thing without naming it ("why?") is about that thing.
  const about = opts.about && !findId(prompt, st.sim) && !PRESETS.some((p) => p.prompt === prompt) ? opts.about : undefined;
  const subject = about && about !== st.selectedId ? { target: about } : subjectOf(prompt);
  const active = T.threads.find((t) => t.id === T.activeId);
  const user: ThreadMessage = { id: msgId(), role: "user", text: prompt, at: stamp() };
  let threadId: string;
  const into = opts.followUp && active ? active : T.threads.find((t) => !t.resolved && t.target === subject.target && t.spot === subject.spot && subject.target !== "SITE");
  if (into) {
    threadId = into.id;
    if (T.activeId !== into.id) showThread(into);
    T.append(into.id, user);
    T.setActive(into.id);
  } else {
    // A new subject starts a new thread; the one before stays pinned where it was asked.
    st.clearChat();
    threadId = T.start({ ...subject, title: prompt }, user);
  }
  st.pushChat({ role: "user", text: prompt });
  const id = st.pushChat({ role: "luna", text: "", shown: 0 });
  const n = ++askN;
  const scan = scanTarget(prompt, subject);
  useTwin.setState({ lunaTarget: scan ? { ...scan, n } : undefined });
  if (stage().talk) useStage.setState({ phase: "reading" });
  window.setTimeout(() => {
    const s = twin();
    const r = reply(about ? `${prompt} ${about}` : prompt, s.sim, s.role);
    const total = textLength(r.text);
    // The page a reply points to rides on the message: the panel and the canvas show it as one button under the answer.
    const pageLink = r.page ? { page: r.page } : {};
    s.updateChat(id, { text: r.text, alertId: r.alertId, shown: 0, ...pageLink });
    // Reveal by wall-clock time, not by timer ticks, so a busy main thread
    // (WebGL + 1 Hz sim) never slows the answer down — it lands in ~1–2 s.
    // Over the canvas she writes a little slower, so her cursor can visit each thing as she names it.
    const stops = stage().talk ? stopsIn(r.text, s.sim, subject.target === "SITE" ? undefined : subject.batch ?? subject.target) : [];
    const duration = Math.max(Math.min(2000, Math.max(800, total * 6)), Math.min(stops.length, 6) * 650);
    if (n === askN && stage().talk) useStage.setState({ phase: "writing", stops });
    const start = performance.now();
    const iv = window.setInterval(() => {
      const shown = Math.min(total, Math.ceil((total * (performance.now() - start)) / duration));
      twin().updateChat(id, { shown });
      if (n === askN && stage().talk) {
        const word = wordAt(r.text, shown, twin().sim);
        if (word !== stage().word) useStage.setState({ word });
      }
      if (shown >= total) {
        window.clearInterval(iv);
        // The answer is written: it joins the thread, and the thread's pin lands on the twin.
        threads().append(threadId, { id: msgId(), role: "luna", text: r.text, at: stamp(), ...(r.alertId ? { alertId: r.alertId } : {}), ...pageLink });
        // Then she settles on the first thing she named, unless the viewer has picked something meanwhile.
        if (n === askN && stage().talk) {
          useStage.setState({ phase: "idle", word: undefined });
          if (!stage().own) goTo(firstStop());
        }
        // Hold the scan a beat past the last word, so it reads as "done", not "cut off".
        window.setTimeout(() => {
          if (twin().lunaTarget?.n === n) useTwin.setState({ lunaTarget: undefined });
        }, 2000);
      }
    }, 30);
  }, scan ? 4000 : 700);
  return id;
}

let askN = 0;

/** Bring the conversation up where Luna lives: over the canvas or in the side panel (Atlas), else the info panel. */
function present() {
  const st = twin();
  const at = lunaPlace();
  if (at === "canvas") return beginTalk();
  st.setRightPanel("luna");
  if (at === "side" && st.panelCollapsed) st.setPanelCollapsed(false);
}

/**
 * What the twin scans while Luna answers. The thread's own subject when it has
 * one (the same place or thing its pin lands on; a batch lights all the kit it
 * sits in). Questions pinned to the whole site still scan where the answer
 * comes from: pests and yield read the glasshouse, tanks the utilities yard.
 */
function scanTarget(prompt: string, subject: Pick<LunaThread, "target" | "batch">): Omit<LunaTarget, "n"> | undefined {
  const s = twin();
  const topic = answerTarget(prompt, s.sim, "SITE");
  if (subject.batch && topic?.kind === "asset") return topic;
  if (subject.target === "SITE") return topic;
  if (s.sim.assets[subject.target]) return { kind: "asset", ids: [subject.target] };
  return { kind: "zone", ids: [subject.target] };
}

/** Demo-clock time for thread stamps (the same clock the notes use). */
const stamp = () => clockNow();

/** What a question is about: an ID it names, else what the viewer has picked, else the site. */
export function subjectOf(prompt: string): Pick<LunaThread, "target" | "spot" | "batch"> {
  const s = twin();
  const hit = findId(prompt, s.sim)?.[1];
  if (hit) {
    if (s.sim.batches[hit]) return { target: batchHome(hit) ?? "SITE", batch: hit };
    return { target: hit, ...(s.plantId?.startsWith(hit) && s.selectedId === hit ? { spot: s.plantId } : {}) };
  }
  // The stock questions are about the whole operation, whatever happens to be picked.
  if (PRESETS.some((p) => p.prompt === prompt)) return { target: "SITE" };
  if (s.plantId && s.selectedId && s.plantId.startsWith(s.selectedId)) return { target: s.selectedId, spot: s.plantId };
  if (s.batchPicked) return { target: batchHome(s.batchId) ?? "SITE", batch: s.batchId };
  if (s.selectedId) return { target: s.selectedId };
  if (s.focus !== "SITE") return { target: s.focus };
  return { target: "SITE" };
}

/** Where a batch is now: the first asset of its active stop. */
const batchHome = (id: string) => homeOf(id, twin().sim);

/** Put a saved thread in the Ask Luna panel. */
function showThread(t: LunaThread) {
  twin().setChat(t.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, at: m.at, ...(m.alertId ? { alertId: m.alertId } : {}), ...(m.page ? { page: m.page } : {}), ...(m.system ? { system: true } : {}) })));
}

/** Open a thread in the right panel's Ask Luna tab, where the conversation carries on. */
export function openThread(id: string, opts: { fly?: boolean } = {}) {
  const T = threads();
  const t = T.threads.find((x) => x.id === id);
  if (!t) return;
  showThread(t);
  T.setActive(id);
  const st = twin();
  if (lunaPlace() === "canvas") {
    beginTalk();
    const last = [...t.messages].reverse().find((m) => m.role === "luna" && !m.system);
    useStage.setState({ phase: "idle", stops: stopsIn(last?.text ?? "", st.sim, t.target === "SITE" ? undefined : t.target) });
    return goTo(0, opts);
  }
  if (opts.fly && t.target !== "SITE") {
    if (st.sim.assets[t.target]) st.select(t.target, { fly: true });
    else st.flyToZone(t.target as never);
  }
  // The panel opens from whatever state it is folded into.
  st.setRightPanel("luna");
  if (st.rpMode !== "full") st.setRpMode("full");
  if (st.panelCollapsed) st.setPanelCollapsed(false);
  if (st.sheet === "peek") st.setSheet("half");
}

/** A fresh conversation: the panel empties, every thread stays where it is. */
export function newConversation() {
  threads().setActive(undefined);
  twin().clearChat();
}

/** Luna adds a line to a thread (and to the panel, if it is the one open). */
export function lunaSays(threadId: string, text: string) {
  const m: ThreadMessage = { id: msgId(), role: "luna", text, at: stamp(), system: true };
  threads().append(threadId, m);
  if (threads().activeId === threadId) {
    const chat = twin().chat;
    twin().setChat([...chat, { id: m.id, role: "luna", text, at: m.at, system: true }]);
  }
}

/** Close the conversation: its thread stays pinned on the twin and in the inbox. */
export function endConversation() {
  newConversation();
  endTalk();
}
