/**
 * The run loop: for each (case x locale), get a model output and a judge
 * verdict, turn it into a ScoredResult, then build the full report.
 *
 * The loop is backend-agnostic: it takes the model fn and judge fn as inputs,
 * so tests can pass the deterministic mocks and get an identical report every
 * time without touching the network.
 */

import type { EvalSet, EvalReport, ScoredResult } from "./types";
import type { ModelFn, JudgeFn } from "./backends";
import { getModelBackend, getJudgeBackend } from "./backends";
import { buildScoredResult, buildReport } from "./aggregate";
import { effectiveBaseline, effectiveConfidenceFloor, effectiveThreshold } from "./config";

export interface RunOptions {
  /** Override the model backend fn (used by tests). */
  modelFn?: ModelFn;
  /** Override the judge backend fn (used by tests). */
  judgeFn?: JudgeFn;
  /** Called after each cell completes, for progress reporting. */
  onProgress?: (done: number, total: number, cell: ScoredResult) => void;
}

/** Run an evalset end to end and produce a report. */
export async function runEval(set: EvalSet, opts: RunOptions = {}): Promise<EvalReport> {
  const modelFn = opts.modelFn ?? getModelBackend(set.model.backend);
  const judgeFn = opts.judgeFn ?? getJudgeBackend(set.judge.backend);
  const confidenceFloor = effectiveConfidenceFloor(set);
  const baseline = String(effectiveBaseline(set));
  const threshold = effectiveThreshold(set);

  const cells: ScoredResult[] = [];
  const total = set.cases.length * set.locales.length;
  let done = 0;

  // Deterministic, ordered iteration: case-major, locale-minor. This ordering
  // is part of the contract the tests rely on.
  for (const testCase of set.cases) {
    for (const locale of set.locales) {
      const output = await modelFn(testCase, locale, set.model);
      const verdict = await judgeFn(testCase, locale, output, set.judge);
      const scored = buildScoredResult({
        caseId: testCase.id,
        locale,
        output,
        verdict,
        confidenceFloor,
        referenceBased: typeof testCase.reference === "string",
      });
      cells.push(scored);
      done++;
      opts.onProgress?.(done, total, scored);
    }
  }

  return buildReport({
    locales: set.locales,
    baseline,
    threshold,
    confidenceFloor,
    cells,
  });
}
