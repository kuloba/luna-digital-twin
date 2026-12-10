import { useEffect, useReducer, useState } from "react";
import { onTune, resetTune, setTune, SHIPPED, tune, tuneEdited, TUNE_META, type TuneKey } from "@/lib/graphiteTune";
import { useTwin } from "@/sim/store";

/**
 * A small floating tuner for Graphite's canvas frame (per user, 2026-12-10). Open it with ?tune in the URL or
 * Shift+Option+T (Shift+Alt+T); close with the same keys or its X. Each setting has a zoomed-out and a
 * zoomed-in slider; the live value (blended at the current zoom) is shown beside them. "Copy values" puts
 * the numbers on the clipboard to send back. Edits stick in this browser until "Reset to shipped".
 */
export function GraphiteTuner() {
  const [open, setOpen] = useState(() => typeof location !== "undefined" && new URLSearchParams(location.search).has("tune"));
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [copied, setCopied] = useState(false);
  const skin = useTwin((s) => s.skin);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && e.altKey && e.code === "KeyT") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => onTune(redraw), []);
  // The live zoom changes every frame; refresh the readout a few times a second while open.
  useEffect(() => {
    if (!open) return;
    const t = setInterval(redraw, 200);
    return () => clearInterval(t);
  }, [open]);

  if (!open) return null;

  const values = () => {
    const fmt = (o: Record<TuneKey, number>) => Object.fromEntries(TUNE_META.map((m) => [m.key, +o[m.key].toFixed(3)]));
    return JSON.stringify({ zoomedOut: fmt(tune.out), zoomedIn: fmt(tune.in) }, null, 1);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(values());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* the textarea below still shows them */
    }
  };

  const z = tune.zoom;
  const groups = [...new Set(TUNE_META.map((m) => m.group))];
  const shown = (v: number, step: number) => (step >= 1 ? v.toFixed(0) : step >= 0.1 ? v.toFixed(1) : v.toFixed(2));

  return (
    <div
      data-graphite-tuner
      className="pointer-events-auto fixed left-4 top-20 z-[100] w-[460px] max-h-[calc(100vh-96px)] overflow-y-auto rounded-xl border border-white/10 bg-[rgb(18_18_20/0.92)] p-3 font-sans text-[12px] text-zinc-200 shadow-2xl backdrop-blur-md"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center gap-2">
        <div className="font-medium text-zinc-50">Graphite frame tuner</div>
        <div className="ml-auto font-mono text-[11px] text-zinc-400">zoom {z.toFixed(2)}</div>
        <button type="button" aria-label="Close tuner" className="rounded px-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100" onClick={() => setOpen(false)}>
          ✕
        </button>
      </div>
      {skin !== "graphite" ? <div className="mb-2 rounded bg-amber-500/15 px-2 py-1 text-amber-200">Switch to the Graphite theme to see these.</div> : null}
      <div className="mb-1 grid grid-cols-[1fr_96px_96px_40px] gap-x-2 text-[10.5px] uppercase tracking-wide text-zinc-500">
        <span>0 = zoomed out · 1 = in</span>
        <span className={z < 0.5 ? "text-zinc-200" : ""}>Zoomed out</span>
        <span className={z >= 0.5 ? "text-zinc-200" : ""}>Zoomed in</span>
        <span className="text-right">Now</span>
      </div>
      {groups.map((g) => (
        <div key={g} className="mt-2">
          <div className="mb-1 text-[11px] font-medium text-zinc-400">{g}</div>
          {TUNE_META.filter((m) => m.group === g).map((m) => (
            <div key={m.key} className="grid grid-cols-[1fr_96px_96px_40px] items-center gap-x-2 py-0.5">
              <span className="truncate" title={m.label}>
                {m.label}
                {m.unit ? <span className="text-zinc-500"> {m.unit}</span> : null}
              </span>
              {(["out", "in"] as const).map((w) => (
                <label key={w} className="flex items-center gap-1">
                  <input
                    type="range"
                    min={m.min}
                    max={m.max}
                    step={m.step}
                    value={tune[w][m.key]}
                    onChange={(e) => setTune(w, m.key, +e.target.value)}
                    className="h-1 w-[58px] accent-zinc-200"
                  />
                  <span className={`w-[34px] text-right font-mono text-[11px] ${tune[w][m.key] !== SHIPPED[w][m.key] ? "text-sky-300" : "text-zinc-400"}`}>{shown(tune[w][m.key], m.step)}</span>
                </label>
              ))}
              <span className="text-right font-mono text-[11px] text-zinc-500">{shown(tune.live[m.key], m.step)}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="mt-3 flex gap-2">
        <button type="button" className="rounded-md bg-zinc-100 px-2.5 py-1 font-medium text-zinc-900 hover:bg-white" onClick={copy}>
          {copied ? "Copied" : "Copy values"}
        </button>
        <button type="button" className="rounded-md px-2.5 py-1 text-zinc-300 hover:bg-white/10" onClick={resetTune}>
          Reset to shipped
        </button>
        {tuneEdited() ? <span className="ml-auto self-center text-[11px] text-sky-300">edited (blue)</span> : null}
      </div>
      <textarea readOnly value={values()} className="mt-2 h-24 w-full resize-none rounded bg-black/40 p-2 font-mono text-[10.5px] text-zinc-400" onFocus={(e) => e.currentTarget.select()} />
    </div>
  );
}
