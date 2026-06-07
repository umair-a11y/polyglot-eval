/**
 * Tests for the command backend (shell escaping + real execution) and the
 * API judge prompt/JSON parsing. The command backend runs REAL local commands
 * (echo) so the pipeline-through-a-CLI path is genuinely exercised offline.
 * The API HTTP calls themselves are not exercised (they need keys + network);
 * only their pure helpers are.
 */

import { describe, expect, test } from "bun:test";
import { renderCommand, shellEscape, commandModel } from "../src/backends/command";
import { buildJudgePrompt, parseJudgeJson } from "../src/backends/api";
import { getModelBackend, getJudgeBackend } from "../src/backends";
import type { TestCase } from "../src/types";

describe("shellEscape", () => {
  test("wraps in single quotes", () => {
    expect(shellEscape("hello")).toBe("'hello'");
  });

  test("escapes embedded single quotes safely", () => {
    expect(shellEscape("it's")).toBe(`'it'\\''s'`);
  });
});

describe("renderCommand", () => {
  test("substitutes {{input}} and {{locale}}", () => {
    const tc: TestCase = { id: "c1", input: "hi there" };
    const out = renderCommand("echo {{locale}}: {{input}}", tc, "ur");
    expect(out).toBe("echo 'ur': 'hi there'");
  });
});

describe("commandModel (real shell execution)", () => {
  test("runs a command and captures stdout", async () => {
    const tc: TestCase = { id: "c1", input: "world" };
    const out = await commandModel(tc, "en", {
      backend: "command",
      command: "echo answer-for {{locale}} {{input}}",
    });
    expect(out.text).toBe("answer-for en world");
  });

  test("handles input with shell-special characters without injection", async () => {
    const tc: TestCase = { id: "c1", input: "$(touch /tmp/pe_should_not_exist); echo safe" };
    const out = await commandModel(tc, "en", {
      backend: "command",
      command: "echo {{input}}",
    });
    // The command substitution must be treated as literal text, not executed.
    expect(out.text).toContain("$(touch");
    expect(await Bun.file("/tmp/pe_should_not_exist").exists()).toBe(false);
  });

  test("throws a clear error on non-zero exit", async () => {
    const tc: TestCase = { id: "c1", input: "x" };
    await expect(
      commandModel(tc, "en", { backend: "command", command: "exit 3" }),
    ).rejects.toThrow(/exit 3/);
  });
});

describe("backend registry", () => {
  test("resolves mock model and judge", () => {
    expect(typeof getModelBackend("mock")).toBe("function");
    expect(typeof getJudgeBackend("mock")).toBe("function");
  });

  test("throws on unsupported judge backend (command judge not allowed)", () => {
    expect(() => getJudgeBackend("command" as never)).toThrow();
  });
});

describe("judge prompt building", () => {
  test("reference-based prompt mentions the reference and gold matching", () => {
    const tc: TestCase = { id: "c1", input: "x", reference: "gold answer" };
    const { system, user } = buildJudgePrompt(tc, "ur", { text: "ans" });
    expect(system).toContain("gold reference");
    expect(user).toContain("REFERENCE:");
    expect(user).toContain("gold answer");
  });

  test("reference-less prompt says so and asks for confidence", () => {
    const tc: TestCase = { id: "c1", input: "x" };
    const { system, user } = buildJudgePrompt(tc, "ur", { text: "ans" });
    expect(system).toContain("reference-less");
    expect(system).toContain("confidence");
    expect(user).not.toContain("REFERENCE:");
  });

  test("includes an assertion when present", () => {
    const tc: TestCase = { id: "c1", input: "x", assertion: "must mention mass" };
    const { user } = buildJudgePrompt(tc, "en", { text: "ans" });
    expect(user).toContain("ASSERTION");
    expect(user).toContain("must mention mass");
  });
});

describe("parseJudgeJson", () => {
  test("parses clean JSON", () => {
    const v = parseJudgeJson('{"score":0.8,"confidence":0.7,"rationale":"good"}');
    expect(v.score).toBe(0.8);
    expect(v.confidence).toBe(0.7);
    expect(v.rationale).toBe("good");
  });

  test("tolerates markdown code fences", () => {
    const v = parseJudgeJson('```json\n{"score":0.5,"confidence":0.6,"rationale":"ok"}\n```');
    expect(v.score).toBe(0.5);
    expect(v.confidence).toBe(0.6);
  });

  test("unparseable judge output becomes zero-confidence (so it goes needs-human)", () => {
    const v = parseJudgeJson("the answer is pretty good I think");
    expect(v.confidence).toBe(0);
    expect(v.rationale).toContain("unparseable");
  });
});
