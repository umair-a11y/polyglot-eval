/**
 * Library entry point. polyglot-eval is library-first (Article I): the CLI is a
 * thin wrapper over these exports, and you can embed the same pipeline in your
 * own code or CI.
 */

export * from "./types";
export * from "./aggregate";
export { loadEvalSet, parseEvalSet, ConfigError } from "./config";
export { runEval, type RunOptions } from "./runner";
export { renderText, renderJson, exitCodeFor } from "./report";
export {
  getModelBackend,
  getJudgeBackend,
  type ModelFn,
  type JudgeFn,
} from "./backends";
export { mockModel, mockJudge, hash32 } from "./backends/mock";
