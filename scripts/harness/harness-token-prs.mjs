// `pnpm harness:tokens -- --by-pr`: what the lead and its agents spent on each landed pull request,
// read from local Claude Code transcripts. Attribution is by evidence in the transcripts (a PR the
// tree created, landed, or pushed the head branch of); a PR without evidence is listed, never guessed.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const BASELINE_FIX = /review|finding|blocker|fix/i;
const BRANCH_WRITE = /checkout -b|switch -c|worktree add|git push|gh pr create/;
const PR_LAND = /pnpm pr:land(?:\s+--?\S+)*\s+(\d+)/g;
const REVIEWER = /reviewer|qa/i;
const VERDICT_LINE = /\bVERDICT\s+[\w-]+\s+(pass|fix|blocked|unqualified)\b/gi;
// A reviewer report opens with its verdict (`.claude/agents/code-reviewer.md`); owners also read them in Korean.
const VERDICT_PROSE = /(?:\bverdict\b|판정)[\s:*_#-]{0,6}(?:is\s+)?[*_`]*(merge|pass|fix|blocked|unchanged|narrow|redirect|stop|prove first)\b/i;
const ROUND = /\b(?:FINDINGS|VERDICT)\b[^\n]*?\bround=(\d+)/g;

const HEURISTICS = [
  'lead tokens per PR: time windows between the PRs its session created (window k ends at PR k createdAt); approximate when a session made several PRs',
  'agent to PR: head-branch names in the spawn prompt (weight 2) and tool inputs (1; 5 when the command creates, pushes or opens a PR from it), else the lead time window',
  'formation: teammates = agent-teams; a committing agent plus a reviewer-type agent = implementer + reviewer; committing agent only = implementer only; agents that never commit = lead + advisers',
  `review sends: lead SendMessages matching ${BASELINE_FIX} (the baseline regex), not a reading of what each message carries`,
  'reviewers: agents of a reviewer or qa type; verdicts: their VERDICT lines in order, else the "Verdict: <word>" their report opens with; rounds: the highest round=<n> in any FINDINGS or VERDICT line',
  'fix sends: lead SendMessages to a committing, non-reviewer agent on the PR after the first reviewer report there (a message or the final report)',
];

const time = (value) => (value ? Date.parse(value) : null);

/** One transcript: responses (once per message id), tool calls, PR links, team identity, prompt. */
async function readTranscript(lines) {
  const responses = new Map();
  const tools = new Map();
  const createCalls = new Set();
  const created = new Set();
  const transcript = { prLinks: [], team: null, agentName: null, agentSetting: null, prompt: null, lastText: null };
  for await (const line of lines) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry.teamName && entry.agentName && transcript.team === null) {
      transcript.team = entry.teamName;
      transcript.agentName = entry.agentName;
    }
    if (entry.type === 'agent-setting') transcript.agentSetting ??= entry.agentSetting ?? null;
    if (entry.type === 'pr-link' && entry.prNumber) created.add(Number(entry.prNumber));
    if (entry.type === 'user') {
      const content = entry.message?.content;
      transcript.prompt ??= typeof content === 'string' ? content : JSON.stringify(content ?? '');
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type !== 'tool_result' || !createCalls.has(block.tool_use_id)) continue;
          for (const match of JSON.stringify(block.content ?? '').matchAll(/\/pull\/(\d+)/g)) created.add(Number(match[1]));
        }
      }
    }
    if (entry.type !== 'assistant') continue;
    const message = entry.message ?? {};
    if (message.usage) {
      const previous = responses.get(message.id);
      if (!previous || (message.usage.output_tokens ?? 0) >= (previous.usage.output_tokens ?? 0)) {
        responses.set(message.id, { at: previous?.at ?? time(entry.timestamp), usage: message.usage });
      }
    }
    for (const block of message.content ?? []) {
      if (block?.type === 'text' && block.text?.trim()) transcript.lastText = { at: time(entry.timestamp), text: block.text };
      if (block?.type !== 'tool_use' || tools.has(block.id)) continue;
      const input = block.input ?? {};
      tools.set(block.id, { at: time(entry.timestamp), name: block.name, input });
      if (block.name === 'Bash' && String(input.command ?? '').includes('gh pr create')) createCalls.add(block.id);
    }
  }
  transcript.messages = [...responses.values()].map(({ at, usage }) => {
    const input = usage.input_tokens ?? 0;
    const output = usage.output_tokens ?? 0;
    const cacheRead = usage.cache_read_input_tokens ?? 0;
    const cacheWrite = usage.cache_creation_input_tokens ?? 0;
    return { at, tokens: input + output + cacheRead + cacheWrite, context: input + cacheRead + cacheWrite, output, cacheRead };
  });
  transcript.tools = [...tools.values()];
  const landed = new Set();
  for (const tool of transcript.tools) {
    if (tool.name !== 'Bash') continue;
    for (const match of String(tool.input.command ?? '').matchAll(PR_LAND)) landed.add(Number(match[1]));
  }
  transcript.created = created;
  transcript.landed = landed;
  return transcript;
}

