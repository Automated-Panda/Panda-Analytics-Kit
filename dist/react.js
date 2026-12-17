"use client";
import { useEffect } from "react";
import { startCounting } from "./beacon.js";
/**
 * Put once in the root layout. Sends one visit when a person first moves, taps, scrolls or types,
 * then one page view per page they move to. Renders nothing. `?count=off` on any page keeps this
 * browser out for good; `?count=on` lets it back in.
 */
export function CountVisit({ exclude = false, endpoint }) {
    useEffect(() => {
        // window.fetch is called as win.fetch(), so `this` is still window.
        return startCounting(window, { exclude, endpoint });
    }, [exclude, endpoint]);
    return null;
}
