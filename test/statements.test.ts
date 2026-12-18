import { describe, expect, it, vi } from "vitest";
import { buildStatements, checkStatementMonth, monthsBetween, statementsHandler, type StatementMonth, type StatementPerson } from "../src/index.js";

const person = (over: Partial<StatementPerson> = {}): StatementPerson => ({
  key: "p1", name: "Owner", you: true, shareMinor: 0, carriedInMinor: 0, carriedOutMinor: 0, paidBackMinor: 0, dueMinor: 0, paidOn: null, ...over,
});

/** uneven shares, a seller's earlier loss carried per person. */
const held = (over: Partial<StatementMonth> = {}): StatementMonth => ({
  month: "2026-11", status: "closed", closedOn: "2026-12-03", revenueMinor: 100_000,
  costs: [
    { key: "stripe", label: "Stripe fees", type: "payment_fees", amountMinor: 3_000 },
    { key: "neon", label: "Neon", type: "hosting", amountMinor: 7_500 },
    { key: "credit", label: "Unmatched payment", type: "other", amountMinor: -500 },
  ],
  profitMinor: 90_000, carriedInMinor: 0, carriedOutMinor: 0,
  people: [
    person({ shareMinor: 60_000, dueMinor: 60_000, paidOn: "2026-12-05" }),
    person({ key: "s1", name: "Seller A", you: false, shareMinor: 30_000, carriedInMinor: -10_000, dueMinor: 20_000 }),
  ],
  url: "https://console.example.com/money?month=2026-11", ...over,
});

/** equal thirds, carry on the month, a cost paid back on top. */
const thirds = (over: Partial<StatementMonth> = {}): StatementMonth => ({
  month: "2026-12", status: "open", closedOn: null, revenueMinor: 10_000,
  costs: [{ key: "ads", label: "Ads", type: "marketing", amountMinor: 1_000 }],
  profitMinor: 9_000, carriedInMinor: 1, carriedOutMinor: 1,
  people: [
    person({ shareMinor: 3_000, dueMinor: 3_000 }),
    person({ key: "a", name: "Seller A", you: false, shareMinor: 3_000, paidBackMinor: 1_000, dueMinor: 4_000 }),
    person({ key: "b", name: "Seller B", you: false, shareMinor: 3_000, dueMinor: 3_000 }),
  ],
  url: null, ...over,
});

