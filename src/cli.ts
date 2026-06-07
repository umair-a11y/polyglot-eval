#!/usr/bin/env bun
/**
 * polyglot-eval CLI.
 *
 * Usage:
 *   polyglot-eval run [evalset.yaml] [--json] [--out FILE] [--quiet]
 *   polyglot-eval --help
 *   polyglot-eval --version
 *
 * Text in, text out, JSON supported (Article II). The run subcommand loads an
 * evalset, runs it end to end, prints a report, and exits non-zero if any
 * regression was detected (CI-friendly).
 */

import { loadEvalSet } from "./config";
import { runEval } from "./runner";
import { renderText, renderJson, exitCodeFor } from "./report";

const VERSION = "0.1.0";

const HELP = `polyglot-eval ${VERSION}
Multilingual LLM eval suite that flags quality regressions in low-resource languages.

USAGE
  polyglot-eval run [evalset.yaml] [options]

ARGS
  evalset.yaml          Path to the eval config (default: ./evalset.yaml)

OPTIONS
  --json                Emit the full report as JSON instead of text
  --out FILE            Write the report to FILE instead of stdout
  --quiet               Suppress per-cell progress on stderr
  -h, --help            Show this help
  -v, --version         Show version

EXIT CODES
  0   no regressions detected
  1   at least one regression detected
  2   usage / config error

Set OPENAI_API_KEY or ANTHROPIC_API_KEY to use real backends; the mock
backends need no keys and run fully offline.`;

interface ParsedArgs {
  command?: string;
  evalsetPath: string;
  json: boolean;
  out?: string;
  quiet: boolean;
  help: boolean;
  version: boolean;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const args: ParsedArgs = {
    evalsetPath: "evalset.yaml",
    json: false,
    quiet: false,
    help: false,
    version: false,
  };
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "-h":
      case "--help":
        args.help = true;
        break;
      case "-v":
      case "--version":
        args.version = true;
        break;
      case "--json":
        args.json = true;
        break;
      case "--quiet":
        args.quiet = true;
        break;
      case "--out":
        args.out = argv[++i];
        break;
      default:
        positionals.push(a);
    }
  }
  if (positionals.length > 0) args.command = positionals[0];
  if (positionals.length > 1) args.evalsetPath = positionals[1];
  return args;
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);

  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (args.version) {
    console.log(VERSION);
    return 0;
  }
  if (args.command !== "run") {
    console.error(args.command ? `unknown command: ${args.command}` : "no command given");
    console.error(HELP);
    return 2;
  }

  let report;
  try {
    const set = await loadEvalSet(args.evalsetPath);
    report = await runEval(set, {
      onProgress: args.quiet
        ? undefined
        : (done, total, cell) => {
            process.stderr.write(
              `\r[${done}/${total}] ${cell.caseId} [${cell.locale}]      `,
            );
            if (done === total) process.stderr.write("\n");
          },
    });
  } catch (err) {
    console.error(`error: ${(err as Error).message}`);
    return 2;
  }

  const out = args.json ? renderJson(report) : renderText(report);
  if (args.out) {
    await Bun.write(args.out, out + "\n");
    if (!args.quiet) console.error(`wrote report to ${args.out}`);
  } else {
    console.log(out);
  }

  return exitCodeFor(report);
}

// Run only when invoked directly (not when imported by tests).
if (import.meta.main) {
  main(Bun.argv.slice(2)).then((code) => process.exit(code));
}
