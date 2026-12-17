import { describe, expect, it, vi } from "vitest";
import { OPT_OUT_KEY, optedOut, startCounting, visitBody, type BeaconWindow } from "../src/beacon.js";

function fakeWindow(opts: { search?: string; referrer?: string; webdriver?: boolean; beacon?: boolean; storage?: "ok" | "throws" | "none" } = {}) {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const store = new Map<string, string>();
  const sent: { via: string; url: string; body: string }[] = [];
  const location = { pathname: "/", search: opts.search ?? "" };
  const storage =
    opts.storage === "none"
      ? undefined
      : opts.storage === "throws"
        ? {
            getItem: () => {
              throw new Error("blocked");
            },
            setItem: () => {
              throw new Error("blocked");
            },
            removeItem: () => {},
          }
        : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const history = {
    pushState: vi.fn((_s: unknown, _t: string, url?: string | URL | null) => {
      if (url) location.pathname = String(url);
    }),
    replaceState: vi.fn((_s: unknown, _t: string, url?: string | URL | null) => {
      if (url) location.pathname = String(url);
    }),
  };
  const win: BeaconWindow = {
    addEventListener: (t, l) => void (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(l),
    removeEventListener: (t, l) => void listeners.get(t)?.delete(l),
    location,
    document: { referrer: opts.referrer ?? "" },
    navigator: {
      webdriver: opts.webdriver ?? false,
      sendBeacon: (url, data) => {
        if (opts.beacon === false) return false;
        sent.push({ via: "beacon", url, body: String(data) });
        return true;
      },
    },
    localStorage: storage,
    history: history as unknown as BeaconWindow["history"],
    fetch: vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ via: "fetch", url: String(url), body: String(init?.body) });
      expect(init?.keepalive).toBe(true);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch,
  };
  const fire = (type: string, isTrusted = true) => {
    for (const l of [...(listeners.get(type) ?? [])]) l({ type, isTrusted } as Event);
  };
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { win, fire, sent, store, location, history, count };
}

describe("startCounting", () => {
  it("sends nothing until a person does something, then one visit", () => {
    const f = fakeWindow({ search: "?utm_source=newsletter&email=a@b.c", referrer: "https://www.google.com/search?q=secret" });
    startCounting(f.win);
    expect(f.sent).toHaveLength(0);
    f.fire("pointermove");
    f.fire("keydown");
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]!.url).toBe("/api/visit");
    const body = JSON.parse(f.sent[0]!.body);
    expect(body).toEqual({ path: "/", referrer: "www.google.com", utm: { source: "newsletter" } });
    expect(f.sent[0]!.body).not.toContain("email");
    expect(f.sent[0]!.body).not.toContain("secret");
  });

  it("ignores events a script made", () => {
    const f = fakeWindow();
    startCounting(f.win);
    f.fire("pointerdown", false);
    expect(f.sent).toHaveLength(0);
  });

  it("does nothing under webdriver", () => {
    const f = fakeWindow({ webdriver: true });
    startCounting(f.win);
    f.fire("pointermove");
    expect(f.sent).toHaveLength(0);
    expect(f.count()).toBe(0);
  });

  it("falls back to fetch keepalive when sendBeacon refuses", () => {
    const f = fakeWindow({ beacon: false });
    startCounting(f.win, { endpoint: "/x/visit" });
    f.fire("touchstart");
    expect(f.sent).toEqual([expect.objectContaining({ via: "fetch", url: "/x/visit" })]);
  });

  it("counts each new page after the first interaction, and none before it", () => {
    const f = fakeWindow();
    startCounting(f.win);
    f.win.history!.pushState(null, "", "/early");
    expect(f.sent).toHaveLength(0);
    f.fire("wheel");
    f.win.history!.pushState(null, "", "/pricing");
    f.win.history!.replaceState(null, "", "/pricing");
    f.location.pathname = "/back";
    f.fire("popstate");
    expect(f.sent.map((s) => JSON.parse(s.body).path)).toEqual(["/early", "/pricing", "/back"]);
  });

  it("puts everything back when stopped", () => {
    const f = fakeWindow();
    const push = f.win.history!.pushState;
    const stop = startCounting(f.win);
    expect(f.win.history!.pushState).not.toBe(push);
    stop();
    expect(f.win.history!.pushState).toBe(push);
    expect(f.count()).toBe(0);
  });
});

describe("opting out", () => {
  it("?count=off keeps this browser out for good, ?count=on lets it back", () => {
    const f = fakeWindow({ search: "?count=off" });
    startCounting(f.win);
    f.fire("pointermove");
    expect(f.sent).toHaveLength(0);
    expect(f.store.get(OPT_OUT_KEY)).toBe("1");

    f.location.search = "";
    expect(optedOut(f.win)).toBe(true);

    f.location.search = "?count=on";
    expect(optedOut(f.win)).toBe(false);
    startCounting(f.win);
    f.fire("pointermove");
    expect(f.sent).toHaveLength(1);
  });

  it("exclude counts nothing and remembers it after signing out", () => {
    const f = fakeWindow();
    startCounting(f.win, { exclude: true });
    f.fire("pointermove");
    expect(f.sent).toHaveLength(0);
    expect(optedOut(f.win, false)).toBe(true);
  });

  it("blocked storage still counts a person, and still honours exclude", () => {
    expect(optedOut(fakeWindow({ storage: "throws", search: "?count=off" }).win)).toBe(false);
    expect(optedOut(fakeWindow({ storage: "throws" }).win, true)).toBe(true);
    expect(optedOut(fakeWindow({ storage: "none" }).win, true)).toBe(true);
  });
});

describe("visitBody", () => {
  it("sends a null referrer for none or junk", () => {
    expect(JSON.parse(visitBody({ location: { pathname: "/a", search: "" }, document: { referrer: "" } })).referrer).toBeNull();
    expect(JSON.parse(visitBody({ location: { pathname: "/a", search: "" }, document: { referrer: "::" } })).referrer).toBeNull();
  });
});
