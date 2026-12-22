import { type DependencyList, useEffect, useMemo } from "react";

interface Disposable {
  dispose(): void;
}
type Built = Disposable | readonly Built[] | { readonly [k: string]: Built };

function letGo(b: Built) {
  if (typeof (b as Disposable).dispose === "function") (b as Disposable).dispose();
  else Object.values(b).forEach(letGo);
}

/** useMemo for geometry and textures handed to the scene by prop, which three keeps on the GPU until told otherwise: let go when rebuilt or unmounted. */
export function useBuilt<T extends Built>(make: () => T, deps: DependencyList): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const built = useMemo(make, deps);
  useEffect(() => () => letGo(built), [built]);
  return built;
}
