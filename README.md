# polyglot-eval

Run an LLM eval suite across multiple locales and flag quality regressions in
low-resource languages that English-first eval tools tend to miss.

Status: v0.1. Working and tested offline. The real API backends are wired but
have only been exercised by hand, not by the test suite (see Limitations).

## The problem

Most eval tools (promptfoo, deepeval, and friends) are excellent, but their
default rubrics, examples, and intuitions are built around English. When you
ship a product that also serves Hindi, Urdu, Punjabi, or Arabic speakers, an
English-passing eval can stay green while the experience in those languages
quietly degrades. The model writes stilted, literal, or subtly wrong text and
nobody notices, because the suite never compared per language.

polyglot-eval makes the per-language comparison the main thing. It runs every
test case across every locale you list, scores each output with a
language-aware LLM judge, and tells you which locales fell behind your English
baseline by more than a threshold you set.

The maintainer is a native Urdu, Hindi, and Punjabi speaker. That is why this
tool leans hard on one honest admission: an LLM judging output in a
low-resource language is itself unreliable. So every judge score carries a
confidence, and low-confidence scores get a "needs-human" label instead of a
made-up number.

## Quick start (offline, no API key)

You need [Bun](https://bun.sh). Then:

```sh
bun install
bun run src/cli.ts run examples/evalset.yaml
```

This runs the bundled example with deterministic MOCK backends. No key, no
network. It produces a real report immediately. The mock judge deliberately
simulates the effect this tool exists to catch: lower quality and lower judge
confidence in low-resource locales.

Example output:

```
polyglot-eval report
============================================================
baseline=en  threshold=0.15  confidence-floor=0.5

Per-locale quality (trusted mean; needs-human excluded)
------------------------------------------------------------
en   ##################--  91.1%  trusted=5/5
hi   ################----  81.8%  trusted=5/5
ur   #############-------  63.1%  trusted=2/5  needs-human=3  <-- REGRESSION
pa   --------------------    n/a  trusted=0/5  needs-human=5
ar   ##############------  70.9%  trusted=5/5  <-- REGRESSION

REGRESSIONS (2)
------------------------------------------------------------
ur: 63.1% vs en 91.1% (drop 28.0% > threshold 15.0%)
ar: 70.9% vs en 91.1% (drop 20.2% > threshold 15.0%)

NEEDS HUMAN REVIEW (8)
low judge confidence -> score NOT trusted
------------------------------------------------------------
greeting [pa]  raw-score=51.7%  confidence=46.7%
...
```

Read it like this:

- Each locale gets a trusted mean. "Trusted" means the judge was confident
  enough to count the score. Punjabi here is "n/a" because every Punjabi cell
  was too uncertain to trust, which is more honest than printing a fake 50%.
- A locale is flagged REGRESSION when its trusted mean falls below the English
  baseline by more than the threshold.
- NEEDS HUMAN REVIEW lists every cell the judge was not confident about. These
  do not count toward any mean and do not, on their own, fail the run.

The process exits 1 when there is at least one regression, so it drops into CI
cleanly. JSON output for machines:

```sh
bun run src/cli.ts run examples/evalset.yaml --json --out report.json
```

## Configuring a real run

Everything lives in one `evalset.yaml`. The shape:

```yaml
locales: [en, hi, ur, pa, ar]   # run every case against each
baseline: en                    # the locale to compare against

model:                          # the thing being evaluated
  backend: mock                 # mock | command | openai | anthropic

judge:                          # the LLM-as-judge
  backend: mock
  confidenceFloor: 0.5          # scores at or below this become needs-human

regression:
  threshold: 0.15               # flag a locale this far below baseline

cases:
  - id: greeting
    input: "Write a warm greeting for a new customer."
    reference: "A friendly, professional welcome."   # optional, enables reference-based judging
    assertion: "Must be polite and natural."          # optional rubric hint
```

### Backends

Backends are pluggable. v0.1 ships four:

`mock`
: Deterministic, offline, no key. The tested path. Use it for the demo, for
  CI of this repo, and for sanity-checking your config before spending tokens.

`command`
: Shells out to any command you give, with `{{input}}` and `{{locale}}`
  substituted. This makes any CLI or script an evaluable model. Inputs are
  shell-escaped, so prompt text cannot inject commands.

  ```yaml
  model:
    backend: command
    command: "my-llm-cli --lang {{locale}} --prompt {{input}}"
  ```

`openai`
: Calls the OpenAI chat completions API. Reads `OPENAI_API_KEY` from the
  environment. Set `model.name` (default `gpt-4o-mini`) and, for the judge,
  `judge.name`.

`anthropic`
: Calls the Anthropic messages API. Reads `ANTHROPIC_API_KEY`. Set
  `model.name` (default `claude-3-5-haiku-latest`) and `judge.name`
  (default `claude-3-5-sonnet-latest`).

Copy `.env.example` to `.env` and fill in whichever key you need:

```sh
cp .env.example .env
# edit .env, then:
bun --env-file=.env run src/cli.ts run evalset.yaml
```

The model backend and the judge backend are configured independently. A common
setup is a cheap model under test with a stronger judge.

Note: there is no `command` judge. A judge has to return a structured
score and confidence, which a free-form command cannot guarantee. Use `mock`
for offline or `openai` / `anthropic` for real judging.

## The multilingual judging caveat (read this)

This tool uses an LLM to judge text in languages where LLMs are weakest. That
is a real and unavoidable tension, and pretending otherwise would defeat the
purpose. Concretely:

- A judge can be wrong about Urdu or Punjabi fluency in ways it would never be
  wrong about English. It can reward a literal translation that a native
  speaker would find awkward, or penalize a correct regional form it has not
  seen often.
- So a low-resource regression flag from this tool is a signal to go look, not
  a verdict. The honest output is "these locales look worse and here is where",
  not "your Punjabi is exactly 55% good".

The `confidenceFloor` exists precisely for this. When the judge reports low
confidence, the cell becomes needs-human and its number is not trusted in any
average. If you are a native speaker of the languages you test, treat the
needs-human list as your review queue. The tool's job is to point you at the
right cells, not to replace your judgement.

## Using it as a library

It is library-first. The CLI is a thin wrapper.

```ts
import { parseEvalSet, runEval, renderText } from "polyglot-eval";

const set = parseEvalSet(myConfigObject);
const report = await runEval(set);
console.log(renderText(report));
console.log(report.regressions);   // structured flags
console.log(report.needsHuman);    // cells to review by hand
```

## Tests

```sh
bun test
```

The suite is fully offline and deterministic. It covers the per-locale
aggregation, the regression-flag logic (including the floating-point edge at
exactly the threshold), the needs-human labeling, config validation, shell
escaping in the command backend, and a full pipeline run through the real
runner with mock backends.

## Limitations (v0.1, honest list)

- The OpenAI and Anthropic backends are wired and type-checked but are not
  covered by the automated tests, because that needs real keys and network.
  The pure helpers around them (prompt building, JSON parsing) are tested.
  Treat the API paths as "should work, verify with your own key".
- The mock numbers are illustrative, not a benchmark of any real model. They
  exist to exercise the pipeline and to demonstrate the regression and
  needs-human mechanics.
- There is no caching, no retry, and no parallelism yet. Large suites against
  real APIs will be slow and will spend tokens linearly.
- The judge rubric is general. It is not yet tuned per language, which is the
  obvious next step and the thing a native speaker would improve first.
- One judge, one pass. No ensemble, no self-consistency, no human-in-the-loop
  workflow beyond the needs-human list.

## License

MIT. Copyright (c) 2026 Umair Gill.
