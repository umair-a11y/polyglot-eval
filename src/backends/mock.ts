/**
 * Deterministic MOCK backends.
 *
 * These let the WHOLE pipeline (model -> judge -> aggregation -> regression)
 * run offline with zero API keys and produce identical output every time. They
 * are how the test suite exercises real code paths instead of stubbing them.
 *
 * The mock judge deliberately simulates the real-world phenomenon this tool
 * exists to catch: lower quality and lower judge-confidence in low-resource
 * locales. It does this with a stable per-locale bias table, NOT randomness, so
 * results are reproducible.
 */

import type {
  JudgeVerdict,
  ModelConfig,
  ModelOutput,
  JudgeConfig,
  TestCase,
} from "../types";

/** Tiny deterministic string hash (FNV-1a, 32-bit). */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Force unsigned and normalise to [0, 1).
  return (h >>> 0) / 0xffffffff;
}

/**
 * Per-locale quality bias used by the mock to imitate reality:
 *  - en: high quality, high confidence (the baseline)
 *  - hi: slightly lower
 *  - ur / pa: noticeably lower quality AND lower judge confidence, so some
 *    cells trip the needs-human label. This is exactly the failure mode the
 *    real tool is built to surface.
 * Unknown locales fall back to a neutral middle.
 */
const LOCALE_BIAS: Record<string, { quality: number; confidence: number }> = {
  en: { quality: 0.92, confidence: 0.9 },
  hi: { quality: 0.82, confidence: 0.78 },
  ur: { quality: 0.6, confidence: 0.45 },
  pa: { quality: 0.55, confidence: 0.4 },
  ar: { quality: 0.7, confidence: 0.6 },
};

function biasFor(locale: string): { quality: number; confidence: number } {
  return LOCALE_BIAS[locale] ?? { quality: 0.75, confidence: 0.65 };
}

/**
 * Deterministic mock model. Produces a stable, locale-tagged string. Real
 * backends would call a model here; the mock just synthesises a plausible
 * answer so downstream judging has something concrete to score.
 */
export async function mockModel(
  testCase: TestCase,
  locale: string,
  _config: ModelConfig,
): Promise<ModelOutput> {
  const text = `[${locale}] answer to "${testCase.input}" (case ${testCase.id})`;
  return { text };
}

/**
 * Deterministic mock judge. Combines a per-(case,locale) hash with the locale
 * bias table to produce a stable score + confidence. Reference-based cases get
 * a small confidence boost because a gold answer makes judging more reliable.
 */
export async function mockJudge(
  testCase: TestCase,
  locale: string,
  output: ModelOutput,
  _config: JudgeConfig,
): Promise<JudgeVerdict> {
  const bias = biasFor(locale);
  const jitter = hash32(`${testCase.id}|${locale}|${output.text}`); // [0,1)

  // Score: centred on locale quality, nudged +/-0.1 by deterministic jitter.
  let score = bias.quality + (jitter - 0.5) * 0.2;

  // Confidence: centred on locale confidence, nudged +/-0.1.
  let confidence = bias.confidence + (jitter - 0.5) * 0.2;

  const referenceBased = typeof testCase.reference === "string";
  if (referenceBased) {
    confidence += 0.1; // a gold reference makes the judge more sure
  }

  // Clamp into range (aggregate.clamp01 also clamps, this keeps rationale honest).
  score = Math.max(0, Math.min(1, score));
  confidence = Math.max(0, Math.min(1, confidence));

  const rationale = referenceBased
    ? `mock reference-based judgement for ${locale}`
    : `mock reference-less judgement for ${locale}`;

  return { score, confidence, rationale };
}
