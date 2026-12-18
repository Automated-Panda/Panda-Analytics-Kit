# @automatedpanda/stats

Cookieless visitor counting and the stats feed Panda HQ reads, shared by every AutomatedPanda app.
One copy of the rules, fixed once and bumped everywhere, so the apps stop drifting apart.

What it counts: **real people, once a day each, never me.** A visit counts only after a person moves
the mouse, taps, scrolls the wheel or presses a key; bots, crawlers, link previews, prefetches and
headless browsers are dropped; anyone signed in as an admin is never counted, and neither is a
browser that has opened any page with `?count=off`.

Nothing personal is stored. A visitor is a hash of IP address and user agent under a salt made
fresh each day from a secret; the salt, the address and the user agent are never kept, nothing is
set in the browser, and tomorrow the same person gets an unrelated code. The database holds that
day's codes for two days, then only numbers: visitors per day, views per path, visitors per channel.

---

## Install

```sh
pnpm add github:Automated-Panda/Panda-Analytics-Kit#v0.3.0
```

`dist/` is committed, so installing needs no build step. That choice is deliberate: pnpm 10+
does not run a git dependency's `prepare` script unless the app allow-lists it, and a Vercel build
that silently skips it ships an empty package. Committed output always works. After changing
`src/`, run `pnpm build` and commit `dist/` with it (`pnpm check:dist` fails if they disagree).

No runtime dependencies. React is an optional peer, used only by `@automatedpanda/stats/react`.
zod is not needed: the feed checks itself against the contract with a small built-in check, and
the tests prove that check agrees with Panda HQ's zod schema. That keeps apps on zod 3 (GT Vault)
and zod 4 (Panda HQ) both happy.

For local development against an unreleased change, `pnpm add file:../panda-stats` works, but never
commit a `file:` dependency to an app.

---

## Set up an app

Two environment variables, set in Vercel:

- `VISITOR_HASH_SECRET`: any long random string (`openssl rand -hex 32`). Without it nothing is counted.
- `STATS_API_TOKEN`: the token Panda HQ sends as `Authorization: Bearer ...`.

Then the database, and three lines of code.

### 1. The database

**Supabase:** make a migration from `sql/visits.sql` followed by `sql/supabase-lockdown.sql`
(both ship in the package: `node_modules/@automatedpanda/stats/sql/`). The second turns RLS on and
lets only the service role touch the tables and functions.

**Neon or any other Postgres:** run `sql/visits.sql` alone.

Both are idempotent and safe over an app's existing visit tables; see *Moving an existing app* below.

### 2. The visit route: `app/api/visit/route.ts`

Supabase (service-role client):

```ts
import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseStore, visitHandler } from "@automatedpanda/stats";

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const POST = visitHandler({
  store: supabaseStore(supabase),
  secret: process.env.VISITOR_HASH_SECRET,
  hosts: ["alongpad.com", "www.alongpad.com"],
  waitUntil: after,
});
```

Neon:

```ts
import { after } from "next/server";
import { neon } from "@neondatabase/serverless";
import { postgresStore, visitHandler } from "@automatedpanda/stats";

const sql = neon(process.env.DATABASE_URL!);

export const POST = visitHandler({
  store: postgresStore((text, params) => sql.query(text, params)),
  secret: process.env.VISITOR_HASH_SECRET,
  hosts: ["mcavault.com"],
  waitUntil: after,
});
```

Other drivers: postgres.js is `(text, params) => sql.unsafe(text, params)`, pg is
`async (text, params) => (await pool.query(text, params)).rows`.

Several sites in one database: pass `{ site: "..." }` as the store's second argument (see
*Several sites in one database* below).

### 3. The beacon, once, in the root layout

```tsx
import { CountVisit } from "@automatedpanda/stats/react";

<CountVisit exclude={isSignedInAdmin} />
```

`exclude` is "this is one of us": pass true for a signed-in admin. It also remembers that in the
browser, so an admin who signs out later still isn't counted.

