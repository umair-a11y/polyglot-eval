/**
 * Core type definitions for polyglot-eval.
 *
 * The design splits cleanly into three concerns:
 *  - configuration (what the user writes in evalset.yaml)
 *  - backends (how we get a model output and a judge score)
 *  - results / aggregation (the deterministic math we test offline)
 */

/** A single test case from the evalset. */
export interface TestCase {
  id: string;
  /** The prompt / task given to the model. */
  input: string;
  /** Optional gold reference. If present, the judge can score reference-based. */
  reference?: string;
  /**
   * Optional natural-language assertion describing what a good answer must do.
   * Passed to the judge as extra rubric context.
   */
  assertion?: string;
}

/** Full parsed evalset configuration. */
export interface EvalSet {
  /** Locale codes to run every case against, e.g. ["en", "hi", "ur", "pa"]. */
  locales: string[];
  /** Which locale is the baseline for regression comparison. Defaults to "en". */
  baseline?: string;
  /** Test cases. */
  cases: TestCase[];
  /** Model backend configuration. */
  model: ModelConfig;
  /** Judge backend configuration. */
  judge: JudgeConfig;
  /** Regression settings. */
  regression?: RegressionConfig;
}

export type BackendKind = "mock" | "command" | "openai" | "anthropic";

/** Configuration for the model under test. */
export interface ModelConfig {
  backend: BackendKind;
  /**
   * For the "command" backend: a shell command template.
   * Supports {{input}} and {{locale}} placeholders.
   */
  command?: string;
  /** For API backends: model name, e.g. "gpt-4o-mini" or "claude-3-5-sonnet". */
  name?: string;
}

/** Configuration for the LLM-as-judge. */
export interface JudgeConfig {
  backend: BackendKind;
  command?: string;
  name?: string;
  /**
   * Scores at or below this confidence are labeled "needs-human"
   * instead of being trusted as a number. Default 0.5.
   */
  confidenceFloor?: number;
}

/** Configuration for regression detection. */
export interface RegressionConfig {
  /**
   * A locale is flagged if its mean score falls below the baseline mean
   * by more than this absolute amount. Default 0.15.
   */
  threshold?: number;
  /** Which locale is the baseline. Overrides EvalSet.baseline if set. */
  baseline?: string;
}

/** What a model backend returns for one (case, locale). */
export interface ModelOutput {
  text: string;
}

/**
 * What a judge backend returns for one (case, locale).
 * The honesty contract: the judge MUST report its own confidence so we can
 * refuse to trust low-confidence numbers for low-resource languages.
 */
export interface JudgeVerdict {
  /** Quality score in [0, 1]. */
  score: number;
  /** Judge's self-reported confidence in [0, 1]. */
  confidence: number;
  /** Short human-readable justification. */
  rationale: string;
}

/** A fully scored single (case, locale) cell. */
export interface ScoredResult {
  caseId: string;
  locale: string;
  output: string;
  score: number;
  confidence: number;
  rationale: string;
  /**
   * True when confidence <= confidenceFloor. When true the score is NOT
   * trusted for aggregation and the cell is surfaced for human review.
   */
  needsHuman: boolean;
  referenceBased: boolean;
}

/** Per-locale aggregate. */
export interface LocaleSummary {
  locale: string;
  /** Mean of TRUSTED scores only (needs-human cells excluded). */
  meanScore: number;
  /** Count of trusted cells contributing to meanScore. */
  trustedCount: number;
  /** Count of cells flagged needs-human. */
  needsHumanCount: number;
  /** Total cells for this locale. */
  totalCount: number;
}

/** A flagged regression against the baseline. */
export interface RegressionFlag {
  locale: string;
  baselineLocale: string;
  baselineMean: number;
  localeMean: number;
  /** baselineMean - localeMean (positive = worse than baseline). */
  drop: number;
  threshold: number;
}

/** The complete report produced by a run. */
export interface EvalReport {
  baseline: string;
  threshold: number;
  confidenceFloor: number;
  results: ScoredResult[];
  localeSummaries: LocaleSummary[];
  regressions: RegressionFlag[];
  /** Cells that need a human because the judge was not confident. */
  needsHuman: ScoredResult[];
}
