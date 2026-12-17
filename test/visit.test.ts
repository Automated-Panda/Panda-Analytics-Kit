import { describe, expect, it, vi } from "vitest";
import { hostAllowed, normalisePath, parseVisitMessage, visitHandler, type Visit, type VisitStore } from "../src/index.js";

const HOST = "alongpad.com";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function fakeStore() {
  const visits: Visit[] = [];
  const store: VisitStore = {
    record: vi.fn(async (v: Visit) => void visits.push(v)),
    read: vi.fn(),
  };
  return { store, visits };
}

const body = (over: Record<string, unknown> = {}) => JSON.stringify({ path: "/Pricing/", referrer: "www.google.com", utm: {}, ...over });

function post(headers: Record<string, string | null> = {}, payload = body()) {
  const h = new Headers();
  const all: Record<string, string | null> = {
    host: HOST,
    origin: `https://${HOST}`,
    "sec-fetch-site": "same-origin",
    "accept-language": "en-GB",
    "user-agent": CHROME,
    "x-forwarded-for": "203.0.113.5, 10.0.0.1",
    ...headers,
  };
  for (const [k, v] of Object.entries(all)) if (v !== null) h.set(k, v);
  return new Request(`https://${HOST}/api/visit`, { method: "POST", headers: h, body: payload });
}

const fixedNow = () => new Date("2026-12-17T12:00:00Z");

describe("visitHandler", () => {
  it("records the day's code, the normalised path and the channel, and answers an empty 204", async () => {
    const { store, visits } = fakeStore();
    const res = await visitHandler({ store, secret: "s3cret", hosts: [HOST], now: fixedNow })(post());
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ day: "2026-12-17", path: "/pricing", channel: "Organic Search" });
    expect(visits[0]!.visitorHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(visits[0])).not.toContain("203.0.113.5");
  });

  it("gives the same visitor the same code all day", async () => {
    const { store, visits } = fakeStore();
    const handle = visitHandler({ store, secret: "s3cret", hosts: [HOST], now: fixedNow });
    await handle(post());
    await handle(post({}, body({ path: "/features" })));
    expect(visits[0]!.visitorHash).toBe(visits[1]!.visitorHash);
  });

  it.each([
    ["a preview deployment", { host: "alongpad-git-x.vercel.app", origin: "https://alongpad-git-x.vercel.app" }],
    ["another site's page", { origin: "https://evil.example" }],
    ["no origin", { origin: null }],
    ["a cross-site fetch", { "sec-fetch-site": "cross-site" }],
    ["a bot", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }],
    ["curl", { "user-agent": "curl/8.7.1" }],
    ["no accept-language", { "accept-language": null }],
    ["no IP", { "x-forwarded-for": null }],
  ])("records nothing for %s, and answers the same", async (_, headers) => {
    const { store, visits } = fakeStore();
    const res = await visitHandler({ store, secret: "s3cret", hosts: [HOST] })(post(headers));
    expect(res.status).toBe(204);
    expect(visits).toHaveLength(0);
  });

  it("allows a browser that sends no sec-fetch-site", async () => {
    const { store, visits } = fakeStore();
    await visitHandler({ store, secret: "s3cret", hosts: [HOST] })(post({ "sec-fetch-site": null }));
    expect(visits).toHaveLength(1);
  });

  it("records nothing for a bad body or a GET", async () => {
    const { store, visits } = fakeStore();
    const handle = visitHandler({ store, secret: "s3cret", hosts: [HOST] });
    await handle(post({}, "not json"));
    await handle(post({}, JSON.stringify({ path: "https://elsewhere/" })));
    await handle(post({}, body({ path: "/" + "a".repeat(3000) })));
    await handle(new Request(`https://${HOST}/api/visit`, { headers: { host: HOST } }));
    expect(visits).toHaveLength(0);
  });

  it("counts nothing without a secret, and warns once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, visits } = fakeStore();
    const handle = visitHandler({ store, secret: " ", hosts: [HOST] });
    await handle(post());
    await handle(post());
    expect(visits).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("only counts the paths the app allows", async () => {
    const { store, visits } = fakeStore();
    const handle = visitHandler({ store, secret: "s3cret", hosts: [HOST], countPath: (p) => p === "/pricing" });
    await handle(post());
    await handle(post({}, body({ path: "/pads/abc" })));
    expect(visits.map((v) => v.path)).toEqual(["/pricing"]);
  });

  it("hands the write to waitUntil and answers without waiting", async () => {
    const { visits } = fakeStore();
    let release!: () => void;
    const slow: VisitStore = { record: () => new Promise<void>((r) => (release = () => (visits.push({} as Visit), r()))), read: vi.fn() };
    const tasks: Promise<unknown>[] = [];
    const res = await visitHandler({ store: slow, secret: "s3cret", hosts: [HOST], waitUntil: (t) => void tasks.push(t) })(post());
    expect(res.status).toBe(204);
    expect(tasks).toHaveLength(1);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    release();
    await tasks[0];
    expect(visits).toHaveLength(1);
  });

  it("answers 204 when the write fails, and reports it", async () => {
    const onError = vi.fn();
    const store: VisitStore = { record: () => Promise.reject(new Error("down")), read: vi.fn() };
    const res = await visitHandler({ store, secret: "s3cret", hosts: [HOST], onError })(post());
    expect(res.status).toBe(204);
    expect(onError).toHaveBeenCalledOnce();
  });

  it("counts our own page as Direct, not a referral", async () => {
    const { store, visits } = fakeStore();
    await visitHandler({ store, secret: "s3cret", hosts: [HOST, `www.${HOST}`] })(post({}, body({ referrer: "www.alongpad.com" })));
    expect(visits[0]!.channel).toBe("Direct");
  });
});

describe("hostAllowed", () => {
  it("matches a host with any port unless the entry names one", () => {
    expect(hostAllowed("Alongpad.com", [HOST])).toBe(true);
    expect(hostAllowed("alongpad.com:443", [HOST])).toBe(true);
    expect(hostAllowed("localhost:3000", ["localhost:3000"])).toBe(true);
    expect(hostAllowed("localhost:3001", ["localhost:3000"])).toBe(false);
    expect(hostAllowed("evilalongpad.com", [HOST])).toBe(false);
    expect(hostAllowed(null, [HOST])).toBe(false);
  });
});

describe("normalisePath", () => {
  it.each([
    ["/", "/"],
    ["", "/"],
    ["/Pricing/", "/pricing"],
    ["//guides//one/", "/guides/one"],
    ["/a?email=x@y.z#top", "/a"],
    ["/files/report.pdf", "/files/report-pdf"],
    ["/caf%C3%A9 menu", "/caf-c3-a9-menu"],
  ])("%s becomes %s", (input, out) => {
    expect(normalisePath(input)).toBe(out);
  });

  it("always fits the database's check", () => {
    const check = /^\/([a-z0-9_-]+(\/[a-z0-9_-]+)*)?$/;
    for (const p of ["/", "/A/B/../c", "/" + "segment/".repeat(60), "/ü/€/!!", "/x//"]) {
      const out = normalisePath(p);
      expect(out).toMatch(check);
      expect(out.length).toBeLessThanOrEqual(200);
    }
  });
});

describe("parseVisitMessage", () => {
  it("keeps only the path, the referring host and the tags", () => {
    expect(parseVisitMessage(JSON.stringify({ path: "/X", referrer: "t.co", utm: { source: "fb", extra: 1 }, email: "a@b.c" }))).toEqual({
      path: "/x",
      referrer: "t.co",
      utm: { source: "fb", medium: null, campaign: null },
    });
  });
});