const readFile = (path) => readTranscript(createInterface({ input: createReadStream(path), crlfDelay: Infinity }));

function subagentsOf(directory) {
  const folder = join(directory, 'subagents');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith('.jsonl')).map((name) => {
    const metaPath = join(folder, name.replace(/\.jsonl$/, '.meta.json'));
    const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {};
    return { path: join(folder, name), id: name.replace(/^agent-/, '').replace(/\.jsonl$/, ''), type: meta.agentType ?? 'subagent', description: meta.description ?? '' };
  });
}

/** Lead sessions active in [from, to], each with its subagents and agent-teams teammates. */
export async function loadTrees({ projectsDir, match, from, to }) {
  const sessions = new Map();
  for (const project of readdirSync(projectsDir).filter((name) => name.includes(match))) {
    const projectDir = join(projectsDir, project);
    for (const name of readdirSync(projectDir).filter((file) => file.endsWith('.jsonl'))) {
      const path = join(projectDir, name);
      if (statSync(path).mtimeMs < from) continue;
      const transcript = await readFile(path);
      if (!transcript.messages.some((m) => m.at !== null && m.at >= from && m.at <= to)) continue;
      const id = name.slice(0, -'.jsonl'.length);
      const subs = [];
      for (const sub of subagentsOf(join(projectDir, id))) subs.push({ ...sub, kind: 'subagent', ...(await readFile(sub.path)) });
      sessions.set(id, { id, project, kind: 'lead', ...transcript, subs });
    }
  }
  for (const session of sessions.values()) {
    const prefix = /^session-([0-9a-f-]+)$/.exec(session.team ?? '')?.[1];
    const lead = prefix && [...sessions.keys()].find((id) => id.startsWith(prefix) && id !== session.id);
    if (!lead) continue;
    session.kind = 'teammate';
    sessions.get(lead).subs.push(
      { ...session, type: `teammate:${session.agentSetting ?? session.agentName}`, description: `teammate ${session.agentName}` },
      ...session.subs,
    );
  }
  return [...sessions.values()].filter((session) => session.kind === 'lead');
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Which lead session owns each PR: one that created it, else one that landed it, else one that wrote its head branch. */
function attribute(trees, prs) {
  const evidence = trees.map((tree) => {
    const runs = [tree, ...tree.subs];
    const branchWrites = runs.flatMap((run) => run.tools.filter((tool) => tool.name === 'Bash' && BRANCH_WRITE.test(String(tool.input.command ?? ''))));
    return {
      session: tree.id,
      created: new Set(runs.flatMap((run) => [...run.created])),
      landed: new Set(runs.flatMap((run) => [...run.landed])),
      wroteBranch: (branch) => branchWrites.some((tool) => new RegExp(`(^|[\\s'"=:])${escape(branch)}($|[\\s'"])`).test(tool.input.command)),
    };
  });
  const owners = new Map();
  const ambiguous = [];
  const unattributed = [];
  for (const pr of prs) {
    let found = [];
    let how = null;
    for (const [rule, holds] of [['created', (e) => e.created.has(pr.number)], ['landed', (e) => e.landed.has(pr.number)], ['branch', (e) => e.wroteBranch(pr.headRefName)]]) {
      found = evidence.filter(holds).map((e) => e.session);
      if (found.length) { how = rule; break; }
    }
    if (found.length === 1) owners.set(pr.number, { session: found[0], how });
    else if (found.length) ambiguous.push({ number: pr.number, branch: pr.headRefName, title: pr.title, sessions: found, how });
    else unattributed.push({ number: pr.number, branch: pr.headRefName, title: pr.title });
  }
  return { owners, ambiguous, unattributed };
}

const zero = () => ({ tokens: 0, context: 0, output: 0, cacheRead: 0, turns: 0 });
const add = (sum, m) => { sum.tokens += m.tokens; sum.context += m.context; sum.output += m.output; sum.cacheRead += m.cacheRead; sum.turns += 1; };
const isReviewer = (run) => REVIEWER.test(run.type) || REVIEWER.test(run.agentName ?? '');
const commits = (run) => run.tools.filter((tool) => tool.name === 'Bash' && String(tool.input.command ?? '').includes('git commit')).length;
const messageText = (input) => (typeof input.message === 'string' ? input.message : JSON.stringify(input.message ?? input.content ?? ''));
const sends = (run) => run.tools.filter((tool) => tool.name === 'SendMessage');
const handbacks = (run) => run.tools.filter((tool) => tool.name === 'SubagentHandback');

function formationOf(bucket) {
  if (bucket.runs.some((run) => run.kind === 'teammate')) return 'agent-teams';
  if (!bucket.runs.length) return 'lead alone';
  const committing = bucket.runs.some((run) => commits(run) > 0);
  if (committing && bucket.runs.some(isReviewer)) return 'implementer + reviewer';
  if (committing) return 'implementer only';
  return 'lead + advisers';
}

function reviewOf(bucket, leadSends) {
  const reviewers = bucket.runs.filter(isReviewer);
  const verdicts = [];
  let rounds = null;
  let firstReport = null;
  for (const run of bucket.runs) {
    for (const tool of sends(run)) for (const match of messageText(tool.input).matchAll(ROUND)) rounds = Math.max(rounds ?? 0, Number(match[1]));
  }
  for (const run of reviewers) {
    const reports = [...sends(run), ...handbacks(run)].map((tool) => ({ at: tool.at, text: messageText(tool.input) })).sort((a, b) => a.at - b.at);
    const final = handbacks(run).at(-1) ? messageText(handbacks(run).at(-1).input) : run.lastText?.text ?? '';
    const lines = reports.flatMap(({ text }) => [...text.matchAll(VERDICT_LINE)].map((match) => match[1].toLowerCase()));
    const prose = VERDICT_PROSE.exec(final)?.[1].toLowerCase();
    const chain = lines.length ? lines : prose ? [prose] : [];
    if (chain.length) verdicts.push(`${run.type.replace(/^teammate:/, '')}: ${chain.join('>')}`);
    const reported = reports.length ? reports.map(({ at }) => at) : run.lastText ? [run.lastText.at] : [];
    for (const at of reported) if (at !== null && (firstReport === null || at < firstReport)) firstReport = at;
  }
  const implementers = bucket.runs.filter((run) => !isReviewer(run) && commits(run) > 0);
  const names = new Set(implementers.flatMap((run) => [run.id, run.agentName].filter(Boolean)));
  const fixSends = firstReport === null ? 0 : leadSends.filter((tool) => tool.at > firstReport && names.has(String(tool.input.to ?? tool.input.recipient ?? ''))).length;
  return { reviewers: reviewers.length, verdicts, rounds, fixSends };
}

/** Per landed PR: lead and agent tokens, agents, formation, lead sends and review signals. */
export function reportByPr({ trees, prs: allPrs, from, to, merged }) {
  // Until 2026-12-24 a `train/` pull request carried several others through one run; it is nobody's own.
  const trains = allPrs.filter((pr) => pr.headRefName.startsWith('train/'));
  const prs = allPrs.filter((pr) => !pr.headRefName.startsWith('train/'))
    .map((pr) => ({ ...pr, created: time(pr.createdAt), merged: time(pr.mergedAt) }));
  const byNumber = new Map(prs.map((pr) => [pr.number, pr]));
  const byBranch = new Map(prs.map((pr) => [pr.headRefName, pr.number]));
  const branches = prs.map((pr) => pr.headRefName).sort((a, b) => b.length - a.length);
  const branchPattern = branches.length ? new RegExp(branches.map(escape).join('|'), 'g') : null;
  const { owners, ambiguous, unattributed } = attribute(trees, prs);
  unattributed.sort((a, b) => a.number - b.number);
  const inRange = (at) => at !== null && at >= from && at <= to;
  const pullRequests = [];
  const sessions = [];

  for (const tree of trees) {
    const mine = prs.filter((pr) => owners.get(pr.number)?.session === tree.id).sort((a, b) => a.created - b.created);
    const lastMerged = Math.max(...mine.map((pr) => pr.merged));
    const window = (at) => {
      if (!mine.length || !inRange(at)) return null;
      const pr = mine.find((candidate) => at <= candidate.created);
      if (pr) return pr.number;
      return at <= lastMerged ? 'landing-tail' : 'after-last-landing';
    };
    const buckets = new Map();
    const bucket = (key) => {
      if (!buckets.has(key)) buckets.set(key, { lead: zero(), agents: zero(), teammates: zero(), runs: [], leadSends: [] });
      return buckets.get(key);
    };
    for (const m of tree.messages) {
      if (!inRange(m.at)) continue;
      add(bucket(window(m.at) ?? 'no-landed-pr').lead, m);
    }
    for (const run of tree.subs) {
      const hits = new Map();
      const hit = (text, weight) => {
        if (!branchPattern) return;
        for (const [branch] of text.matchAll(branchPattern)) {
          const number = byBranch.get(branch);
          if (mine.some((pr) => pr.number === number)) hits.set(number, (hits.get(number) ?? 0) + weight);
        }
      };
      hit(run.prompt ?? '', 2);
      for (const tool of run.tools) {
        const text = JSON.stringify(tool.input);
        hit(text, BRANCH_WRITE.test(text) ? 5 : 1);
      }
      let target = null;
      for (const [number, count] of hits) if (target === null || count > hits.get(target)) target = number;
      run.assigned = target === null ? 'time' : 'branch';
      run.target = target;
      const used = new Set();
      for (const m of run.messages) {
        if (!inRange(m.at)) continue;
        let key;
        if (target !== null) key = m.at <= byNumber.get(target).merged ? target : 'not-on-a-landed-pr';
        else key = typeof window(m.at) === 'number' ? window(m.at) : 'not-on-a-landed-pr';
        const into = bucket(key);
        add(into.agents, m);
        if (run.kind === 'teammate') add(into.teammates, m);
        used.add(key);
      }
      for (const key of used) bucket(key).runs.push(run);
    }
    for (const tool of sends(tree)) {
      if (!inRange(tool.at)) continue;
      bucket(window(tool.at) ?? 'no-landed-pr').leadSends.push(tool);
    }
    for (const pr of mine) {
      const b = bucket(pr.number);
      const onPr = (run, m) => inRange(m.at) && (run.target === null ? window(m.at) === pr.number : m.at <= pr.merged);
      const agentTokens = (run) => run.messages.filter((m) => onPr(run, m)).reduce((sum, m) => sum + m.tokens, 0);
      pullRequests.push({
        number: pr.number, title: pr.title, branch: pr.headRefName, createdAt: pr.createdAt, mergedAt: pr.mergedAt,
        session: tree.id, project: tree.project, attribution: owners.get(pr.number).how,
        lead: b.lead, leadApproximate: mine.length > 1,
        agents: b.agents, teammates: b.teammates,
        agentsUsed: b.runs.map((run) => ({ id: run.id, kind: run.kind, type: run.type, description: run.description, assigned: run.assigned, commits: commits(run), tokens: agentTokens(run) })),
        formation: formationOf(b),
        leadSends: { all: b.leadSends.length, baselineRegex: b.leadSends.filter((tool) => BASELINE_FIX.test(messageText(tool.input))).length },
        review: reviewOf(b, sends(tree).filter((tool) => inRange(tool.at))),
      });
    }
    const rest = Object.fromEntries([...buckets].filter(([key]) => typeof key === 'string')
      .map(([key, b]) => [key, { lead: b.lead, agents: b.agents, agentRuns: b.runs.length, leadSends: b.leadSends.length }]));
    sessions.push({ session: tree.id, project: tree.project, prs: mine.map((pr) => pr.number), ...rest });
  }
  pullRequests.sort((a, b) => a.number - b.number);
  return { merged, from: new Date(from).toISOString(), to: new Date(to).toISOString(), landed: prs.length, trains: trains.length, pullRequests, sessions, unattributed, ambiguous, heuristics: HEURISTICS };
}

const millions = (n) => `${(n / 1e6).toFixed(1)}M`;

function agentList(agentsUsed) {
  const counts = new Map();
  for (const agent of agentsUsed) counts.set(agent.type, (counts.get(agent.type) ?? 0) + 1);
  return [...counts].map(([type, n]) => (n > 1 ? `${type}×${n}` : type)).join(', ') || '-';
}

export function formatByPr(report) {
  const lines = [
    `[harness:tokens --by-pr] merged ${report.merged} (UTC): ${report.landed} landed PRs, trains excluded ${report.trains}; attributed ${report.pullRequests.length}, unattributed ${report.unattributed.length}, ambiguous ${report.ambiguous.length}`,
    'tokens = input + output + cache write + cache read; ~ marks a lead split by time window across one session\'s PRs',
    '',
    '| PR | session | by | formation | lead | agents (teammates) | agents used | lead sends / review regex | reviewers | verdicts | rounds | fix sends |',
    '|---|---|---|---|---:|---:|---|---|---:|---|---:|---:|',
  ];
  for (const pr of report.pullRequests) {
    const r = pr.review;
    lines.push(`| #${pr.number} | ${pr.session.slice(0, 8)} | ${pr.attribution} | ${pr.formation} | ${millions(pr.lead.tokens)}${pr.leadApproximate ? '~' : ''} | ${millions(pr.agents.tokens)}${pr.teammates.tokens ? ` (${millions(pr.teammates.tokens)})` : ''} | ${agentList(pr.agentsUsed)} | ${pr.leadSends.all} / ${pr.leadSends.baselineRegex} | ${r.reviewers} | ${r.verdicts.join('; ') || '-'} | ${r.rounds ?? '-'} | ${r.fixSends} |`);
  }
  lines.push('', 'Per session, outside any PR window: landing-tail = after the last PR creation, before the last merge');
  for (const session of report.sessions) {
    const parts = ['landing-tail', 'after-last-landing', 'not-on-a-landed-pr', 'no-landed-pr']
      .filter((key) => session[key])
      .map((key) => `${key} lead ${millions(session[key].lead.tokens)} agents ${millions(session[key].agents.tokens)}`);
    lines.push(`  ${session.session.slice(0, 8)} (${session.project}) PRs ${session.prs.map((n) => `#${n}`).join(' ') || 'none'}${parts.length ? `: ${parts.join('; ')}` : ''}`);
  }
  lines.push('', `Unattributed (no create, pr:land or head-branch write in any transcript): ${report.unattributed.map((pr) => `#${pr.number} ${pr.branch}`).join(', ') || 'none'}`);
  if (report.ambiguous.length) lines.push(`Ambiguous: ${report.ambiguous.map((pr) => `#${pr.number} (${pr.how}: ${pr.sessions.map((s) => s.slice(0, 8)).join(', ')})`).join(', ')}`);
  lines.push('', 'Heuristics:', ...report.heuristics.map((line) => `  - ${line}`));
  return lines;
}

/** `merged` is a day or `<day>..<day>`, as the GitHub search qualifier takes it; times are UTC. */
export function mergedRange(merged) {
  const [first, last = first] = merged.split('..');
  const from = Date.parse(`${first}T00:00:00Z`);
  const to = Date.parse(`${last}T23:59:59.999Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) throw new Error('--merged takes a day such as 2026-12-19 or a range 2026-12-18..2026-12-19');
  return { from, to };
}

export function mergedPrs({ merged, file, cwd }) {
  if (file) return JSON.parse(readFileSync(file, 'utf8'));
  const out = execFileSync('gh', ['pr', 'list', '--state', 'merged', '--search', `merged:${merged}`, '--json', 'number,title,headRefName,mergedAt,createdAt', '--limit', '500'], { cwd, encoding: 'utf8' });
  return JSON.parse(out);
}
