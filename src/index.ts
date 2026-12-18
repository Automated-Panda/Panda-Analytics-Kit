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
  daysBetween,
  parseDay,
  statsHandler,
  type ExtraDay,
  type StatsExtra,
  type StatsHandlerOptions,
  type StatsRange,
} from "./stats.js";
export {
  checkStatsResponse,
  type Campaign,
  type CampaignCounts,
  type Current,
  type SignupSource,
  type StatsDay,
  type StatsResponse,
} from "./contract.js";
export {
  buildStatements,
  checkStatementMonth,
  COST_TYPES,
  monthsBetween,
  statementsHandler,
  type CostType,
  type MarkPaidRequest,
  type MarkPaidResponse,
  type PayoutMarking,
  type StatementCost,
  type StatementMonth,
  type StatementPerson,
  type StatementProblem,
  type Statements,
  type StatementsHandlerOptions,
  type StatementsRange,
  type StatementsResponse,
} from "./statements.js";
