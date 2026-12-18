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
