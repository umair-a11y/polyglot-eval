# AGENTS.md

Guidance for AI coding agents working on polyglot-eval.

## What this project is

polyglot-eval is a multilingual LLM eval runner. It runs each test case across
several locales, scores each output with a language-aware LLM judge, and flags
locales whose quality drops below an English baseline. Its distinguishing idea
is honesty about low-resource-language judging: every judge score carries a
confidence, and low-confidence scores are labeled "needs-human" rather than
trusted as a number.

The full pipeline runs offline through deterministic mock backends, which is
also how it is tested.

## Stack and conventions

- Runtime: Bun (TypeScript, ESM). No build step. Run files directly with `bun`.
- Zero runtime dependencies. YAML parsing uses the built-in `Bun.YAML`. The
  API backends use raw `fetch`, not vendor SDKs. Keep it that way unless there
  is a strong reason not to.
- TypeScript is strict, including `noUnusedLocals` and `noUnusedParameters`.
- No em dashes or en dashes in user-facing text. Straight quotes only.

## Layout

```
src/
  types.ts            all shared types (config, backends, results)
  aggregate.ts        PURE math: summaries, regression flags, needs-human rule
  config.ts           evalset.yaml loading + strict validation
  runner.ts           the case x locale loop; backend-agnostic
  report.ts           text + JSON rendering, CI exit code
  cli.ts              argv parsing and the `run` command
  index.ts            library entry point (barrel)
  backends/
    index.ts          registry: kind -> model fn / judge fn
    mock.ts           deterministic offline model + judge (the tested path)
    command.ts        shell-out model backend with safe escaping
    api.ts            OpenAI + Anthropic model and judge backends
test/                 bun:test suites, fully offline
examples/evalset.yaml runnable demo config
```

## Invariants to preserve

These are the load-bearing design rules. Do not break them without updating the
tests and the README to match.

1. `aggregate.ts` is pure. No I/O, no randomness, no backend calls. It is the
   most important thing to keep testable.
2. The needs-human rule: a cell with judge confidence at or below
   `confidenceFloor` is excluded from the trusted mean and surfaced for review.
   It must never silently contribute a number to an average.
3. Regression detection uses a strict "greater than threshold" comparison with
   a small floating-point epsilon, so a drop exactly at the threshold is not a
   regression. There is a test pinning this; keep it green.
4. A locale (or baseline) with zero trusted cells is never compared and never
   falsely flagged.
5. The mock backends are deterministic. Same input, same output, every run.
   The pipeline test asserts byte-for-byte reproducibility of the JSON report.
6. The `command` model backend shell-escapes all substituted text. There is a
   test that injection via case input does not execute. Keep it.

## How to work here

- Write or update a test first, then change the code. Run `bun test`.
- Run `bun run typecheck` (strict) before considering a change done.
- Sanity-check behaviour end to end with the demo:
  `bun run src/cli.ts run examples/evalset.yaml`.
- When you add a backend, register it in `backends/index.ts` and add it to the
  `BackendKind` union in `types.ts` and the validator in `config.ts`.

## Good first improvements

- Per-language judge rubrics (the README calls this out as the obvious next
  step). A native speaker's review of the prompt wording would matter most.
- Concurrency for real API runs, with a configurable concurrency limit.
- Caching of model and judge calls keyed by (case, locale, backend, prompt).
- A retry-with-backoff wrapper around the `fetch` calls in `api.ts`.
- An automated, key-gated smoke test for the API backends that is skipped when
  no key is present.

## How we would use Codex to maintain this

This is a plan for ongoing maintenance, not a record of past work. We have not
yet run any of this against this repository.

- Routine upkeep (dependency bumps, small refactors, doc fixes) is a good fit
  for the Codex CLI in a sandbox. The whole test suite is offline and
  deterministic, so an agent can validate its own change with a single
  `bun test` and a `bun run typecheck`, with no keys and no network.
- For a change request, the intended loop is: state the task, let Codex read
  this file and the invariants above, make the edit test-first, then gate the
  result on `bun test` passing and the typecheck being clean before a human
  reviews the diff.
- The deterministic mocks are the safety rail. Because the pipeline test
  asserts a reproducible report, an agent change that perturbs the math or the
  ordering will fail loudly rather than drift silently.
- The API backends are the one area an agent cannot fully self-verify offline.
  Changes there should be small, keep the pure helpers (prompt building, JSON
  parsing) covered by tests, and be flagged for a human to verify with a real
  key.
