/**
 * `?preview`: the twin as a live preview inside another page (the hero on seanmuliro.com/work).
 * It opens in full screen (focus mode: only the top bar and time bar), with no welcome card,
 * no Exit full screen pill and no small-screen poster. While the visitor uses it, it tells the
 * page around it ("luna-twin:interact"), so that page can open the full demo.
 */
export const PREVIEW = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("preview");

export function tellParentOnUse() {
  if (!PREVIEW || window.parent === window) return;
  let last = 0;
  const ping = () => {
    const now = performance.now();
    if (now - last < 120) return;
    last = now;
    window.parent.postMessage({ type: "luna-twin:interact" }, "*");
  };
  const opts = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", ping, opts);
  window.addEventListener("pointermove", (e) => { if (e.buttons || e.pointerType !== "mouse") ping(); }, opts);
  window.addEventListener("wheel", ping, opts);
  window.addEventListener("keydown", ping, opts);
}
