import { useCallback, useRef, type SetStateAction } from "react";
import { create } from "zustand";

/*
 * What you set on a page (a search, a tab, a half-written form) and find as you left it when you come
 * back from the menu. Kept for the visit, not saved: a reload starts clean.
 */
const useKept = create<{ v: Record<string, unknown> }>(() => ({ v: {} }));

/** useState that survives leaving the page: `const [q, setQ] = usePageState("crops.search", "")`. Keys are `<page>.<name>`; clear a draft by setting it back to its empty value. */
export function usePageState<T>(key: string, initial: T) {
  const first = useRef(initial).current;
  const value = useKept((s) => (key in s.v ? (s.v[key] as T) : first));
  const set = useCallback(
    (next: SetStateAction<T>) =>
      useKept.setState((s) => {
        const was = key in s.v ? (s.v[key] as T) : first;
        return { v: { ...s.v, [key]: typeof next === "function" ? (next as (p: T) => T)(was) : next } };
      }),
    [key, first],
  );
  return [value, set] as const;
}
