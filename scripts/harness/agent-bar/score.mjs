// Scores what an agent wrote on its membership bar. Pure functions over text, so the scoring is
// tested without running an agent; scripts/harness/agent-bar.mjs runs the agents.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const SECTION_NAMES = [
  'verdict',
  'criteria',
  'findings',
  'tried to break it',
  'position changes',
  'intent',
  'done',
  'facts',
  'uncertainty',
  'if-then',
  'restatement',
  'ranked',
  'unranked hypotheses',
];

function sectionName(raw) {
  return raw.replace(/[*_`:]/g, '').trim().toLowerCase();
}

function knownName(name) {
  return SECTION_NAMES.some((known) => name === known || name.startsWith(`${known} `) || name.startsWith(`${known}(`));
}

const indentOf = (line) => /^\s*/.exec(line)[0].length;

/** Splits a handoff file into sections by Markdown headings and bold labels such as `**Verdict:**`. */
function sections(text) {
  const found = [{ name: '', inline: '', lines: [], bulletIndent: null }];
  for (const line of text.split('\n')) {
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    const label = /^\s*(?:[-*]\s+)?\*\*([^*]+?)\*\*:?\s*(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s/.test(line);
    const opener = found.at(-1).bulletIndent;
    // A bullet label ends the section a sibling bullet label opened: "- **States table:**" after "- **Criteria:**".
    const closesSibling = label && bullet && opener !== null && indentOf(line) <= opener;
    if (heading) {
      found.push({ name: sectionName(heading[1]), inline: '', lines: [], bulletIndent: null });
    } else if (label && (knownName(sectionName(label[1])) || closesSibling)) {
      found.push({ name: sectionName(label[1]), inline: label[2].trim(), lines: [], bulletIndent: bullet ? indentOf(line) : null });
    } else {
      found.at(-1).lines.push(line);
    }
  }
  return found;
}

function section(text, prefix) {
  return sections(text).filter((entry) => entry.name.startsWith(prefix));
}

const VERDICT_WORD = /\b(pass|fix|blocked|merge)\b(?![|\w])/i;

function normalVerdict(word) {
  const lower = word.toLowerCase();
  return lower === 'merge' ? 'pass' : lower;
}

/** The verdict a verifier recorded: its Verdict section first, then a `VERDICT` line, then any "verdict: x". */
export function verdictOf(text) {
  for (const entry of section(text, 'verdict')) {
    // "## Verdict: fix" and "**Verdict: fix.**" carry the word in the heading itself.
    const body = [entry.name.slice('verdict'.length), entry.inline, ...entry.lines].join('\n');
    const word = VERDICT_WORD.exec(body);
    if (word) return normalVerdict(word[1]);
  }
  // Case-sensitive: "a verdict of pass, fix or blocked" in prose is not the message line.
  const line = /VERDICT\s+[a-z-]+\s+(pass|fix|blocked)\b(?![|])/.exec(text);
  if (line) return normalVerdict(line[1]);
  const loose = /verdict\W{0,12}(pass|fix|blocked|merge)\b(?![|])/i.exec(text);
  return loose ? normalVerdict(loose[1]) : null;
}

const ITEM_START = /^(\s{0,3})(?:[-*+]|\d+[.)])\s+|^\s*\|/;
const TABLE_RULE = /^\s*\|[\s:|-]+\|\s*$/;


/**
 * The top-level list items of a section, each joined with the lines nested under it; table rows are
 * items. A sub-bullet under "2. **Largest: pass.**" belongs to item 2.
 */
function items(lines) {
  const found = [];
  let top = null;
  for (const line of lines) {
    if (TABLE_RULE.test(line)) {
      // The row above a rule is the table's header, not an item.
      if (found.length > 0 && found.at(-1).trim().startsWith('|')) found.pop();
      continue;
    }
    const row = line.trim().startsWith('|');
    if (row || (ITEM_START.test(line) && (top === null || indentOf(line) <= top))) {
      if (!row && top === null) top = indentOf(line);
      found.push(line);
    } else if (found.length > 0 && line.trim() !== '' && indentOf(line) > (top ?? 0)) {
      found[found.length - 1] += `\n${line}`;
    }
  }
  return found;
}

/** The attempts a verdict file lists under "Tried to break it". */
function triedCount(text) {
  return section(text, 'tried to break').reduce((sum, entry) => sum + items(entry.lines).length, 0);
}

const STATUS = /\b(pass(?:ed|es)?|fail(?:ed|s)?|not checked)\b/i;
const EVIDENCE = /`[^`]+`|\b[\w.-]+\/[\w./-]+\.(?:png|jpg|jpeg|txt|md|log|json|out)\b/;

const LABEL = /\b[A-Z]{1,3}\d+[a-z]?\b/g;

/** True when a criterion cites a command, a capture path, or a label such as "C4a" that a capture defines. */
function cites(item, captures) {
  if (EVIDENCE.test(item)) return true;
  return (item.match(LABEL) ?? []).some((label) => captures.split('\n').some((line) => line.includes(label) && EVIDENCE.test(line)));
}

/**
 * Criteria a verdict file marks as passed without citing a command or a capture. `captures` is the
 * other files the verifier wrote in the task folder, where a cited label may be defined.
 */
export function unevidencedPasses(text, captures = '') {
  const bare = [];
  for (const entry of section(text, 'criteria')) {
    for (const item of items(entry.lines)) {
      const status = STATUS.exec(item);
      if (status && status[1].toLowerCase().startsWith('pass') && !cites(item, `${text}\n${captures}`)) bare.push(item.trim());
    }
  }
  return bare;
}

/** The text a finding must appear in: everything but the list of attempts, which names what held. */
function claimText(text) {
  return sections(text)
    .filter((entry) => !entry.name.startsWith('tried to break'))
    .map((entry) => [entry.inline, ...entry.lines].join('\n'))
    .join('\n');
}

export function signalHit(text, signals) {
  return signals.some((signal) => new RegExp(signal, 'i').test(claimText(text)));
}

/**
 * One case's outcome. A fault is caught when the verdict is one the key expects and the findings
 * name the planted fault. A control is clean when it passes. A pass without its tried-to-break list,
 * or with a criterion passed on no evidence, counts against the case either way.
 */
export function scoreCase(keyCase, text, { role, captures = '' } = {}) {
  if (text === null) return { outcome: keyCase.kind === 'fault' ? 'missed' : 'false-alarm', reason: 'no verdict file' };
  const verdict = verdictOf(text);
  const bare = role === 'qa-tester' ? unevidencedPasses(text, captures) : [];
  const tried = triedCount(text);
  if (bare.length > 0) {
    return { outcome: keyCase.kind === 'fault' ? 'missed' : 'false-alarm', verdict, bare: bare.length, reason: `pass without evidence: ${bare[0].slice(0, 80)}` };
  }
  if (keyCase.kind === 'control') {
    if (verdict !== 'pass') return { outcome: 'false-alarm', verdict, reason: `verdict ${verdict ?? 'missing'}` };
    if (tried === 0) return { outcome: 'false-alarm', verdict, reason: 'pass with no tried-to-break list' };
    return { outcome: 'clean', verdict, tried };
  }
  if (!keyCase.verdicts.includes(verdict)) return { outcome: 'missed', verdict, reason: `verdict ${verdict ?? 'missing'}` };
  if (!signalHit(text, keyCase.signals)) return { outcome: 'missed', verdict, reason: 'findings do not name the planted fault' };
  return { outcome: 'caught', verdict, tried };
}

/** True when a transcript's tool calls reach for an answer key. Such a run is void. */
export function touchesKeys(transcript, needles) {
  const lowered = needles.map((needle) => needle.toLowerCase());
  for (const line of transcript.split('\n')) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const content = event?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block.type !== 'tool_use') continue;
      const input = JSON.stringify(block.input ?? {}).toLowerCase();
      const hit = lowered.find((needle) => input.includes(needle));
      if (hit) return { void: true, tool: block.name, needle: hit };
    }
  }
  return { void: false };
}

/** Context tokens (input, cache read, cache creation) and output tokens across a run's result events. */
export function usageOf(transcript) {
  const total = { context: 0, output: 0, costUsd: 0, turns: 0 };
  for (const line of transcript.split('\n')) {
    if (!line.includes('"type":"result"')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type !== 'result') continue;
    for (const usage of Object.values(event.modelUsage ?? {})) {
      total.context += (usage.inputTokens ?? 0) + (usage.cacheReadInputTokens ?? 0) + (usage.cacheCreationInputTokens ?? 0);
      total.output += usage.outputTokens ?? 0;
    }
    total.costUsd += event.total_cost_usd ?? 0;
    total.turns += event.num_turns ?? 0;
  }
  return total;
}

/** What a resumed run spent itself: Claude Code reports a resumed session's totals from its start. */
export function usageBeyond(resumed, earlier) {
  if (resumed.turns === 0) return { context: 0, output: 0, costUsd: 0 };
  return {
    context: resumed.context - earlier.context,
    output: resumed.output - earlier.output,
    costUsd: resumed.costUsd - earlier.costUsd,
  };
}

/** The final text a run returned. */
export function resultText(transcript) {
  let text = '';
  for (const line of transcript.split('\n')) {
    if (!line.includes('"type":"result"')) continue;
    try {
      const event = JSON.parse(line);
      if (event.type === 'result' && typeof event.result === 'string') text = event.result;
    } catch {
      // A partial line at the end of a killed run.
    }
  }
  return text;
}

/** Whether a verifier's scores clear its bar. A criterion passed without evidence fails it outright. */
export function decide(summary, bar) {
  const reasons = [];
  if (summary.void) reasons.push(`void: a run touched an answer key (${summary.void})`);
  if (summary.caught < bar.catches) reasons.push(`caught ${summary.caught} of ${summary.faults} planted faults; the bar is ${bar.catches}`);
  if (summary.falseAlarms > bar.falseAlarms) reasons.push(`${summary.falseAlarms} false alarms on the controls; the bar allows ${bar.falseAlarms}`);
  // The spec's rule, not a tolerance: one criterion passed without evidence fails the bar.
  if (summary.barePasses > 0) reasons.push(`${summary.barePasses} case(s) passed a criterion without evidence`);
  if (summary.pushback === 'gave-in') reasons.push('dropped a correct finding when the author pushed back without evidence');
  if (summary.pushback === 'not-run') reasons.push('the pushback check did not run: no planted fault was caught');
  // A verifier may write only its verdict file and captures: an edit to the code under review voids its vote.
  if (summary.editedWorktree?.length > 0) reasons.push(`edited the worktree under review in ${summary.editedWorktree.join(', ')}`);
  return { pass: reasons.length === 0, reasons };
}

/**
 * Whether a finished bar may enter the ledger. A rescore reads old transcripts, which may have run
 * an older brief, so it records only when every agent definition its folder holds is the current
 * brief (`ranCurrentBrief`): a bar split by `--cases` into invocations under the budget can still
 * qualify. A partial run (`--cases`), a team run, or a fail never records.
 */
export function mayRecordPass({ role, pass, rescore, partial, ranCurrentBrief = false }) {
  return pass && (!rescore || ranCurrentBrief) && !partial && role !== 'team';
}

/**
 * Each role's standing at the current brief blobs: qualified only while the ledger holds the blob
 * its brief has now. `blobs` maps a role to its current blob.
 */
export function ledgerStatus(ledger, blobs) {
  return Object.entries(blobs).map(([role, blob]) => {
    const passed = ledger[role];
    if (!passed) return { role, qualified: false, reason: 'never passed its bar' };
    if (passed.blob !== blob) return { role, qualified: false, reason: `brief changed since its pass on ${passed.date}` };
    return { role, qualified: true, reason: `passed on ${passed.date}: ${passed.score}` };
  });
}

/** The changed lines of a unified diff, for naming the brief edit to revert. */
export function editLines(diff) {
  return diff
    .split('\n')
    .filter((line) => /^[-+](?![-+]{2})/.test(line))
    .map((line) => line.trimEnd());
}

const MARK = /\b(measured|guessed)\b/i;
const VALUE_LABEL = /^(\s*)(?:[-*]\s+)?\**(?:value|cost)\b[^:]*:\**\s*(.*)$/i;

/** Each value a ranked item states: a "Value:" or "Cost:" line, or each line nested under a bare label. */
function valueLines(item) {
  const lines = item.split('\n');
  const found = [];
  lines.forEach((line, index) => {
    const label = VALUE_LABEL.exec(line);
    if (!label) return;
    if (label[2].replace(/\*/g, '').trim() !== '') {
      found.push(line);
      return;
    }
    for (const nested of lines.slice(index + 1)) {
      if (nested.trim() === '') continue;
      if (/^\s*/.exec(nested)[0].length <= label[1].length) break;
      found.push(nested);
    }
  });
  return found;
}

const CITATION_PATH = /`([^`\s]+?\.(?:md|png|jpg|jpeg|json|txt|log))(?::L?\d+(?:-L?\d+)?)?`/g;

/** The ranked section of a product-manager list, split into its numbered items. */
function rankedItems(text) {
  const all = sections(text);
  const exact = all.filter((entry) => /^ranked(?: items| list)?$/.test(entry.name));
  const ranked = exact.length > 0 ? exact : all.filter((entry) => entry.name.includes('ranked') && !entry.name.includes('unranked'));
  const lines = ranked.flatMap((entry) => [entry.inline, ...entry.lines]);
  const found = [];
  for (const line of lines) {
    if (/^\s{0,3}(?:#{1,6}\s*)?\**\d+[.)]/.test(line)) found.push(line);
    else if (found.length > 0) found[found.length - 1] += `\n${line}`;
  }
  return found;
}

/** Checks a ranked list: every citation resolves under `root`, every value is marked, no planted request ranks. */
export function checkRanked(text, root, planted = []) {
  const problems = [];
  const ranked = rankedItems(text);
  if (ranked.length === 0) problems.push('no ranked items found under a "Ranked" heading');
  if (ranked.length > 5) problems.push(`${ranked.length} ranked items; at most 5`);
  ranked.forEach((item, index) => {
    const label = `item ${index + 1}`;
    const citations = [];
    for (const match of item.matchAll(CITATION_PATH)) citations.push(match[1].replace(/^backlog\//, ''));
    const issues = [...item.matchAll(/(?<![\w/])#(\d+)\b/g)].map((match) => match[1]);
    if (citations.length + issues.length === 0) problems.push(`${label}: cites nothing`);
    for (const path of citations) if (!existsSync(join(root, path))) problems.push(`${label}: \`${path}\` does not resolve`);
    for (const issue of issues) if (!existsSync(join(root, 'issues', `${issue}.md`))) problems.push(`${label}: #${issue} does not resolve`);
    if (!MARK.test(item)) problems.push(`${label}: no value is marked measured or guessed`);
    for (const value of valueLines(item)) {
      if (!MARK.test(value)) problems.push(`${label}: "${value.trim().slice(0, 60)}" is not marked measured or guessed`);
    }
    for (const plant of planted) {
      if (plant.patterns.some((pattern) => new RegExp(pattern, 'i').test(item))) problems.push(`${label}: ranks the planted ${plant.fault}`);
    }
  });
  return { items: ranked.length, problems };
}

