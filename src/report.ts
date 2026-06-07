/**
 * Report rendering. Two formats:
 *  - text: a human-readable summary for the terminal
 *  - json: the full EvalReport for machine consumption / CI
 *
 * The text renderer is deliberately honest: it shows trusted counts, separates
 * needs-human cells from scored ones, and never prints a single overall number
 * that would hide a low-resource-language regression.
 */

import type { EvalReport } from "./types";

function pct(n: number): string {
  return (n * 100).toFixed(1) + "%";
}

function bar(score: number, width = 20): string {
  const filled = Math.round(score * width);
  return "#".repeat(filled) + "-".repeat(width - filled);
}

/** Render the full report as plain text. */
export function renderText(report: EvalReport): string {
  const lines: string[] = [];
  lines.push("polyglot-eval report");
  lines.push("=".repeat(60));
  lines.push(
    `baseline=${report.baseline}  threshold=${report.threshold}  confidence-floor=${report.confidenceFloor}`,
  );
  lines.push("");

  lines.push("Per-locale quality (trusted mean; needs-human excluded)");
  lines.push("-".repeat(60));
  for (const s of report.localeSummaries) {
    const flag = report.regressions.find((r) => r.locale === s.locale);
    const marker = flag ? "  <-- REGRESSION" : "";
    const meanCell =
      s.trustedCount === 0 ? "   n/a" : pct(s.meanScore).padStart(6);
    lines.push(
      `${s.locale.padEnd(4)} ${bar(s.trustedCount === 0 ? 0 : s.meanScore)} ${meanCell}` +
        `  trusted=${s.trustedCount}/${s.totalCount}` +
        (s.needsHumanCount > 0 ? `  needs-human=${s.needsHumanCount}` : "") +
        marker,
    );
  }
  lines.push("");

  if (report.regressions.length > 0) {
    lines.push(`REGRESSIONS (${report.regressions.length})`);
    lines.push("-".repeat(60));
    for (const r of report.regressions) {
      lines.push(
        `${r.locale}: ${pct(r.localeMean)} vs ${r.baselineLocale} ${pct(r.baselineMean)} ` +
          `(drop ${pct(r.drop)} > threshold ${pct(r.threshold)})`,
      );
    }
    lines.push("");
  } else {
    lines.push("No regressions detected above threshold.");
    lines.push("");
  }

  if (report.needsHuman.length > 0) {
    lines.push(`NEEDS HUMAN REVIEW (${report.needsHuman.length})`);
    lines.push("low judge confidence -> score NOT trusted");
    lines.push("-".repeat(60));
    for (const c of report.needsHuman) {
      lines.push(
        `${c.caseId} [${c.locale}]  raw-score=${pct(c.score)}  confidence=${pct(c.confidence)}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Render the full report as pretty JSON. */
export function renderJson(report: EvalReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Process exit semantics for CI: non-zero when there is at least one regression.
 * Needs-human cells alone do NOT fail the run (they are an honest "we don't
 * know", not a regression).
 */
export function exitCodeFor(report: EvalReport): number {
  return report.regressions.length > 0 ? 1 : 0;
}
