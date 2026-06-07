/**
 * Shell-command backend for the model under test.
 *
 * The user gives a command template in evalset.yaml with {{input}} and
 * {{locale}} placeholders. We substitute, run it via the shell, and treat
 * stdout as the model output. This makes ANY CLI / script an evaluable model.
 */

import type { ModelConfig, ModelOutput, TestCase } from "../types";

/** Substitute {{input}} and {{locale}} into a command template. */
export function renderCommand(
  template: string,
  testCase: TestCase,
  locale: string,
): string {
  return template
    .replaceAll("{{input}}", shellEscape(testCase.input))
    .replaceAll("{{locale}}", shellEscape(locale));
}

/**
 * Minimal POSIX single-quote escaping. Wrapping in single quotes and escaping
 * embedded single quotes is the safe way to pass arbitrary text to a shell.
 */
export function shellEscape(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export async function commandModel(
  testCase: TestCase,
  locale: string,
  config: ModelConfig,
): Promise<ModelOutput> {
  if (!config.command) {
    throw new Error(
      `model.backend is "command" but model.command is not set in evalset.yaml`,
    );
  }
  const cmd = renderCommand(config.command, testCase, locale);
  const proc = Bun.spawn(["sh", "-c", cmd], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(
      `model command failed (exit ${exitCode}) for case ${testCase.id} [${locale}]: ${stderr.trim()}`,
    );
  }
  return { text: stdout.trim() };
}