### 4. The feed: `app/api/stats/route.ts`

```ts
import { statsHandler } from "@automatedpanda/stats";

export const GET = statsHandler({
  token: process.env.STATS_API_TOKEN,
  store, // the same store as the visit route
  countedSince: "2026-12-18",
  extra: async ({ fromIso, toIso }) => ({
    days: { "2026-12-18": { signups: 3, purchases: 1, revenueCents: 900 } },
    signupSources: [{ source: "google", medium: "organic", signups: 3 }],
    current: { payingCustomers: 12, activeSubscriptions: 12, mrrCents: 10800 },
    notes: ["Waitlist only"],
  }),
});
```

Register the site in Panda HQ with `https://<host>/api/stats` and the token.

### 5. Reporting finance (optional, v0.3)

Partnership apps (profit split monthly in Panda HQ) also report their own monthly revenue and
expenses through the same feed. Give `statsHandler` a `finance` function; apps without one are
unchanged, byte for byte.

```ts
import { neon } from "@neondatabase/serverless";
import { statsHandler } from "@automatedpanda/stats";

const sql = neon(process.env.DATABASE_URL!);

export const GET = statsHandler({
  token: process.env.STATS_API_TOKEN,
  store,
  countedSince: "2026-12-18",
  // fromIso/toIso are whole months: 1 Nov to 1 Jan for a request of 28 Nov to 3 Dec.
  finance: async ({ fromIso, toIso }) => {
    const rows = await sql.query(
      `select to_char(date_trunc('month', at), 'YYYY-MM') as month,
              coalesce(sum(amount_pence) filter (where kind = 'revenue'), 0)::int as revenue,
              coalesce(sum(amount_pence) filter (where kind = 'expense'), 0)::int as expenses
         from ledger
        where at >= $1 and at < $2
        group by 1`,
      [fromIso, toIso],
    );
    return {
      currency: "GBP",
      months: rows.map((r) => ({ month: r.month, revenueMinor: Number(r.revenue), expensesMinor: Number(r.expenses) })),
    };
  },
});
```

The feed then carries

```json
"finance": { "currency": "GBP", "months": [{ "month": "2026-11", "revenueMinor": 90000, "expensesMinor": 1200 }] }
```

- **Months asked for:** every calendar month that overlaps the request's `[from, to)`. The function
  gets `{ from, to, fromIso, toIso, months }`, with `from` the 1st of the first month and `to` the
  1st of the month after the last (exclusive). `financeRange(from, to)` is the same expansion.
- **Amounts** are whole numbers in the currency's minor units (pence, cents), never negative:
  refunds come off revenue, and a month that lost money shows expenses above revenue.
- **Currency** is an ISO 4217 code; lower case is upper-cased for you.
- Months come out ascending. A month the app leaves out stays out (never a false 0); return
  `{ currency, months: [] }` for "nothing yet", or `null` to leave the block out entirely.
- **Dropped, the rest kept:** a month that isn't an object, isn't a real `YYYY-MM`, or is outside
  the months asked for. `onError("finance months dropped", ...)` lists them.
- **Whole block left out, feed still served:** a function that throws, an amount that isn't a
  whole number >= 0 (fractions, negatives, text, missing), the same month twice, a bad currency, or
  `months` that isn't an array. A wrong figure is money HQ splits between partners, so nothing is
  sent rather than something wrong. The feed adds the note "Finance unavailable for this range" and
  logs `finance unavailable` (it threw) or `finance refused` (with the reason) through `onError`.
- `cleanFinance(value, months)` is the check on its own, if the app wants to test its output.

---

## How it decides

### The beacon (`<CountVisit>`)

