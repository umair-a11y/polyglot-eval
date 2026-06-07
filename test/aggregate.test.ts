/**
 * Tests for the pure aggregation + regression math. No backends, no I/O.
 */

import { describe, expect, test } from "bun:test";
import {
  buildScoredResult,
  summarizeLocale,
  summarizeAll,
  detectRegressions,
  buildReport,
  clamp01,
} from "../src/aggregate";
import type { ScoredResult } from "../src/types";

function cell(
  locale: string,
  score: number,
  confidence: number,
  floor = 0.5,
  id = "c1",
): ScoredResult {
  return buildScoredResult({
    caseId: id,
    locale,
    output: { text: "x" },
    verdict: { score, confidence, rationale: "r" },
    confidenceFloor: floor,
    referenceBased: false,
  });
}

describe("clamp01", () => {
  test("clamps out-of-range and NaN", () => {
    expect(clamp01(-0.2)).toBe(0);
    expect(clamp01(1.5)).toBe(1);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(Number.NaN)).toBe(0);
  });
});

describe("needs-human labeling", () => {
  test("confidence at or below floor is flagged needs-human", () => {
    expect(cell("ur", 0.9, 0.5).needsHuman).toBe(true); // == floor
    expect(cell("ur", 0.9, 0.49).needsHuman).toBe(true); // below
    expect(cell("ur", 0.9, 0.51).needsHuman).toBe(false); // above
  });

  test("score and confidence are clamped into [0,1]", () => {
    const c = cell("en", 1.4, -0.3);
    expect(c.score).toBe(1);
    expect(c.confidence).toBe(0);
    expect(c.needsHuman).toBe(true);
  });
});

describe("summarizeLocale", () => {
  test("mean uses only trusted cells", () => {
    const cells = [
      cell("hi", 0.8, 0.9, 0.5, "a"), // trusted
      cell("hi", 0.6, 0.9, 0.5, "b"), // trusted
      cell("hi", 0.1, 0.2, 0.5, "c"), // needs-human, excluded
    ];
    const s = summarizeLocale("hi", cells);
    expect(s.trustedCount).toBe(2);
    expect(s.needsHumanCount).toBe(1);
    expect(s.totalCount).toBe(3);
    expect(s.meanScore).toBeCloseTo(0.7, 10); // (0.8 + 0.6) / 2, NOT dragged by 0.1
  });

  test("zero trusted cells yields meanScore 0 and trustedCount 0", () => {
    const cells = [cell("pa", 0.9, 0.1, 0.5, "a")];
    const s = summarizeLocale("pa", cells);
    expect(s.trustedCount).toBe(0);
    expect(s.meanScore).toBe(0);
  });
});

describe("detectRegressions", () => {
  test("flags a locale below baseline by more than threshold", () => {
    const cells = [
      cell("en", 0.9, 0.9, 0.5, "a"),
      cell("ur", 0.6, 0.9, 0.5, "a"), // 0.3 below baseline
    ];
    const summaries = summarizeAll(["en", "ur"], cells);
    const flags = detectRegressions(summaries, "en", 0.15);
    expect(flags).toHaveLength(1);
    expect(flags[0].locale).toBe("ur");
    expect(flags[0].drop).toBeCloseTo(0.3, 10);
  });

  test("does NOT flag a drop equal to threshold (strictly greater required)", () => {
    const cells = [
      cell("en", 0.9, 0.9, 0.5, "a"),
      cell("hi", 0.75, 0.9, 0.5, "a"), // exactly 0.15 below
    ];
    const summaries = summarizeAll(["en", "hi"], cells);
    expect(detectRegressions(summaries, "en", 0.15)).toHaveLength(0);
  });

  test("baseline itself is never flagged", () => {
    const cells = [cell("en", 0.2, 0.9, 0.5, "a")];
    const summaries = summarizeAll(["en"], cells);
    expect(detectRegressions(summaries, "en", 0.15)).toHaveLength(0);
  });

  test("a locale with no trusted signal is skipped, not falsely flagged", () => {
    const cells = [
      cell("en", 0.9, 0.9, 0.5, "a"),
      cell("pa", 0.0, 0.1, 0.5, "a"), // all needs-human -> no signal
    ];
    const summaries = summarizeAll(["en", "pa"], cells);
    const flags = detectRegressions(summaries, "en", 0.15);
    expect(flags).toHaveLength(0);
  });

  test("when baseline has no trusted signal, no regressions are claimed", () => {
    const cells = [
      cell("en", 0.9, 0.1, 0.5, "a"), // baseline all needs-human
      cell("ur", 0.2, 0.9, 0.5, "a"),
    ];
    const summaries = summarizeAll(["en", "ur"], cells);
    expect(detectRegressions(summaries, "en", 0.15)).toHaveLength(0);
  });

  test("higher-than-baseline locales are never flagged", () => {
    const cells = [
      cell("en", 0.6, 0.9, 0.5, "a"),
      cell("hi", 0.95, 0.9, 0.5, "a"),
    ];
    const summaries = summarizeAll(["en", "hi"], cells);
    expect(detectRegressions(summaries, "en", 0.15)).toHaveLength(0);
  });
});

describe("buildReport", () => {
  test("assembles summaries, regressions, and needs-human list", () => {
    const cells = [
      cell("en", 0.9, 0.9, 0.5, "a"),
      cell("ur", 0.5, 0.9, 0.5, "a"), // regression: 0.4 drop
      cell("pa", 0.9, 0.1, 0.5, "a"), // needs-human
    ];
    const report = buildReport({
      locales: ["en", "ur", "pa"],
      baseline: "en",
      threshold: 0.15,
      confidenceFloor: 0.5,
      cells,
    });
    expect(report.localeSummaries).toHaveLength(3);
    expect(report.regressions.map((r) => r.locale)).toEqual(["ur"]);
    expect(report.needsHuman).toHaveLength(1);
    expect(report.needsHuman[0].locale).toBe("pa");
  });
});
