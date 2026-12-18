// @automatedpanda/stats: cookieless visitor counting and Panda HQ's stats feed (contract v1).
// The React beacon is at "@automatedpanda/stats/react".

export { BOT_UA_WORDS, isBot, isBotUserAgent, isPrefetch } from "./bots.js";
export { CHANNELS, channelFor, referrerHost, utmFromUrl, type Channel, type Utm } from "./channels.js";
export { normaliseIp, utcDay, visitorHash } from "./hash.js";
export type { Visit, VisitStore, VisitTotals } from "./store.js";
export { postgresStore, supabaseStore, type PostgresQuery, type StoreOptions, type SupabaseRpcClient } from "./stores.js";
export {
  clientIp,
  hostAllowed,
  normalisePath,
  parseVisitMessage,
  shouldCount,
  visitHandler,
  type VisitHandlerOptions,
  type VisitMessage,
} from "./visit.js";
export {
  buildStats,
  checkBearer,
  cleanFinance,
  daysBetween,
  financeRange,
  parseDay,
  statsHandler,
  type ExtraDay,
  type FinanceInput,
  type FinanceRange,
  type StatsExtra,
  type StatsHandlerOptions,
  type StatsRange,
} from "./stats.js";
export {
  checkStatsResponse,
  type Campaign,
  type CampaignCounts,
  type Current,
  type Finance,
  type FinanceMonth,
  type SignupSource,
  type StatsDay,
  type StatsResponse,
} from "./contract.js";