- Waits for the first **trusted** `pointermove`, `pointerdown`, `touchstart`, `wheel` or `keydown`
  (`event.isTrusted`, so a script can't fake one). Scrolling alone isn't a sign: pages scroll
  themselves.
- Does nothing when `navigator.webdriver` is true (Playwright, Puppeteer, Selenium).
- `?count=off` on any page stores an opt-out in `localStorage` (`panda-stats-dont-count`) for good;
  `?count=on` removes it. Use it on sites where you're never signed in.
- Sends one visit with `navigator.sendBeacon`, falling back to `fetch(..., { keepalive: true })`.
  Then each client-side navigation to a new path sends a page view (it watches `history.pushState`,
  `replaceState` and `popstate`, so it works in any router).
- Sends the path, the referring **host** only (never the full referring address), and the three
  UTM tags. Never the query string, so `?email=` and friends can't leak.

### The visit route (`visitHandler`)

Counts only when every check passes, and answers the same empty `204` either way:

1. A `POST` to one of `hosts`. Preview deployments, the `.vercel.app` alias and localhost never
   count. Add `"localhost:3000"` to `hosts` to try it locally.
2. Sent by one of our own pages: `Origin` is the same host, and `sec-fetch-site`, when the browser
   sends it, is `same-origin`. (Old browsers that send no `sec-fetch-site` are allowed.)
3. `isBot` says no (below).
4. The body parses, the path passes `countPath` if the app gave one.

Then it hashes, works out the channel and writes, after the response when `waitUntil` is given.
A failed write is logged by message only, never with request details.

### Bots (`isBot`)

The union of the strongest rules the apps had:

- a user agent containing any word in `BOT_UA_WORDS` (bot, crawl, spider, preview, headless,
  lighthouse, curl, python, GPTBot's and ChatGPT's agents, vercel-screenshot, uptime checkers...)
- an empty user agent
- no `accept-language`
- a prefetch or prerender (`sec-purpose`, `purpose`, `x-purpose`, `x-moz`, `next-router-prefetch`)
- a headless browser admitting it in `sec-ch-ua`

It's data: add a word to `BOT_UA_WORDS` and a real user agent to `test/bots.test.ts`. The words are
plain substrings, so keep them specific. Most scrapers send a normal browser's headers; the
interaction rule in the beacon is what actually keeps them out.

### Channels

GA4's default channel names, from the referrer host and the UTM tags: Direct, Organic Search,
Organic Social, Email, Paid Search, Paid Social, Referral, Unassigned. Tags win over the referrer;
our own hosts and localhost count as Direct. A visitor's first visit of the day decides their channel.

### The feed (`statsHandler`)

- `Authorization: Bearer <token>`, compared in constant time (SHA-256 of both sides, every byte
  read). No token configured is a 500; a wrong one is a 401.
- `?from=YYYY-MM-DD&to=YYYY-MM-DD`, `to` exclusive, at most 120 days (`maxDays`).
- Returns Panda HQ's contract **v1** exactly. The kit fills `days[].visitors`, `pages` (top 50 by
  views) and `sources` (visitors by channel); `extra` supplies everything else, and anything it
  leaves out is 0.
- **`countedSince`** (required): the first UTC day counted by these rules. Days before it carry
  no `visitors` (absent, never a false 0), pages and sources add up from it, and a note says so.
  Set it to the day the app switched to the kit: a changed method restarts the clean count.
- If the visit tables can't be read, the feed still answers, without visitors and with a note.
  If `extra` throws, it's a 500.
- `finance` (optional) adds the app's monthly money; see *Reporting finance* above.
- Outside production (or with `validate: true`) it checks its own response against contract v1 and
  answers 500 with the list of problems rather than send HQ something it would refuse.

---

## The store interface

```ts
interface VisitStore {
  record(visit: { day: string; visitorHash: string; path: string | null; channel: Channel }): Promise<void>;
  read(range: { from: string; to: string }): Promise<{
    visitorsByDay: Map<string, number>;
    pages: { path: string; views: number }[];
    sources: { name: string; visitors: number }[];
  }>;
}
```

`record` is idempotent per day and visitor for visitors and channels; each call is one page view.
`read` may tidy first: both stores total finished days and prune codes older than two days there,
so no cron job is needed. Both stores call the same SQL functions, so Supabase and Neon apps count
identically.

