"use client";

import { useEffect } from "react";
import { startCounting, type BeaconWindow } from "./beacon.js";

export type CountVisitProps = {
  /** True for a signed-in admin: never counted, and remembered in this browser after signing out. */
  exclude?: boolean;
  /** Where visitHandler answers. Default "/api/visit". */
  endpoint?: string;
};

/**
 * Put once in the root layout. Sends one visit when a person first moves, taps, scrolls or types,
 * then one page view per page they move to. Renders nothing. `?count=off` on any page keeps this
 * browser out for good; `?count=on` lets it back in.
 */
export function CountVisit({ exclude = false, endpoint }: CountVisitProps): null {
  useEffect(() => {
    // window.fetch is called as win.fetch(), so `this` is still window.
    return startCounting(window as unknown as BeaconWindow, { exclude, endpoint });
  }, [exclude, endpoint]);
  return null;
}
