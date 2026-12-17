// The browser half: reports a visit once a person has used the page, and each page they move to after
// that. Framework-free, against a small slice of `window`, so tests can drive it with a fake.
/** What only a person at the page does. Scrolling alone isn't here: a page can scroll itself. */
export const SIGNS = ["pointermove", "pointerdown", "touchstart", "wheel", "keydown"];
/** localStorage key that keeps this browser out of the count (`?count=off`). */
export const OPT_OUT_KEY = "panda-stats-dont-count";
/**
 * Reads `?count=off` / `?count=on` and the stored choice. `exclude` stores "off" too. True when this
 * browser must not be counted. Storage that throws (Safari private mode, blocked) counts as not opted out.
 */
export function optedOut(win, exclude = false) {
    try {
        const store = win.localStorage;
        if (!store)
            return exclude;
        const choice = new URLSearchParams(win.location.search).get("count");
        if (choice === "off" || exclude)
            store.setItem(OPT_OUT_KEY, "1");
        else if (choice === "on")
            store.removeItem(OPT_OUT_KEY);
        return store.getItem(OPT_OUT_KEY) === "1";
    }
    catch {
        return exclude;
    }
}
/** The beacon's body: the path, the referring host only, and the UTM tags. Never the query string. */
export function visitBody(win) {
    const q = new URLSearchParams(win.location.search);
    let referrer = null;
    try {
        referrer = win.document.referrer ? new URL(win.document.referrer).hostname : null;
    }
    catch {
        referrer = null;
    }
    const tag = (k) => q.get(k) || undefined;
    return JSON.stringify({
        path: win.location.pathname,
        referrer,
        utm: { source: tag("utm_source"), medium: tag("utm_medium"), campaign: tag("utm_campaign") },
    });
}
function send(win, endpoint) {
    const body = visitBody(win);
    try {
        if (win.navigator.sendBeacon?.(endpoint, body))
            return;
    }
    catch {
        // Fall through to fetch.
    }
    try {
        void win.fetch?.(endpoint, { method: "POST", body, keepalive: true, credentials: "same-origin" }).catch(() => { });
    }
    catch {
        // A visit that can't be counted never touches the page.
    }
}
/**
 * Starts listening. Returns a stop function (for React's effect cleanup). Does nothing for a
 * webdriver-driven browser or one that opted out.
 */
export function startCounting(win, options = {}) {
    const endpoint = options.endpoint ?? "/api/visit";
    if (optedOut(win, options.exclude) || win.navigator.webdriver)
        return () => { };
    let someone = false;
    let lastPath = win.location.pathname;
    const capture = { capture: true, passive: true };
    const stopSigns = () => SIGNS.forEach((s) => win.removeEventListener(s, seen, true));
    function seen(e) {
        if (!e.isTrusted)
            return; // made up by a script
        stopSigns();
        someone = true;
        lastPath = win.location.pathname;
        send(win, endpoint);
    }
    SIGNS.forEach((s) => win.addEventListener(s, seen, capture));
    // Client-side navigation: each new path counts as a page view once someone is known to be there.
    const changed = () => {
        const path = win.location.pathname;
        if (path === lastPath)
            return;
        lastPath = path;
        if (someone)
            send(win, endpoint);
    };
    const history = win.history;
    const originalPush = history?.pushState;
    const originalReplace = history?.replaceState;
    if (history && originalPush && originalReplace) {
        history.pushState = function (...args) {
            originalPush.apply(this, args);
            changed();
        };
        history.replaceState = function (...args) {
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