### The tables (`sql/visits.sql`)

| Table | Holds |
| --- | --- |
| `daily_visits (site, day, visitor_hash)` | one row per visitor per site per day; pruned after 2 days |
| `daily_visit_counts (site, day, visitors)` | visitors per site per finished day |
| `daily_page_counts (site, day, path, views)` | views per site, path and day; a check refuses anything but a clean path |
| `daily_source_counts (site, day, channel, visitors)` | visitors per site, channel and day |

Functions: `record_visit`, `rollup_daily_visits`, `visitor_counts`, `page_counts`, `source_counts`,
each taking a last `p_site` argument (default `''`). `rollup_daily_visits()` with no argument rolls
up every site; with one, only that site. A site's day stops taking new visitors at 50,000, so
made-up visits can't fill the database.

---

## Several sites in one database (v0.2)

Sites that share a database (automatedpanda.com and sitesbypanda.com both live in Panda HQ's
Supabase) share **one set of tables**, with a `site` column saying whose row it is. No schema per
site. Give each site's store a key:

```ts
const store = supabaseStore(supabase, { site: "sites-by-panda" });
```

- Use the same key everywhere that site is named, e.g. the `source` its enquiries are saved with.
  Lower case letters, digits, `-` and `_`, at most 40; the store throws on anything else, and so
  does the table.
- The column is called `site`, not `source`, because "source" already means a traffic source in
  this kit (`daily_source_counts`, the feed's `sources`).
- Without `site` (or `site: ""`), the stores make exactly v0.1's calls and read and write the `''`
  rows. A single-site app needs nothing new, and an app can move to v0.2 of the package before its
  database runs v0.2's SQL.
- With `site`, `read()` rolls up that site only. A nightly job that wants every site at once calls
  `rollup_daily_visits()` with no argument.

**Upgrading a v0.1 database:** run v0.2's `sql/visits.sql` (and, on Supabase,
`sql/supabase-lockdown.sql`) in a new migration. Every table gains `site`, every existing row gets
`''`, the primary keys are rebuilt with `site` in them, and the v0.1 function signatures are dropped
before the v0.2 ones are made, so no call is ambiguous. The lockdown names the v0.2 signatures, so
it must come from the same release as `visits.sql`.

---

## Moving an existing app

`sql/visits.sql` is written to run over what the apps already have:

- **GT Vault** (Supabase, 0056): same `daily_visits` / `daily_visit_counts` and the same
  `rollup_daily_visits` / `visitor_counts` signatures. The migration replaces those function bodies
  and adds the page and source tables and functions. Visitor history is kept. Its pg_cron rollup
  job can stay or go. Its old figures counted requests, not people: set `countedSince` to the switch day.
- **Alongpad** (Supabase, 0021 + 0041): already this exact shape, so the migration is a no-op apart
  from `record_visit` gaining the daily cap and accepting a null path. Its 0041 functions
  `visitor_counting_start` / `page_counting_start` aren't used by the kit; leave or drop them.
- **MCA Vault** and **LeadDrawer** (Neon): their `daily_visits.hash` is renamed to `visitor_hash`
  and `visit_counts` to `daily_visit_counts`, in place, keeping every total. Then the new tables
  and functions are added. Their old `recordVisit` / `rollupVisits` / `closeFinishedDays` code must
  go in the same deploy, since it names the old columns.

The kit's hash salt (`panda-visitor-salt:`) differs from each app's old one, so on the switch day a
person seen by both old and new code counts twice. That is one reason `countedSince` should be the
day after the switch.

---

## Developing

```sh
pnpm install
pnpm test        # vitest: the SQL runs against PGlite (Postgres in memory)
pnpm typecheck
pnpm build       # then commit dist/
```

Panda HQ's contract is copied into `test/fixtures/hq-stats-contract.ts`. When HQ's contract changes,
copy it again; the tests then say whether the kit still fits. Release by bumping `version`, building,
committing and tagging `vX.Y.Z`.
