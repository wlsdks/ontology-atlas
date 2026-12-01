/** The probe's readings and the owner's verdicts, as the plain text "Copy results" puts on the clipboard. */

export type Verdict = 'pass' | 'fail' | null;

export type CheckResult = { title: string; verdict: Verdict; note: string };

export type WidthReading = { label: string; expected: number; actual: number; informational: boolean };

export type JsHeapReading = { usedMb: number; totalMb: number; limitMb: number };

export type MemoryReading = {
  mode: string;
  seconds: number;
  jsHeap: JsHeapReading | null;
  domNodes: number;
  terminals: number;
  webContentMemory: string;
};

export type ProbeResults = {
  userAgent: string;
  checks: readonly CheckResult[];
  widths: readonly WidthReading[];
  baselineWebContentMemory: string;
  memory: readonly MemoryReading[];
};

function verdictWord(verdict: Verdict): string {
  if (verdict === 'pass') return 'PASS';
  if (verdict === 'fail') return 'FAIL';
  return 'not judged';
}

export function resultsText(results: ProbeResults, now: Date): string {
  const lines = ['Atlas terminal typing probe', `Date: ${now.toISOString()}`, `User agent: ${results.userAgent}`, '', 'Checks:'];
  results.checks.forEach((check, index) => {
    lines.push(`${index + 1}. ${check.title}: ${verdictWord(check.verdict)}${check.note.trim() ? ` - ${check.note.trim()}` : ''}`);
  });
  lines.push('', 'Column readings (expected / actual):');
  if (results.widths.length === 0) lines.push('  not run');
  for (const width of results.widths) {
    const mark = width.informational ? 'informational' : width.expected === width.actual ? 'match' : 'MISMATCH';
    lines.push(`  ${width.label}: ${width.expected} / ${width.actual} (${mark})`);
  }
  lines.push('', 'Memory:', `  Before the runs, WebContent: ${results.baselineWebContentMemory.trim() || 'not entered'}`);
  if (results.memory.length === 0) lines.push('  not run');
  for (const reading of results.memory) {
    const heap = reading.jsHeap
      ? `JS heap used ${reading.jsHeap.usedMb} MB, total ${reading.jsHeap.totalMb} MB, limit ${reading.jsHeap.limitMb} MB`
      : 'performance.memory not available';
    lines.push(
      `  ${reading.mode}: WebContent ${reading.webContentMemory.trim() || 'not entered'}; ${heap}; `
        + `${reading.terminals} terminal(s) alive, ${reading.domNodes} DOM nodes in the stage; ${reading.seconds} s`,
    );
  }
  return lines.join('\n');
}
