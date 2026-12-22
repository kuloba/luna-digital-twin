import { Children, startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import { useTwinLoad } from "@/lib/twin-load";

/**
 * Mounts its children one after another instead of all at once, with a gap between them in which the
 * page on top can scroll, type and paint. Building the whole campus in one go holds the browser for
 * a second or more; in steps, and as a transition (which React itself breaks up between components),
 * no single wait is long. With `step` off everything mounts together.
 */
export function Stages({ step, onDone, children }: { step: boolean; onDone: () => void; children: ReactNode }) {
  const parts = Children.toArray(children);
  // Decided once: a scene that began in steps finishes in steps, also when the twin is opened half way.
  const stepping = useRef(step).current;
  const [n, setN] = useState(stepping ? 0 : parts.length);
  const total = parts.length;

  useEffect(() => {
    if (!stepping) return;
    useTwinLoad.setState({ parts: n, of: total });
    if (n >= total) return onDone();
    // A timer rather than an animation frame, so a tab opened in the background gets there too.
    const t = window.setTimeout(() => startTransition(() => setN(n + 1)), 24);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, total, stepping]);

  return <>{parts.slice(0, n)}</>;
}
