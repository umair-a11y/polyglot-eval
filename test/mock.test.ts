/**
 * Tests for the deterministic mock backends. The whole point of the mocks is
 * reproducibility, so these tests pin that down.
 */

import { describe, expect, test } from "bun:test";
import { hash32, mockModel, mockJudge } from "../src/backends/mock";
import type { TestCase } from "../src/types";

const noModelCfg = { backend: "mock" as const };
const noJudgeCfg = { backend: "mock" as const };

describe("hash32", () => {
  test("is deterministic and in [0,1)", () => {
    const a = hash32("hello");
    const b = hash32("hello");
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });

  test("differs for different inputs", () => {
    expect(hash32("a")).not.toBe(hash32("b"));
  });
});

describe("mockModel", () => {
  test("produces a stable locale-tagged output", async () => {
    const tc: TestCase = { id: "c1", input: "Explain photosynthesis" };
    const o1 = await mockModel(tc, "ur", noModelCfg);
    const o2 = await mockModel(tc, "ur", noModelCfg);
    expect(o1.text).toBe(o2.text);
    expect(o1.text).toContain("[ur]");
    expect(o1.text).toContain("c1");
  });
});

describe("mockJudge", () => {
  test("is fully deterministic for a fixed (case, locale, output)", async () => {
    const tc: TestCase = { id: "c1", input: "x" };
    const out = await mockModel(tc, "hi", noModelCfg);
    const v1 = await mockJudge(tc, "hi", out, noJudgeCfg);
    const v2 = await mockJudge(tc, "hi", out, noJudgeCfg);
    expect(v1).toEqual(v2);
  });

  test("English scores and confidence higher than Urdu/Punjabi (the core simulated effect)", async () => {
    const tc: TestCase = { id: "c1", input: "x" };
    const enOut = await mockModel(tc, "en", noModelCfg);
    const urOut = await mockModel(tc, "ur", noModelCfg);
    const paOut = await mockModel(tc, "pa", noModelCfg);
    const en = await mockJudge(tc, "en", enOut, noJudgeCfg);
    const ur = await mockJudge(tc, "ur", urOut, noJudgeCfg);
    const pa = await mockJudge(tc, "pa", paOut, noJudgeCfg);

    expect(en.score).toBeGreaterThan(ur.score);
    expect(en.confidence).toBeGreaterThan(ur.confidence);
    expect(en.score).toBeGreaterThan(pa.score);
    expect(en.confidence).toBeGreaterThan(pa.confidence);
  });

  test("reference-based judging gets a confidence boost over reference-less", async () => {
    const withRef: TestCase = { id: "c1", input: "x", reference: "gold" };
    const withoutRef: TestCase = { id: "c1", input: "x" };
    const out = await mockModel(withRef, "hi", noModelCfg);
    const refV = await mockJudge(withRef, "hi", out, noJudgeCfg);
    const noRefV = await mockJudge(withoutRef, "hi", out, noJudgeCfg);
    expect(refV.confidence).toBeGreaterThan(noRefV.confidence);
    expect(refV.rationale).toContain("reference-based");
    expect(noRefV.rationale).toContain("reference-less");
  });

  test("Punjabi confidence is low enough to trip the default needs-human floor", async () => {
    const tc: TestCase = { id: "c1", input: "x" };
    const out = await mockModel(tc, "pa", noModelCfg);
    const v = await mockJudge(tc, "pa", out, noJudgeCfg);
    // Default confidence floor is 0.5; pa is centred at 0.4.
    expect(v.confidence).toBeLessThanOrEqual(0.5);
  });
});
