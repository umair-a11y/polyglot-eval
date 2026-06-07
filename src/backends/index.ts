/**
 * Backend registry. Maps a BackendKind to a concrete model fn and judge fn.
 *
 * This is the single seam that makes backends pluggable: the runner only ever
 * asks the registry for "the model fn" and "the judge fn" and never knows which
 * concrete implementation it got.
 */

import type {
  JudgeConfig,
  JudgeVerdict,
  ModelConfig,
  ModelOutput,
  TestCase,
  BackendKind,
} from "../types";

import { mockModel, mockJudge } from "./mock";
import { commandModel } from "./command";
import {
  openaiModel,
  anthropicModel,
  openaiJudge,
  anthropicJudge,
} from "./api";

export type ModelFn = (
  testCase: TestCase,
  locale: string,
  config: ModelConfig,
) => Promise<ModelOutput>;

export type JudgeFn = (
  testCase: TestCase,
  locale: string,
  output: ModelOutput,
  config: JudgeConfig,
) => Promise<JudgeVerdict>;

const MODEL_BACKENDS: Partial<Record<BackendKind, ModelFn>> = {
  mock: mockModel,
  command: commandModel,
  openai: openaiModel,
  anthropic: anthropicModel,
};

const JUDGE_BACKENDS: Partial<Record<BackendKind, JudgeFn>> = {
  mock: mockJudge,
  openai: openaiJudge,
  anthropic: anthropicJudge,
  // Note: there is intentionally no "command" judge in v0.1 — a judge needs
  // structured score+confidence output, which a free-form command cannot
  // guarantee. Use mock for offline, or openai/anthropic for real judging.
};

export function getModelBackend(kind: BackendKind): ModelFn {
  const fn = MODEL_BACKENDS[kind];
  if (!fn) {
    throw new Error(
      `unknown or unsupported model backend "${kind}". Supported: ${Object.keys(MODEL_BACKENDS).join(", ")}`,
    );
  }
  return fn;
}

export function getJudgeBackend(kind: BackendKind): JudgeFn {
  const fn = JUDGE_BACKENDS[kind];
  if (!fn) {
    throw new Error(
      `unknown or unsupported judge backend "${kind}". Supported: ${Object.keys(JUDGE_BACKENDS).join(", ")}`,
    );
  }
  return fn;
}

export { mockModel, mockJudge };
