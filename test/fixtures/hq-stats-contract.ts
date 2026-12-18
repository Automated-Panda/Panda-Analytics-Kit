// A COPY of Panda HQ's stats contract, the authority for what the kit's feed must return.
// Source: Panda HQ, apps/hq/src/lib/analytics/stats-contract.ts (version 1), copied 17 Dec 2026.
// Only the schemas are copied (the StatKey import, summariseStats and the error helpers are left out).
// When HQ's contract changes, copy it here again and the tests say whether the kit still fits.
// `finance` (kit v0.3, 18 Dec 2026) is written from the agreed Partnerships contract while HQ builds
// it in parallel; replace it with HQ's own schema once that lands.
import { z } from 'zod'
const Count = z.number().int().nonnegative()

/**
 * One email campaign's funnel: unique PEOPLE per stage, each later stage a subset of `sent`.
 * ⚠️ `opened` is null when open tracking is off, and approximate when it isn't (Apple Mail opens
 * every email it receives), so it is shown as "~N" beside the funnel and never as a step of it.
 */
export const CampaignCounts = z.object({
  sent: Count,
  delivered: Count,
  bounced: Count,
  complained: Count,
  opened: Count.nullable(),
  clicked: Count,
  cameBack: Count,
  imported: Count,
  addedCars: Count,
  unsubscribed: Count,
  /** Started a GTA VI playthrough after the email (GT Vault). Optional: older feeds don't send it. */
  startedVi: Count.optional(),
})
export type CampaignCounts = z.infer<typeof CampaignCounts>

/**
 * ⚠️ LIFETIME TOTALS, NOT THE REQUEST'S RANGE. Every week's response carries the same campaigns, so
 * adding them across weeks would count each person once per week fetched. Never summed.
 */
export const Campaign = z.object({
  id: z.string(),
  name: z.string(),
  startedAt: z.string().nullable(),
  lastSentAt: z.string().nullable(),
  totals: CampaignCounts,
  variants: z.array(z.object({ key: z.string(), label: z.string(), counts: CampaignCounts })),
})
export type Campaign = z.infer<typeof Campaign>

/**
 * How things stand right now (not the request's range). Like campaigns, read the newest fetched
 * snapshot, never add weeks together.
 */
export const Current = z.object({
  payingCustomers: Count,
  activeSubscriptions: Count,
  mrrCents: Count,
  /** Accounts with at least one GTA VI playthrough (GT Vault). Optional. */
  viPlayers: Count.optional(),
  /** GTA VI playthroughs across all accounts (GT Vault). Optional. */
  viPlaythroughs: Count.optional(),
})
export type Current = z.infer<typeof Current>

/** An app's own money per calendar month, in minor units (Partnerships). */
export const Finance = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  months: z
    .array(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), revenueMinor: Count, expensesMinor: Count }))
    .refine((ms) => ms.every((m, i) => i === 0 || ms[i - 1]!.month < m.month), 'months ascending, each once'),
})
export type Finance = z.infer<typeof Finance>

export const StatsResponse = z.object({
  // ⚠️ A literal, so a v2 site fails loudly as "sent something unexpected" instead of being misread.
  version: z.literal(1),
  from: z.string(),
  to: z.string(),
  days: z.array(
    z.object({
      date: z.string(),
      signups: Count,
      confirmed: Count,
      // ⚠️ camelCase on the wire (matches GT Vault's JSON); summariseStats maps it to the snake_case StatKey.
      checkoutStarted: Count,
      purchases: Count,
      revenueCents: Count,
      /** Unique visitors the site counted itself, without cookies. Optional: older feeds don't send it. */
      visitors: Count.optional(),
      /** Of `signups`, the ones for GTA VI (GT Vault). Optional. */
      signupsVi: Count.optional(),
      /** Paid subscription renewals. Their money is already in `revenueCents`. Optional. */
      renewals: Count.optional(),
    }),
  ),
  signupSources: z.array(
    z.object({ source: z.string(), medium: z.string().nullable(), signups: Count }),
  ),
  current: Current,
  /** Plain-language caveats from the site, e.g. Stripe unavailable. */
  notes: z.array(z.string()).optional(),
  /** Email campaigns, lifetime totals (see `Campaign`). Optional: older feeds don't send it. */
  campaigns: z.array(Campaign).optional(),
  /**
   * Page views the site counted itself, without cookies: totals over the request's range, biggest
   * first, at most 50. Optional: older feeds (GT Vault's, for now) don't send it.
   */
  pages: z.array(z.object({ path: z.string(), views: Count })).optional(),
  /**
   * Visitors the site counted itself, by GA4's default channel name ("Direct", "Organic Search",
   * "Referral"...), totals over the range, biggest first. Optional, like `pages`.
   */
  sources: z.array(z.object({ name: z.string(), visitors: Count })).optional(),
  /** The app's own monthly revenue and expenses. Optional: only partnership apps send it. */
  finance: Finance.optional(),
})
