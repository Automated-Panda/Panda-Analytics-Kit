// The browser half: reports a visit once a person has used the page, and each page they move to after
// that. Framework-free, against a small slice of `window`, so tests can drive it with a fake.

/** What only a person at the page does. Scrolling alone isn't here: a page can scroll itself. */
export const SIGNS = ["pointermove", "pointerdown", "touchstart", "wheel", "keydown"] as const;

/** localStorage key that keeps this browser out of the count (`?count=off`). */
export const OPT_OUT_KEY = "panda-stats-dont-count";

/** The parts of `window` the beacon touches. */
export type BeaconWindow = {
  addEventListener(type: string, listener: (e: Event) => void, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: (e: Event) => void, options?: EventListenerOptions | boolean): void;
  location: { pathname: string; search: string };
  document: { referrer: string };
  navigator: { webdriver?: boolean; sendBeacon?: (url: string, data?: BodyInit | null) => boolean };
  localStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  history?: { pushState: History["pushState"]; replaceState: History["replaceState"] };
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
export function optedOut(win: Pick<BeaconWindow, "location" | "localStorage">, exclude = false): boolean {
  try {
    const store = win.localStorage;
    if (!store) return exclude;
    const choice = new URLSearchParams(win.location.search).get("count");
    if (choice === "off" || exclude) store.setItem(OPT_OUT_KEY, "1");
    else if (choice === "on") store.removeItem(OPT_OUT_KEY);
    return store.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return exclude;
  }
}

/** The beacon's body: the path, the referring host only, and the UTM tags. Never the query string. */
export function visitBody(win: Pick<BeaconWindow, "location" | "document">): string {
  const q = new URLSearchParams(win.location.search);
  let referrer: string | null = null;
  try {
    referrer = win.document.referrer ? new URL(win.document.referrer).hostname : null;
  } catch {
    referrer = null;
  }
  const tag = (k: string) => q.get(k) || undefined;
  return JSON.stringify({
    path: win.location.pathname,
    referrer,
    utm: { source: tag("utm_source"), medium: tag("utm_medium"), campaign: tag("utm_campaign") },
  });
}

function send(win: BeaconWindow, endpoint: string): void {
  const body = visitBody(win);
  try {
    if (win.navigator.sendBeacon?.(endpoint, body)) return;
  } catch {
    // Fall through to fetch.
  }
  try {
    void win.fetch?.(endpoint, { method: "POST", body, keepalive: true, credentials: "same-origin" }).catch(() => {});
  } catch {
    // A visit that can't be counted never touches the page.
  }
}

/**
 * Starts listening. Returns a stop function (for React's effect cleanup). Does nothing for a
 * webdriver-driven browser or one that opted out.
 */
export function startCounting(win: BeaconWindow, options: BeaconOptions = {}): () => void {
  const endpoint = options.endpoint ?? "/api/visit";
  if (optedOut(win, options.exclude) || win.navigator.webdriver) return () => {};

  let someone = false;
  let lastPath = win.location.pathname;
  const capture = { capture: true, passive: true } as const;

  const stopSigns = () => SIGNS.forEach((s) => win.removeEventListener(s, seen, true));
  function seen(e: Event) {
    if (!e.isTrusted) return; // made up by a script
    stopSigns();
    someone = true;
    lastPath = win.location.pathname;
    send(win, endpoint);
  }
  SIGNS.forEach((s) => win.addEventListener(s, seen, capture));

  // Client-side navigation: each new path counts as a page view once someone is known to be there.
  const changed = () => {
    const path = win.location.pathname;
    if (path === lastPath) return;
    lastPath = path;
    if (someone) send(win, endpoint);
  };
  const history = win.history;
  const originalPush = history?.pushState;
  const originalReplace = history?.replaceState;
  if (history && originalPush && originalReplace) {
    history.pushState = function (this: History, ...args: Parameters<History["pushState"]>) {
      originalPush.apply(this, args);
      changed();
    };
    history.replaceState = function (this: History, ...args: Parameters<History["replaceState"]>) {
      originalReplace.apply(this, args);
      changed();
    };
  }
  win.addEventListener("popstate", changed);

  return () => {
    stopSigns();
    win.removeEventListener("popstate", changed);
    if (history && originalPush && originalReplace) {
      history.pushState = originalPush;
      history.replaceState = originalReplace;
    }
  };
}