describe("checkStatementMonth", () => {
  it("accepts both ways the apps split, and a loss that carries", () => {
    expect(checkStatementMonth(held())).toEqual([]);
    expect(checkStatementMonth(thirds())).toEqual([]);
    const loss = { revenueMinor: 0, profitMinor: -1_000 };
    expect(checkStatementMonth(thirds({ ...loss, carriedInMinor: 0, carriedOutMinor: -1_000, people: [person()] }))).toEqual([]);
    expect(checkStatementMonth(thirds({ ...loss, carriedInMinor: 0, carriedOutMinor: 0, people: [person({ shareMinor: -1_000, carriedOutMinor: -1_000 })] }))).toEqual([]);
  });
  it.each<[string, unknown, RegExp]>([
    ["profit out by a cent", held({ profitMinor: 90_001 }), /profitMinor/],
    ["shares out by a cent", thirds({ carriedOutMinor: 0 }), /shares add up/],
    ["a due that ignores the carry", held({ people: [held().people[0]!, { ...held().people[1]!, dueMinor: 30_000 }] }), /"s1": dueMinor should be 20000/],
    ["a fraction", held({ revenueMinor: 100_000.5 }), /revenueMinor/],
    ["a negative due", thirds({ revenueMinor: 0, profitMinor: -1_000, carriedInMinor: 0, carriedOutMinor: 0, people: [person({ shareMinor: -1_000, dueMinor: -1_000 })] }), /dueMinor: expected 0 or more/],
    ["nobody marked you", held({ people: held().people.map((x) => ({ ...x, you: false })) }), /exactly one/],
    ["two marked you", held({ people: held().people.map((x) => ({ ...x, you: true })) }), /exactly one/],
    ["an email as a key", held({ people: [person({ key: "a@b.co", shareMinor: 90_000, dueMinor: 90_000 })] }), /never an email/],
    ["a repeated cost key", held({ costs: [held().costs[0]!, held().costs[0]!] }), /appears twice/],
    ["an unknown cost type", held({ costs: [{ key: "x", label: "X", type: "stuff" as never, amountMinor: 1 }] }), /type: expected one of/],
    ["a paid open month", thirds({ people: thirds().people.map((x) => ({ ...x, paidOn: "2026-12-20" })) }), /can't be paid/],
    ["a closed month with no date", held({ closedOn: null }), /closedOn/],
    ["a link that isn't https", held({ url: "javascript:alert(1)" }), /url/],
    ["nothing", null, /object/],
  ])("refuses %s", (_, month, problem) => {
    expect(checkStatementMonth(month).join("; ")).toMatch(problem);
  });
});

describe("a loss somebody absorbs", () => {
  /** Nothing came in: the owner stands their part, the seller carries theirs. */
  const loss = (owner: Partial<StatementPerson> = {}) => held({
    revenueMinor: 0, profitMinor: -10_000, costs: [{ key: "neon", label: "Neon", type: "hosting", amountMinor: 10_000 }],
    people: [
      person({ shareMinor: -6_000, absorbedMinor: 6_000, ...owner }),
      person({ key: "s1", name: "Seller A", you: false, shareMinor: -4_000, carriedOutMinor: -4_000 }),
    ],
  });
  it("is accepted, closed or open, and sent", () => {
    expect(checkStatementMonth(loss())).toEqual([]);
    const body = buildStatements({ from: "2026-11", to: "2026-12" }, { currency: "USD", months: [loss()] });
    expect(body.problems).toEqual([]);
    expect(body.months[0]!.people.map((v) => [v.absorbedMinor, v.dueMinor])).toEqual([[6_000, 0], [undefined, 0]]);
  });
  it.each<[string, Partial<StatementPerson>, RegExp]>([
    ["a cent short", { absorbedMinor: 5_999 }, /dueMinor should be -1/],
    ["left out", { absorbedMinor: undefined }, /dueMinor should be -6000/],
    ["a negative payout", { absorbedMinor: undefined, dueMinor: -6_000 }, /absorbedMinor/],
    ["more than the loss, paid out", { absorbedMinor: 7_000, dueMinor: 1_000 }, /only with a dueMinor of 0/],
    ["below zero", { absorbedMinor: -1 }, /expected 0 or more/],
    ["a fraction", { absorbedMinor: 0.5 }, /whole number/],
  ])("is refused when it's %s", (_, owner, problem) => {
    expect(checkStatementMonth(loss(owner)).join("; ")).toMatch(problem);
  });
  it("never adds the field to a month without one", () => {
    const body = buildStatements({ from: "2026-11", to: "2026-12" }, { currency: "USD", months: [held({ people: held().people.map((v) => ({ ...v, absorbedMinor: 0 })) })] });
    expect(JSON.stringify(body)).toBe(JSON.stringify(buildStatements({ from: "2026-11", to: "2026-12" }, { currency: "USD", months: [held()] })));
  });
});

describe("buildStatements", () => {
  const range = { from: "2026-10", to: "2027-01" };
  it("sends good months in order, names bad ones and ignores others", () => {
    const body = buildStatements(range, { currency: "usd", months: [thirds(), held(), held({ month: "2026-10", profitMinor: 1 }), held({ month: "2026-01" })] });
    expect(body.currency).toBe("USD");
    expect(body.months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
    expect(body.problems).toEqual([{ month: "2026-10", problem: expect.stringContaining("profitMinor") }]);
  });
  it("sends neither copy of a repeated month", () => {
    const body = buildStatements(range, { currency: "USD", months: [held(), held()] });
    expect(body.months).toEqual([]);
    expect(body.problems).toEqual([{ month: "2026-11", problem: "sent more than once" }]);
  });
  it("strips anything outside the contract", () => {
    const leaky = { ...held(), customers: ["Acme"], people: held().people.map((x) => ({ ...x, email: "a@b.co" })) };
    const text = JSON.stringify(buildStatements(range, { currency: "USD", months: [leaky] }));
    expect(text).not.toMatch(/Acme|a@b\.co/);
  });
});

describe("statementsHandler", () => {
  const get = (q: string, auth = "Bearer t") => new Request(`https://x.test/api/statements${q}`, { headers: { authorization: auth } });
  const read = vi.fn(async () => ({ currency: "USD", months: [held()] }));
  const onError = vi.fn();
  const h = statementsHandler({ token: "t", read, onError });

  it("checks the token before reading anything", async () => {
    expect((await statementsHandler({ token: "", read })(get("?from=2026-11&to=2026-12"))).status).toBe(500);
    expect((await h(get("?from=2026-11&to=2026-12", "Bearer no"))).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });
  it.each(["", "?from=2026-11-01&to=2026-12-01", "?from=2026-12&to=2026-12", "?from=2020-01&to=2026-12"])("is 400 for %s", async (q) => {
    expect((await h(get(q))).status).toBe(400);
  });
  it("asks for whole months and is never cached", async () => {
    const res = await h(get("?from=2026-11&to=2027-02"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(read).toHaveBeenLastCalledWith({ from: "2026-11", to: "2027-02", months: ["2026-11", "2026-12", "2027-01"] });
    expect((await res.json()).months).toHaveLength(1);
  });
  it("is a 500 that says nothing about why when the app's read throws", async () => {
    const res = await statementsHandler({ token: "t", read: () => { throw new Error("secret detail"); }, onError })(get("?from=2026-11&to=2026-12"));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret detail");
  });
  it("logs the months it left out", async () => {
    onError.mockClear();
    await statementsHandler({ token: "t", read: () => ({ currency: "USD", months: [held({ profitMinor: 1 })] }), onError })(get("?from=2026-11&to=2026-12"));
    expect(onError).toHaveBeenCalledWith("months left out", expect.any(Error));
  });
});

it("monthsBetween crosses a year and excludes the end", () => {
  expect(monthsBetween("2026-12", "2027-02")).toEqual(["2026-12", "2027-01"]);
});

describe("marking paid from Panda HQ", () => {
  const post = (body: unknown, auth = "Bearer t") =>
    new Request("https://x.test/api/statements", { method: "POST", headers: { authorization: auth }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const ask = { month: "2026-11", person: "s1", paidOn: "2026-12-06", expectedMinor: 20_000 };

  function app(month: StatementMonth, mark: "person" | "month" = "person") {
    let now = month;
    const markPaid = vi.fn(async (i: { person: string | null; paidOn: string | null }): Promise<{ ok: true } | { ok: false; error: string }> => {
      now = mark === "person"
        ? { ...now, people: now.people.map((v) => (v.key === i.person ? { ...v, paidOn: i.paidOn } : v)) }
        : { ...now, status: "closed", closedOn: "2027-01-02", people: now.people.map((v) => ({ ...v, paidOn: "2027-01-02" })) };
      return { ok: true };
    });
    const onError = vi.fn();
    const read = vi.fn(() => ({ currency: "USD", months: [now] }));
    return { markPaid, onError, read, h: statementsHandler({ token: "t", read, onError, payouts: { mark, notice: "Emails the owners.", markPaid } }) };
  }

  it("is a 405 unless the app allows it, and the feed only says so when it does", async () => {
    const closed = statementsHandler({ token: "t", read: () => ({ currency: "USD", months: [held()] }) });
    expect((await closed(post(ask))).status).toBe(405);
    const q = () => new Request("https://x.test/api/statements?from=2026-11&to=2026-12", { headers: { authorization: "Bearer t" } });
    expect(await (await closed(q())).json()).not.toHaveProperty("payouts");
    expect((await (await app(held()).h(q())).json()).payouts).toEqual({ mark: "person", notice: "Emails the owners." });
  });
  it("needs the token before it reads or writes", async () => {
    const a = app(held());
    expect((await a.h(post(ask, "Bearer no"))).status).toBe(401);
    expect(a.read).not.toHaveBeenCalled();
    expect(a.markPaid).not.toHaveBeenCalled();
  });
  it("marks one person and answers with the month as the app now has it", async () => {
    const a = app(held());
    const res = await a.h(post(ask));
    expect(res.status).toBe(200);
    expect(a.markPaid).toHaveBeenCalledWith(ask);
    expect((await res.json()).month.people[1].paidOn).toBe("2026-12-06");
    expect((await a.h(post(ask))).status).toBe(200);
    expect(a.markPaid).toHaveBeenCalledTimes(1);
    expect((await a.h(post({ ...ask, paidOn: "2026-12-07" }))).status).toBe(409);
    expect(a.markPaid).toHaveBeenCalledTimes(1);
  });
  it.each<[string, unknown, number]>([
    ["a moved amount", { ...ask, expectedMinor: 19_999 }, 409],
    ["nobody by that key", { ...ask, person: "zz" }, 409],
    ["a month it can't read", { ...ask, month: "2026-09" }, 409],
    ["a future day", { ...ask, paidOn: "2099-01-01" }, 400],
    ["no day", { ...ask, paidOn: null }, 400],
    ["not JSON", "{", 400],
    ["a huge body", "x".repeat(5000), 413],
  ])("refuses %s without writing", async (_, body, status) => {
    const a = app(held());
    expect((await a.h(post(body))).status).toBe(status);
    expect(a.markPaid).not.toHaveBeenCalled();
  });
  it("won't pay one person in an open month", async () => {
    const a = app(thirds());
    expect((await a.h(post({ month: "2026-12", person: "a", paidOn: "2026-12-20", expectedMinor: 4_000 }))).status).toBe(409);
    expect(a.markPaid).not.toHaveBeenCalled();
  });
  it("settles a whole month once", async () => {
    const a = app(thirds(), "month");
    const whole = { month: "2026-12", person: null, paidOn: null, expectedMinor: 10_000 };
    expect((await a.h(post({ ...whole, expectedMinor: 9_999 }))).status).toBe(409);
    expect((await (await a.h(post(whole))).json()).month.status).toBe("closed");
    expect((await a.h(post(whole))).status).toBe(200);
    expect(a.markPaid).toHaveBeenCalledTimes(1);
  });
  it("passes on the app's refusal, hides a crash, and admits a save it can't read back", async () => {
    const a = app(held());
    a.markPaid.mockResolvedValueOnce({ ok: false, error: "Close October first." });
    const no = await a.h(post(ask));
    expect([no.status, (await no.json()).error]).toEqual([409, "Close October first."]);
    a.markPaid.mockRejectedValueOnce(new Error("secret detail"));
    const bad = await a.h(post(ask));
    expect(bad.status).toBe(500);
    expect(await bad.text()).not.toContain("secret");
    a.read.mockReturnValueOnce({ currency: "USD", months: [held()] }).mockImplementationOnce(() => { throw new Error("down"); });
    expect(await (await a.h(post(ask))).json()).toEqual({ version: 1, month: null });
  });
});
