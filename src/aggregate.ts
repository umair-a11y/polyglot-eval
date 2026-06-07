/**
 * Deterministic aggregation + regression math.
 *
 * This module is pure: no I/O, no backends, no randomness. Everything here is
 * unit-tested offline. The honesty rule lives here too: cells whose judge
 * confidence is at or below the floor are labeled needs-human and excluded
 * from the trusted mean rather than silently contributing a fake number.
 */

import type {
  JudgeVerdict,
  LocaleSummary,
  ModelOutput,
  RegressionFlag,
  ScoredResult,
  EvalReport,
  TestCase,
} from "./types";

export const DEFAULT_CONFIDENCE_FLOOR = 0.5;
export const DEFAULT_REGRESSION_THRESHOLD = 0.15;
export const DEFAULT_BASELINE = "en";

/**
 * Floating-point tolerance for the regression comparison. Without this, a drop
 * of exactly the threshold can read as 0.15000000000000002 > 0.15 in IEEE754
 * and trip a spurious flag. We only flag drops that exceed the threshold by
 * more than this epsilon, so "exactly at threshold" is treated as not-a-regression.
 */
export const REGRESSION_EPSILON = 1e-9;

/** Clamp a number into [0, 1]. Guards against misbehaving backends. */
export function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

/**
 * Turn a raw judge verdict + model output into a ScoredResult, applying the
 * needs-human rule. A cell needs a human when the judge's confidence is at or
 * below the floor. We label rather than discard so nothing is hidden.
 */
export function buildScoredResult(params: {
  caseId: string;
  locale: string;
  output: ModelOutput;
  verdict: JudgeVerdict;
  confidenceFloor: number;
  referenceBased: boolean;
}): ScoredResult {
  const score = clamp01(params.verdict.score);
  const confidence = clamp01(params.verdict.confidence);
  const needsHuman = confidence <= params.confidenceFloor;
  return {
    caseId: params.caseId,
    locale: params.locale,
    output: params.output.text,
    score,
    confidence,
    rationale: params.verdict.rationale,
    needsHuman,
    referenceBased: params.referenceBased,
  };
}

/**
 * Compute one per-locale summary. The mean uses ONLY trusted cells (those not
 * flagged needs-human). If a locale has zero trusted cells, its mean is NaN-safe
 * 0 and trustedCount is 0 so callers can detect "no signal".
 */
export function summarizeLocale(
  locale: string,
  cells: ScoredResult[],
): LocaleSummary {
  const localeCells = cells.filter((c) => c.locale === locale);
  const trusted = localeCells.filter((c) => !c.needsHuman);
  const needsHumanCount = localeCells.length - trusted.length;
  const meanScore =
    trusted.length === 0
      ? 0
      : trusted.reduce((sum, c) => sum + c.score, 0) / trusted.length;
  return {
    locale,
    meanScore,
    trustedCount: trusted.length,
    needsHumanCount,
    totalCount: localeCells.length,
  };
}

/** Compute summaries for every locale, preserving input order. */
export function summarizeAll(
  locales: string[],
  cells: ScoredResult[],
): LocaleSummary[] {
  return locales.map((loc) => summarizeLocale(loc, cells));
}

/**
 * Detect regressions: any non-baseline locale whose trusted mean falls below
 * the baseline mean by more than `threshold`.
 *
 * A locale is only compared when BOTH it and the baseline have at least one
 * trusted cell. A locale with no trusted signal cannot be honestly compared,
 * so it is skipped (and surfaced elsewhere as needs-human), never flagged as a
 * false regression.
 */
export function detectRegressions(
  summaries: LocaleSummary[],
  baseline: string,
  threshold: number,
): RegressionFlag[] {
  const baselineSummary = summaries.find((s) => s.locale === baseline);
  if (!baselineSummary || baselineSummary.trustedCount === 0) {
    // No trusted baseline -> we cannot make any honest claim about regression.
    return [];
  }
  const flags: RegressionFlag[] = [];
  for (const s of summaries) {
    if (s.locale === baseline) continue;
    if (s.trustedCount === 0) continue; // no signal, skip
    const drop = baselineSummary.meanScore - s.meanScore;
    if (drop > threshold + REGRESSION_EPSILON) {
      flags.push({
        locale: s.locale,
        baselineLocale: baseline,
        baselineMean: baselineSummary.meanScore,
        localeMean: s.meanScore,
        drop,
        threshold,
      });
    }
  }
  return flags;
}

/**
 * Assemble the full report from scored cells. Pure: given the same cells and
 * settings it always produces the same report.
 */
export function buildReport(params: {
  locales: string[];
  baseline: string;
  threshold: number;
  confidenceFloor: number;
  cells: ScoredResult[];
}): EvalReport {
  const localeSummaries = summarizeAll(params.locales, params.cells);
  const regressions = detectRegressions(
    localeSummaries,
    params.baseline,
    params.threshold,
  );
  const needsHuman = params.cells.filter((c) => c.needsHuman);
  return {
    baseline: params.baseline,
    threshold: params.threshold,
    confidenceFloor: params.confidenceFloor,
    results: params.cells,
    localeSummaries,
    regressions,
    needsHuman,
  };
}

/** Stable cell key for ordering / dedup. */
export function cellKey(caseId: string, locale: string): string {
  return `${caseId}::${locale}`;
}

/** Re-exported for callers that only need the case shape. */
export type { TestCase };
