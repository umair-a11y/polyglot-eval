/**
 * Real API backends: OpenAI and Anthropic, for BOTH the model and the judge.
 *
 * These are intentionally dependency-free (raw fetch against the public HTTP
 * APIs) so v0.1 has no SDK bloat. They read keys from the environment:
 *   OPENAI_API_KEY, ANTHROPIC_API_KEY
 *
 * IMPORTANT: these are documented and wired but are NOT exercised by the
 * offline test suite (that would require real keys and network). The README
 * is explicit that the mock backends are the tested path and the API backends
 * are "wired, manually verifiable with a key".
 */

import type {
  JudgeConfig,
  JudgeVerdict,
  ModelConfig,
  ModelOutput,
  TestCase,
} from "../types";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `${name} is not set. Add it to your environment or .env to use this backend.`,
    );
  }
  return v;
}

/** One chat completion against OpenAI, returning the assistant text. */
async function openaiChat(model: string, system: string, user: string): Promise<string> {
  const key = requireEnv("OPENAI_API_KEY");
  const res = await fetch(OPENAI_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0,
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI API error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices: { message: { content: string } }[];
  };
  return data.choices[0]?.message?.content?.trim() ?? "";
}

/** One message against Anthropic, returning the assistant text. */
async function anthropicChat(model: string, system: string, user: string): Promise<string> {
  const key = requireEnv("ANTHROPIC_API_KEY");
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      temperature: 0,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as { content: { text: string }[] };
  return data.content.map((c) => c.text).join("").trim();
}

// ---------------------------------------------------------------------------
// Model backends
// ---------------------------------------------------------------------------

export async function openaiModel(
  testCase: TestCase,
  locale: string,
  config: ModelConfig,
): Promise<ModelOutput> {
  const model = config.name ?? "gpt-4o-mini";
  const system = `You are answering in locale "${locale}". Respond naturally and correctly in that language.`;
  const text = await openaiChat(model, system, testCase.input);
  return { text };
}

export async function anthropicModel(
  testCase: TestCase,
  locale: string,
  config: ModelConfig,
): Promise<ModelOutput> {
  const model = config.name ?? "claude-3-5-haiku-latest";
  const system = `You are answering in locale "${locale}". Respond naturally and correctly in that language.`;
  const text = await anthropicChat(model, system, testCase.input);
  return { text };
}

// ---------------------------------------------------------------------------
// Judge backends
// ---------------------------------------------------------------------------

/**
 * Build the judge prompt. The rubric is language-aware and reference-aware, and
 * it REQUIRES the judge to emit its own confidence so we can honour the
 * needs-human contract. Output is strict JSON.
 */
export function buildJudgePrompt(
  testCase: TestCase,
  locale: string,
  output: ModelOutput,
): { system: string; user: string } {
  const referenceBased = typeof testCase.reference === "string";
  const system = [
    `You are a rigorous bilingual evaluator judging an answer written in locale "${locale}".`,
    `Judge fluency, correctness, and natural phrasing IN THAT LANGUAGE, not its English translation.`,
    referenceBased
      ? `A gold reference is provided; score how well the answer matches it in meaning and quality.`
      : `No reference is provided; score the answer on its own merits (reference-less).`,
    `You are likely LESS reliable for low-resource languages. Report LOWER confidence when you are unsure.`,
    `Return STRICT JSON only: {"score": <0..1>, "confidence": <0..1>, "rationale": "<short>"}.`,
  ].join("\n");

  const parts = [
    `INPUT:\n${testCase.input}`,
    testCase.assertion ? `ASSERTION (must hold):\n${testCase.assertion}` : "",
    referenceBased ? `REFERENCE:\n${testCase.reference}` : "",
    `ANSWER TO JUDGE:\n${output.text}`,
  ].filter(Boolean);

  return { system, user: parts.join("\n\n") };
}

/** Parse a judge verdict from model JSON text, tolerating code fences. */
export function parseJudgeJson(raw: string): JudgeVerdict {
  const cleaned = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  let obj: unknown;
  try {
    obj = JSON.parse(cleaned);
  } catch {
    // If the judge did not return clean JSON we cannot trust it. Mark as
    // zero-confidence so the cell becomes needs-human rather than a fake score.
    return { score: 0, confidence: 0, rationale: `unparseable judge output: ${raw.slice(0, 120)}` };
  }
  const o = obj as Record<string, unknown>;
  return {
    score: typeof o.score === "number" ? o.score : 0,
    confidence: typeof o.confidence === "number" ? o.confidence : 0,
    rationale: typeof o.rationale === "string" ? o.rationale : "",
  };
}

export async function openaiJudge(
  testCase: TestCase,
  locale: string,
  output: ModelOutput,
  config: JudgeConfig,
): Promise<JudgeVerdict> {
  const model = config.name ?? "gpt-4o-mini";
  const { system, user } = buildJudgePrompt(testCase, locale, output);
  const raw = await openaiChat(model, system, user);
  return parseJudgeJson(raw);
}

export async function anthropicJudge(
  testCase: TestCase,
  locale: string,
  output: ModelOutput,
  config: JudgeConfig,
): Promise<JudgeVerdict> {
  const model = config.name ?? "claude-3-5-sonnet-latest";
  const { system, user } = buildJudgePrompt(testCase, locale, output);
  const raw = await anthropicChat(model, system, user);
  return parseJudgeJson(raw);
}
