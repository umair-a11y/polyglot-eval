/**
 * End-to-end pipeline test using the deterministic mock backends through the
 * REAL runner and config validator. This is the integration-first test
 * (Article IX): no stubs for the math, no network, fully reproducible.
 */

import { describe, expect, test } from "bun:test";
import { parseEvalSet } from "../src/config";
import { runEval } from "../src/runner";
import { getModelBackend, getJudgeBackend } from "../src/backends";
import { renderText, renderJson, exitCodeFor } from "../src/report";

const RAW_SET = {
  locales: ["en", "hi", "ur", "pa"],
  baseline: "en",
  cases: [
    { id: "greet", input: "Say hello", reference: "Hello" },
    { id: "explain", input: "Explain gravity", assertion: "must mention mass" },
    { id: "summarize", input: "Summarize the water cycle" },
  ],
  model: { backend: "mock" },
  judge: { backend: "mock", confidenceFloor: 0.5 },
  regression: { threshold: 0.15 },
};

describe("full mock pipeline", () => {
  test("runs every case x locale through the real runner", async () => {
    const set = parseEvalSet(RAW_SET);
    const report = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });
    // 3 cases x 4 locales = 12 cells.
    expect(report.results).toHaveLength(12);
    expect(report.localeSummaries.map((s) => s.locale)).toEqual([
      "en",
      "hi",
      "ur",
      "pa",
    ]);
  });

  test("is byte-for-byte reproducible across runs", async () => {
    const set = parseEvalSet(RAW_SET);
    const r1 = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });
    const r2 = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });
    expect(renderJson(r1)).toBe(renderJson(r2));
  });

  test("flags low-resource regressions and produces needs-human cells", async () => {
    const set = parseEvalSet(RAW_SET);
    const report = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });

    const flagged = report.regressions.map((r) => r.locale);
    // Urdu and Punjabi are biased low in the mock; at least one must flag.
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged).not.toContain("en"); // baseline never flags

    // Punjabi confidence is centred at 0.4 -> should yield needs-human cells.
    const paNeedsHuman = report.needsHuman.filter((c) => c.locale === "pa");
    expect(paNeedsHuman.length).toBeGreaterThan(0);
  });

  test("English baseline ranks highest among locales", async () => {
    const set = parseEvalSet(RAW_SET);
    const report = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });
    const en = report.localeSummaries.find((s) => s.locale === "en")!;
    for (const s of report.localeSummaries) {
      if (s.locale === "en") continue;
      if (s.trustedCount === 0) continue;
      expect(en.meanScore).toBeGreaterThanOrEqual(s.meanScore);
    }
  });

  test("exit code is non-zero when regressions exist", async () => {
    const set = parseEvalSet(RAW_SET);
    const report = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });
    expect(exitCodeFor(report)).toBe(report.regressions.length > 0 ? 1 : 0);
  });

  test("text report mentions regressions and needs-human sections", async () => {
    const set = parseEvalSet(RAW_SET);
    const report = await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
    });
    const text = renderText(report);
    expect(text).toContain("polyglot-eval report");
    expect(text).toContain("Per-locale quality");
    if (report.regressions.length > 0) {
      expect(text).toContain("REGRESSION");
    }
    if (report.needsHuman.length > 0) {
      expect(text).toContain("NEEDS HUMAN REVIEW");
    }
  });

  test("progress callback fires once per cell", async () => {
    const set = parseEvalSet(RAW_SET);
    let count = 0;
    await runEval(set, {
      modelFn: getModelBackend("mock"),
      judgeFn: getJudgeBackend("mock"),
      onProgress: () => {
        count++;
      },
    });
    expect(count).toBe(12);
  });
});
