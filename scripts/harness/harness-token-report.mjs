#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { formatByPr, loadTrees, mergedPrs, mergedRange, reportByPr } from './harness-token-prs.mjs';

const DEFAULT_DAYS = 14;
const COMPACTION_SLACK = 1.1;
/** Dollars per million tokens, input then output, on 2026-12-22 (platform.claude.com pricing). */
const PRICES = { opus: [4, 20], sonnet: [2, 10] };
const CACHE_READ = 0.05;
const CACHE_WRITE = { fiveMinutes: 1.25, oneHour: 2 };

function dollars(family, usage) {
  const [input, output] = PRICES[family] ?? [NaN, NaN];
  const oneHour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const fiveMinutes = (usage.cache_creation_input_tokens ?? 0) - oneHour;
  const read = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) * CACHE_READ
    + fiveMinutes * CACHE_WRITE.fiveMinutes + oneHour * CACHE_WRITE.oneHour;
  const written = usage.output_tokens ?? 0;
  // Claude Code logs a message of its own, such as an interruption, as model <synthetic> with no tokens.
  return read + written === 0 ? 0 : (read * input + written * output) / 1e6;
}
const OPTIONS = new Set(['since', 'by-pr', 'merged', 'match', 'prs', 'projects', 'json']);

export async function summarizeTurns(lines) {
  const responses = new Map();
  const summary = { turns: 0, context: 0, cacheRead: 0, cacheWrite: 0, output: 0, maxContext: 0, startContext: 0, model: null, cost: 0, leadMessages: 0 };
  for await (const line of lines) {
    if (!line.includes('"usage"') && !line.includes('"coordinator"')) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry.type === 'user' && entry.origin?.kind === 'coordinator') summary.leadMessages += 1;
    if (entry.type !== 'assistant' || !entry.message?.usage) continue;
    const { id, usage, model } = entry.message;
    const previous = responses.get(id);
    if (!previous || (usage.output_tokens ?? 0) >= (previous.usage.output_tokens ?? 0)) responses.set(id, { usage, model });
  }
  for (const { usage, model } of responses.values()) {
    const family = /opus|sonnet|haiku|fable/.exec(model ?? '')?.[0] ?? null;
    summary.model ??= family;
    summary.cost += dollars(family, usage);
    const context = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    if (summary.turns === 0) summary.startContext = context;
    summary.turns += 1;
    summary.context += context;
    summary.cacheRead += usage.cache_read_input_tokens ?? 0;
    summary.cacheWrite += usage.cache_creation_input_tokens ?? 0;
    summary.output += usage.output_tokens ?? 0;
    summary.maxContext = Math.max(summary.maxContext, context);
  }
  return summary;
}

export function readBudget(root) {
  const settings = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8'));
  const caps = {};
  const agentsDir = join(root, '.claude/agents');
  for (const name of readdirSync(agentsDir).filter((file) => file.endsWith('.md'))) {
    const turns = /^maxTurns:\s*(\d+)\s*$/m.exec(readFileSync(join(agentsDir, name), 'utf8'))?.[1];
    if (turns) caps[name.slice(0, -3)] = Number(turns);
  }
  return { window: settings.autoCompactWindow ?? null, caps };
}

function transcriptFiles(projectsDir, match, sinceMs) {
  const files = [];
  const recent = (path) => statSync(path).mtimeMs >= sinceMs;
  for (const project of readdirSync(projectsDir).filter((name) => name.includes(match))) {
    const projectDir = join(projectsDir, project);
    for (const entry of readdirSync(projectDir, { withFileTypes: true })) {
      const path = join(projectDir, entry.name);
      if (entry.isFile() && entry.name.endsWith('.jsonl') && recent(path)) {
        files.push({ path, kind: 'lead', type: 'lead', session: entry.name.slice(0, -'.jsonl'.length), description: '' });
      }
      const subagents = join(path, 'subagents');
      if (!entry.isDirectory() || !existsSync(subagents)) continue;
      for (const name of readdirSync(subagents).filter((file) => file.endsWith('.jsonl'))) {
        const file = join(subagents, name);
        if (!recent(file)) continue;
        const metaPath = file.replace(/\.jsonl$/, '.meta.json');
        const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {};
        files.push({ path: file, kind: 'subagent', type: meta.agentType ?? 'subagent', session: entry.name, description: meta.description ?? '' });
      }
    }
  }
  return files;
}

// An agent-teams teammate is its own top-level session, so its transcript sits beside the lead's
// rather than under `subagents/`. Its entries carry `teamName`, which for a team the lead started
// unnamed is `session-` and the lead's session id prefix; its first line names the agent type.
async function* noteIdentity(lines, identity) {
  for await (const line of lines) {
    if (identity.team === null && line.includes('"teamName"')) {
      try { identity.team = JSON.parse(line).teamName ?? null; } catch { /* a torn line names nothing */ }
    }
    if (identity.agent === null && line.includes('"agent-setting"')) {
      try { identity.agent = JSON.parse(line).agentSetting ?? null; } catch { /* a torn line names nothing */ }
    }
    yield line;
  }
}

function attachTeammates(runs) {
  const leads = runs.filter((run) => run.kind === 'lead');
  for (const run of runs.filter((candidate) => candidate.kind === 'teammate')) {
    const prefix = /^session-([0-9a-f-]+)$/.exec(run.team)?.[1];
    run.session = (prefix && leads.find((lead) => lead.session.startsWith(prefix))?.session) ?? prefix ?? null;
  }
  return runs;
}

