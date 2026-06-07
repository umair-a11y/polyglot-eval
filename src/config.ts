/**
 * evalset.yaml loading + validation.
 *
 * Uses Bun's built-in YAML parser (Bun.YAML) so v0.1 has zero runtime deps.
 * Validation is strict and gives actionable errors, because a silently
 * mis-parsed evalset would produce confident-but-wrong numbers, which is
 * exactly what this tool is supposed to prevent.
 */

import type { EvalSet, ModelConfig, JudgeConfig, TestCase, BackendKind } from "./types";
import {
  DEFAULT_BASELINE,
  DEFAULT_CONFIDENCE_FLOOR,
  DEFAULT_REGRESSION_THRESHOLD,
} from "./aggregate";

const VALID_BACKENDS: BackendKind[] = ["mock", "command", "openai", "anthropic"];

class ConfigError extends Error {}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new ConfigError(msg);
}

function asBackend(value: unknown, where: string): BackendKind {
  assert(
    typeof value === "string" && (VALID_BACKENDS as string[]).includes(value),
    `${where}.backend must be one of ${VALID_BACKENDS.join(", ")} (got ${JSON.stringify(value)})`,
  );
  return value as BackendKind;
}

/** Validate and normalise a raw parsed object into an EvalSet. */
export function parseEvalSet(raw: unknown): EvalSet {
  assert(raw && typeof raw === "object", "evalset must be a YAML mapping");
  const o = raw as Record<string, unknown>;

  // locales
  assert(Array.isArray(o.locales) && o.locales.length > 0, "evalset.locales must be a non-empty list");
  const locales = o.locales.map((l, i) => {
    assert(typeof l === "string" && l.length > 0, `locales[${i}] must be a non-empty string`);
    return l;
  });

  // baseline
  const baseline =
    typeof o.baseline === "string" ? o.baseline : DEFAULT_BASELINE;
  assert(
    locales.includes(baseline),
    `baseline "${baseline}" must be one of the configured locales: ${locales.join(", ")}`,
  );

  // cases
  assert(Array.isArray(o.cases) && o.cases.length > 0, "evalset.cases must be a non-empty list");
  const seen = new Set<string>();
  const cases: TestCase[] = o.cases.map((c, i) => {
    assert(c && typeof c === "object", `cases[${i}] must be a mapping`);
    const cc = c as Record<string, unknown>;
    assert(typeof cc.id === "string" && cc.id.length > 0, `cases[${i}].id must be a non-empty string`);
    assert(!seen.has(cc.id), `duplicate case id "${cc.id}"`);
    seen.add(cc.id);
    assert(typeof cc.input === "string" && cc.input.length > 0, `cases[${i}].input must be a non-empty string`);
    const tc: TestCase = { id: cc.id, input: cc.input };
    if (cc.reference !== undefined) {
      assert(typeof cc.reference === "string", `cases[${i}].reference must be a string`);
      tc.reference = cc.reference;
    }
    if (cc.assertion !== undefined) {
      assert(typeof cc.assertion === "string", `cases[${i}].assertion must be a string`);
      tc.assertion = cc.assertion;
    }
    return tc;
  });

  // model
  assert(o.model && typeof o.model === "object", "evalset.model is required");
  const mo = o.model as Record<string, unknown>;
  const model: ModelConfig = { backend: asBackend(mo.backend, "model") };
  if (mo.command !== undefined) {
    assert(typeof mo.command === "string", "model.command must be a string");
    model.command = mo.command;
  }
  if (mo.name !== undefined) {
    assert(typeof mo.name === "string", "model.name must be a string");
    model.name = mo.name;
  }
  if (model.backend === "command") {
    assert(model.command, `model.backend is "command" but model.command is missing`);
  }

  // judge
  assert(o.judge && typeof o.judge === "object", "evalset.judge is required");
  const jo = o.judge as Record<string, unknown>;
  const judge: JudgeConfig = { backend: asBackend(jo.backend, "judge") };
  if (jo.name !== undefined) {
    assert(typeof jo.name === "string", "judge.name must be a string");
    judge.name = jo.name;
  }
  if (jo.confidenceFloor !== undefined) {
    assert(
      typeof jo.confidenceFloor === "number" && jo.confidenceFloor >= 0 && jo.confidenceFloor <= 1,
      "judge.confidenceFloor must be a number in [0, 1]",
    );
    judge.confidenceFloor = jo.confidenceFloor;
  }

  // regression
  let threshold = DEFAULT_REGRESSION_THRESHOLD;
  let regBaseline = baseline;
  if (o.regression !== undefined) {
    assert(o.regression && typeof o.regression === "object", "evalset.regression must be a mapping");
    const ro = o.regression as Record<string, unknown>;
    if (ro.threshold !== undefined) {
      assert(
        typeof ro.threshold === "number" && ro.threshold >= 0 && ro.threshold <= 1,
        "regression.threshold must be a number in [0, 1]",
      );
      threshold = ro.threshold;
    }
    if (ro.baseline !== undefined) {
      assert(typeof ro.baseline === "string", "regression.baseline must be a string");
      assert(
        locales.includes(ro.baseline),
        `regression.baseline "${ro.baseline}" must be one of the configured locales`,
      );
      regBaseline = ro.baseline;
    }
  }

  return {
    locales,
    baseline: regBaseline,
    cases,
    model,
    judge,
    regression: { threshold, baseline: regBaseline },
  };
}

/** Load and validate an evalset.yaml from disk. */
export async function loadEvalSet(path: string): Promise<EvalSet> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw new ConfigError(`evalset file not found: ${path}`);
  }
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(text);
  } catch (err) {
    throw new ConfigError(`failed to parse YAML in ${path}: ${(err as Error).message}`);
  }
  return parseEvalSet(parsed);
}

export function effectiveConfidenceFloor(set: EvalSet): number {
  return set.judge.confidenceFloor ?? DEFAULT_CONFIDENCE_FLOOR;
}

export function effectiveThreshold(set: EvalSet): number {
  return set.regression?.threshold ?? DEFAULT_REGRESSION_THRESHOLD;
}

export function effectiveBaseline(set: EvalSet): number | string {
  return set.regression?.baseline ?? set.baseline ?? DEFAULT_BASELINE;
}

export { ConfigError };
