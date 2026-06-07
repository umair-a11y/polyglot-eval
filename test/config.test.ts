/**
 * Tests for config validation. A mis-parsed evalset must FAIL LOUDLY, never
 * produce confident-but-wrong numbers.
 */

import { describe, expect, test } from "bun:test";
import { parseEvalSet } from "../src/config";

const VALID = {
  locales: ["en", "ur"],
  cases: [{ id: "a", input: "hi" }],
  model: { backend: "mock" },
  judge: { backend: "mock" },
};

describe("parseEvalSet (valid)", () => {
  test("parses a minimal valid set with defaults", () => {
    const set = parseEvalSet(VALID);
    expect(set.locales).toEqual(["en", "ur"]);
    expect(set.baseline).toBe("en"); // default
    expect(set.regression?.threshold).toBe(0.15); // default
  });

  test("honours explicit baseline and threshold", () => {
    const set = parseEvalSet({
      ...VALID,
      baseline: "ur",
      regression: { threshold: 0.25, baseline: "ur" },
    });
    expect(set.baseline).toBe("ur");
    expect(set.regression?.threshold).toBe(0.25);
  });

  test("preserves optional reference and assertion on cases", () => {
    const set = parseEvalSet({
      ...VALID,
      cases: [{ id: "a", input: "hi", reference: "ref", assertion: "must X" }],
    });
    expect(set.cases[0].reference).toBe("ref");
    expect(set.cases[0].assertion).toBe("must X");
  });
});

describe("parseEvalSet (invalid)", () => {
  test("rejects empty locales", () => {
    expect(() => parseEvalSet({ ...VALID, locales: [] })).toThrow(/locales/);
  });

  test("rejects baseline not in locales", () => {
    expect(() => parseEvalSet({ ...VALID, baseline: "fr" })).toThrow(/baseline/);
  });

  test("rejects empty cases", () => {
    expect(() => parseEvalSet({ ...VALID, cases: [] })).toThrow(/cases/);
  });

  test("rejects duplicate case ids", () => {
    expect(() =>
      parseEvalSet({
        ...VALID,
        cases: [
          { id: "a", input: "x" },
          { id: "a", input: "y" },
        ],
      }),
    ).toThrow(/duplicate/);
  });

  test("rejects unknown backend", () => {
    expect(() =>
      parseEvalSet({ ...VALID, model: { backend: "magic" } }),
    ).toThrow(/backend/);
  });

  test("rejects command backend with no command", () => {
    expect(() =>
      parseEvalSet({ ...VALID, model: { backend: "command" } }),
    ).toThrow(/command/);
  });

  test("rejects confidenceFloor out of range", () => {
    expect(() =>
      parseEvalSet({ ...VALID, judge: { backend: "mock", confidenceFloor: 2 } }),
    ).toThrow(/confidenceFloor/);
  });

  test("rejects threshold out of range", () => {
    expect(() =>
      parseEvalSet({ ...VALID, regression: { threshold: -1 } }),
    ).toThrow(/threshold/);
  });
});