export async function collectRuns({ projectsDir, match, sinceMs }) {
  const runs = [];
  for (const file of transcriptFiles(projectsDir, match, sinceMs)) {
    const identity = { team: null, agent: null };
    const lines = createInterface({ input: createReadStream(file.path), crlfDelay: Infinity });
    const summary = await summarizeTurns(noteIdentity(lines, identity));
    if (!summary.turns) continue;
    const teammate = file.kind === 'lead' && identity.team !== null
      ? { kind: 'teammate', type: `teammate:${identity.agent ?? 'agent'}`, team: identity.team }
      : {};
    runs.push({ ...file, ...summary, ...teammate });
  }
  return attachTeammates(runs);
}

const compact = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : `${n}`);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

export function formatReport(runs, budget) {
  if (!runs.length) return ['[harness:tokens] no transcripts in range'];
  const total = runs.reduce((sum, run) => sum + run.context, 0);
  const byType = Map.groupBy(runs, (run) => run.type);
  const rows = [...byType].map(([type, group]) => {
    const turns = group.reduce((sum, run) => sum + run.turns, 0);
    const context = group.reduce((sum, run) => sum + run.context, 0);
    return {
      type, runs: group.length, turns, context,
      p50: median(group.map((run) => run.turns)), max: Math.max(...group.map((run) => run.turns)),
      perTurn: Math.round(context / turns), start: median(group.map((run) => run.startContext)),
      output: group.reduce((sum, run) => sum + run.output, 0),
    };
  }).sort((a, b) => b.context - a.context);
  const lines = [
    `[harness:tokens] ${runs.length} runs, ${compact(total)} context tokens processed, ${compact(runs.reduce((sum, run) => sum + run.output, 0))} output`,
    'type                     runs  turns p50/max   ctx/turn   start   processed  share  output',
    ...rows.map((row) => [
      row.type.padEnd(23), String(row.runs).padStart(5), `${row.p50}/${row.max}`.padStart(13),
      compact(row.perTurn).padStart(10), compact(row.start).padStart(7), compact(row.context).padStart(11),
      `${((100 * row.context) / total).toFixed(1)}%`.padStart(6), compact(row.output).padStart(7),
    ].join(' ')),
  ];
  const overWindow = budget.window ? runs.filter((run) => run.maxContext > budget.window * COMPACTION_SLACK) : [];
  const overCap = runs.filter((run) => budget.caps[run.type] && run.turns > budget.caps[run.type]);
  lines.push(`window ${budget.window ? compact(budget.window) : 'unset'}: ${overWindow.length} runs grew past it` + (overWindow.length ? ` (largest ${compact(Math.max(...overWindow.map((run) => run.maxContext)))})` : ''));
  lines.push(`turn caps: ${overCap.length} runs over their type's maxTurns`);
  const teammates = runs.filter((run) => run.kind === 'teammate');
  if (teammates.length) {
    const sessions = new Set(teammates.map((run) => run.session));
    const context = teammates.reduce((sum, run) => sum + run.context, 0);
    lines.push(`agent teams: ${teammates.length} teammates under ${sessions.size} lead sessions, ${compact(context)} processed (${((100 * context) / total).toFixed(1)}%)`);
  }
  for (const [model, group] of Map.groupBy(runs.filter((run) => run.type === 'implementer' && run.model), (run) => run.model)) {
    const messages = group.reduce((sum, run) => sum + run.leadMessages, 0) / group.length;
    const cost = group.reduce((sum, run) => sum + run.cost, 0);
    const price = Number.isNaN(cost) ? 'no price here' : `$${median(group.map((run) => run.cost)).toFixed(2)} at the median, $${cost.toFixed(0)} in all`;
    lines.push(`implementer on ${model}: ${group.length} runs, ${price}, ${messages.toFixed(1)} messages from the lead a run after the brief`);
  }
  lines.push('costliest runs:');
  for (const run of [...runs].sort((a, b) => b.context - a.context).slice(0, 5)) {
    const lead = run.kind === 'teammate' && run.session ? ` of ${run.session.slice(0, 8)}` : '';
    lines.push(`  ${compact(run.context).padStart(7)}  ${run.type}${lead} ${run.turns} turns, peak ${compact(run.maxContext)}${run.description ? ` — ${run.description}` : ''}`);
  }
  return lines;
}

function repositoryName(root) {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim();
  return basename(dirname(common));
}

async function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const unknown = argv.filter((arg) => arg.startsWith('--') && arg !== '--' && !OPTIONS.has(arg.slice(2).split('=')[0]));
  if (unknown.length) throw new Error(`unknown option ${unknown.join(', ')}; it takes ${[...OPTIONS].map((name) => `--${name}`).join(', ')}`);
  const option = (name) => argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
  const projectsDir = option('projects') ?? join(homedir(), '.claude/projects');
  if (argv.includes('--by-pr')) {
    const merged = option('merged') ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const { from, to } = mergedRange(merged);
    const trees = await loadTrees({ projectsDir, match: option('match') ?? repositoryName(root), from, to });
    const report = reportByPr({ trees, prs: mergedPrs({ merged, file: option('prs'), cwd: root }), from, to, merged });
    console.log(argv.includes('--json') ? JSON.stringify(report, null, 2) : formatByPr(report).join('\n'));
    return;
  }
  const since = option('since') ? Date.parse(option('since')) : Date.now() - DEFAULT_DAYS * 86_400_000;
  if (Number.isNaN(since)) throw new Error('--since takes a date such as 2026-10-01');
  const runs = await collectRuns({
    projectsDir,
    match: option('match') ?? repositoryName(root),
    sinceMs: since,
  });
  if (argv.includes('--json')) console.log(JSON.stringify(runs.map(({ path: _path, ...run }) => run), null, 2));
  else console.log(formatReport(runs, readBudget(root)).join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`[harness:tokens] ${error.message}`);
    process.exitCode = 1;
  });
}
