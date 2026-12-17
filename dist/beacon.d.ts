/** What only a person at the page does. Scrolling alone isn't here: a page can scroll itself. */
export declare const SIGNS: readonly ["pointermove", "pointerdown", "touchstart", "wheel", "keydown"];
/** localStorage key that keeps this browser out of the count (`?count=off`). */
export declare const OPT_OUT_KEY = "panda-stats-dont-count";
/** The parts of `window` the beacon touches. */
export type BeaconWindow = {
    addEventListener(type: string, listener: (e: Event) => void, options?: AddEventListenerOptions | boolean): void;
    removeEventListener(type: string, listener: (e: Event) => void, options?: EventListenerOptions | boolean): void;
    location: {
        pathname: string;
        search: string;
    };
    document: {
        referrer: string;
    };
    navigator: {
        webdriver?: boolean;
        sendBeacon?: (url: string, data?: BodyInit | null) => boolean;
    };
    localStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
    history?: {
        pushState: History["pushState"];
        replaceState: History["replaceState"];
    };
    fetch?: typeof fetch;
};
export type BeaconOptions = {
    /** Don't count this browser, and remember that (an admin signed in now is still an admin signed out later). */
    exclude?: boolean;
    /** Where visitHandler answers. Default "/api/visit". */
    endpoint?: string;
};
/**
 * Reads `?count=off` / `?count=on` and the stored choice. `exclude` stores "off" too. True when this
 * browser must not be counted. Storage that throws (Safari private mode, blocked) counts as not opted out.
 */
export declare function optedOut(win: Pick<BeaconWindow, "location" | "localStorage">, exclude?: boolean): boolean;
/** The beacon's body: the path, the referring host only, and the UTM tags. Never the query string. */
export declare function visitBody(win: Pick<BeaconWindow, "location" | "document">): string;
/**
 * Starts listening. Returns a stop function (for React's effect cleanup). Does nothing for a
 * webdriver-driven browser or one that opted out.
 */
export declare function startCounting(win: BeaconWindow, options?: BeaconOptions): () => void;
