// @wikihub/cli - the `wikihub` command (PRD section 6).
export { run, HELP } from "./main.js";
export {
  parseArgs,
  flagBool,
  flagInt,
  flagString,
  flagStringOpt,
  UsageError,
  type ParsedArgs,
} from "./args.js";
export {
  captureIo,
  defaultIo,
  errorJson,
  exitCodeFor,
  EXIT,
  type ExitCode,
  type Io,
} from "./output.js";
export { makeStore } from "./store.js";
export {
  baseOf,
  defaultAuthor,
  dirOf,
  findTitle,
  readWikiMeta,
  resolvePagePath,
  treeOf,
  type WikiMeta,
} from "./ops/common.js";
export { opTree, type TreeNode, type TreeOptions } from "./ops/tree.js";
export { opRead, type PageRead } from "./ops/read.js";
export { opLint, type LintResult } from "./ops/lint.js";
export { opCreate, type CreateOptions, type CreateResult } from "./ops/create.js";
export { opUpdate, type UpdateOptions, type UpdateResult } from "./ops/update.js";
export {
  opMove,
  opPreviewMove,
  planMove,
  type MoveOptions,
  type MovePlan,
  type MoveResult,
} from "./ops/move.js";
export { opDelete, type DeleteOptions, type DeleteResult } from "./ops/delete.js";
export {
  opImpact,
  impactMode,
  recordReport,
  recordFeedback,
  type ImpactMode,
  type ImpactItem,
  type ImpactReport,
  type ImpactOptions,
  type ImpactOutcome,
} from "./ops/impact.js";
export {
  evalGoldenSet,
  feedbackReport,
  loadGoldenFile,
  type EvalCaseResult,
  type EvalOptions,
  type EvalResult,
  type FeedbackReport,
  type GoldenChange,
  type SignalStats,
} from "./ops/impactEval.js";
export {
  opSuggestMetadata,
  suggestFrontMatter,
  type MetadataProposal,
  type SuggestOptions,
  type SuggestResult,
} from "./ops/suggestMetadata.js";
export {
  WordHashEmbedder,
  HeuristicLlmClient,
  AzureChatLlmClient,
  makeImpactProviders,
  type ImpactProviders,
  type AzureChatConfig,
} from "./ops/localProviders.js";
export { opAttach, type AttachOptions, type AttachResult } from "./ops/attach.js";
export { opSearch, type SearchOptions, type SearchOpResult } from "./ops/search.js";
