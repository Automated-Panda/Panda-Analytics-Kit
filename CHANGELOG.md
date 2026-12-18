# Changelog

## v0.6.0 (19 Dec 2026)

- **A loss somebody absorbs.** A person can carry `absorbedMinor`: a loss they take in the month instead of
  carrying it on. Their `dueMinor` is then 0. Before this, such a month was left out as a problem.
- Optional, and left off the feed when there isn't one, so every other month is sent exactly as in v0.5.

## v0.5.0 (18 Dec 2026)

- **Panda HQ can mark payouts paid.** `statementsHandler` takes an optional `payouts` with the app's own
  `markPaid`. A POST to the same address then marks one person (`mark: "person"`) or settles a whole month
  (`mark: "month"`). The app stays the only record: HQ asks, the app saves, HQ shows what was saved.
- Refused when the amount isn't what HQ was showing, and safe to send twice.
- Without `payouts` the feed is v0.4's and a POST is a 405.

## v0.4.0 (18 Dec 2026)

- **Statements feed.** `statementsHandler` serves an app's finished monthly money for Panda HQ's
  Partnerships: revenue, the app's own cost lines (each with a shared type), profit, and what each
  person is due and was paid. It has its own route and its own token (`STATEMENTS_API_TOKEN`).
- Every month must add up to the cent. One that doesn't is left out and named in `problems`; the
  rest still go. `checkStatementMonth` is the check on its own, for an app's tests.
- **Removed:** v0.3.0's `finance` block in the stats feed, which nothing used. Statements replace it.
  The stats feed is v0.2's again, byte for byte. No SQL changes.

## v0.3.0 (18 Dec 2026)

- **Finance block.** `statsHandler` takes an optional `finance` function returning the app's own
  monthly revenue and expenses, in minor units, for Panda HQ's Partnerships. The feed gains an
  optional `finance: { currency, months: [{ month, revenueMinor, expensesMinor }] }`.
- The function is asked for every whole calendar month overlapping the request (`financeRange`).
- Malformed months and months outside the range are dropped; a bad amount, a repeated month or a
  bad currency leaves the whole block out. Either way the rest of the feed is served, with the note
  "Finance unavailable for this range" when the block is left out. `cleanFinance` is the check.
- New exports: `financeRange`, `cleanFinance`, and the types `Finance`, `FinanceMonth`,
  `FinanceInput`, `FinanceRange`. `checkStatsResponse` checks `finance` when present.
- Apps without `finance` get exactly v0.2's response, byte for byte. No SQL changes.

## v0.2.0 (17 Dec 2026)

- Site key: several sites share one set of visit tables, with a `site` column
  (`supabaseStore(client, { site })`, `postgresStore(query, { site })`).

## v0.1.0 (17 Dec 2026)

- Cookieless visitor counting, the `<CountVisit>` beacon, the visit route and Panda HQ's stats
  feed (contract v1), for Supabase and any Postgres.