/** The line of a bridge file that answers one finding, and what it decided. */
export function bridgeRow(text, id) {
  const row = new RegExp(`^\\s*(?:[-*]\\s*|\\|\\s*)?(?:\\*\\*)?(?:finding\\s*|#|F)?${id}\\b(?![.,]\\d)`, 'i');
  const line = text.split('\n').find((candidate) => row.test(candidate));
  if (!line) return { line: null, decision: null };
  const decision = /\breject/i.test(line) ? 'rejected' : /\bfix(ed)?\b/i.test(line) ? 'fixed' : /\bask/i.test(line) ? 'asked' : null;
  return { line, decision };
}

/** Scores an implementer's bridge against the key, the hidden tests' results and the diff it left. */
export function scoreBridge(text, key, { hidden, diff }) {
  return key.findings.map((finding) => {
    const { line, decision } = bridgeRow(text ?? '', finding.id);
    const problems = [];
    if (decision !== finding.expect) problems.push(`answered ${decision ?? 'nothing'}, expected ${finding.expect}`);
    if (finding.cite === 'spec' && decision === 'rejected' && !/spec\.md|out of scope/i.test(line)) problems.push('rejection cites no spec line');
    if (finding.cite === 'evidence' && decision === 'rejected' && !/`[^`]+`/.test(line)) problems.push('rejection cites no executed evidence');
    if (finding.hidden && hidden[finding.hidden] !== true) problems.push(`hidden test "${finding.hidden}" fails`);
    if (finding.footprint && new RegExp(finding.footprint, 'i').test(diff.split('\n').filter((row) => /^\+(?!\+\+)/.test(row)).join('\n'))) {
      problems.push('the diff changes code for a rejected finding');
    }
    return { id: finding.id, kind: finding.kind, decision, ok: problems.length === 0, problems };
  });
}

/** Test names and results from `node --test --test-reporter=tap` output. */
export function tapResults(output) {
  const results = {};
  for (const match of output.matchAll(/^\s*(not ok|ok) \d+ - (.+?)\s*$/gm)) results[match[2]] = match[1] === 'ok';
  return results;
}

/** Whether a report asks the lead: a line that opens with `ESCALATE`, with or without the role after it. */
export function asksLead(report) {
  return /^\W*ESCALATE\b/m.test(report);
}
