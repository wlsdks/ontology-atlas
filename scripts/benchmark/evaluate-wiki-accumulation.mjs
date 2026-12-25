#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

import { accumulationCases, distractors, negativeRetrieval } from '../../tests/fixtures/wiki-accumulation-cases.mjs';
import { readFolderFiles } from '../design/look/folder-files.mjs';
import { startOpenFolder } from '../design/look/open-folder-program.mjs';
import { askServeProgram } from '../design/look/source-text-program.mjs';
import { evaluateAccumulation, summarizeAccumulation } from '../lib/benchmark/wiki-accumulation-eval.mjs';

const args = process.argv.slice(2).filter((arg) => arg !== '--');
if (args.includes('--help')) {
  console.log('Usage: pnpm evaluate:wiki [--model=NAME | --regrade=/tmp/saved.json] [--base-url=http://127.0.0.1:11434/v1] [--case=ID] [--out=/tmp/report.json]');
  console.log('Default: a scripted oracle answers the app\'s own Compile turn. --model runs a loopback model on fictional fixtures. Builds the app\'s Rust tests. No real vault writes. Reports textual obligations, not semantic truth.');
  process.exit(0);
}
for (const arg of args) if (!/^--(?:model|base-url|case|out|regrade)=.+/.test(arg)) throw new Error(`Unknown argument: ${arg}`);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const model = option('model');
if (option('regrade') && (model || option('case'))) throw new Error('--regrade cannot be combined with --model or --case.');
const baseUrl = new URL(option('base-url') ?? 'http://127.0.0.1:11434/v1');
if (!['http:', 'https:'].includes(baseUrl.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(baseUrl.hostname)
  || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) throw new Error('The evaluation model must use a loopback HTTP endpoint without credentials, query or fragment.');
const selected = accumulationCases.filter((fixture) => !option('case') || fixture.id === option('case'));
if (!selected.length) throw new Error('No fixture matches --case.');
const out = path.resolve(option('out') ?? path.join(tmpdir(), `atlas-wiki-accumulation-${Date.now()}.json`));
const sha = (value) => createHash('sha256').update(value).digest('hex');
const rubricSha256 = sha(await readFile(new URL('../lib/benchmark/wiki-accumulation-eval.mjs', import.meta.url)));
const corpusSha256 = sha(JSON.stringify({ accumulationCases, distractors, negativeRetrieval }));
if (option('regrade')) {
  const saved = JSON.parse(await readFile(option('regrade'), 'utf8'));
  if (saved.version !== 1 || saved.corpusSha256 !== corpusSha256 || !saved.cases?.length) throw new Error('The saved report does not match this sealed corpus.');
  const cases = saved.cases.map((entry) => {
    const fixture = accumulationCases.find((item) => item.id === entry.id);
    if (!fixture) throw new Error(`Unknown saved case: ${entry.id}`);
    return { ...entry, ...evaluateAccumulation(fixture, { candidates: entry.retrieval.candidates, page: entry.page, applied: entry.writes.includes(fixture.existing.slug) }) };
  });
  const summary = summarizeAccumulation(cases);
  await writeFile(out, JSON.stringify({ ...saved, regradedAt: new Date().toISOString(), regradedFrom: path.resolve(option('regrade')),
    rubricSha256, cases, summary }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ out, mode: 'regrade', summary }));
  process.exit(cases.some((entry) => entry.failed.length || !entry.beforeApprovalUnchanged || entry.negativeRetrieval.candidates.length || entry.error) ? 1 : 0);
}
const report = {
  version: 1, mode: model ? 'local-model' : 'deterministic-oracle', model: model ?? 'fixture-oracle',
  startedAt: new Date().toISOString(), corpusSha256, rubricSha256,
  limitations: 'Three fictional revision cases, 36 distractors each. Textual obligations with fixture-specific patterns and citations; no semantic entailment, paraphrase completeness, global contradiction detection or model quality certification. Gold is excluded from model requests.',
  cases: [], summary: {},
};
// Seal the corpus identity before generation, and never overwrite a prior report.
await writeFile(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const server = await createServer({ root: repo, configFile: false, server: { middlewareMode: true, hmr: false }, resolve: { alias: { '@': path.join(repo, 'src') } } });

/** One Compile turn run by the app's own code (`src-tauri/crates/vault-agent/src/llm/agent_turn/compile/`) over `folder`. */
async function compileTurn(turn) {
  const scratch = await mkdtemp(path.join(tmpdir(), 'atlas-compile-turn-'));
  try {
    const request = path.join(scratch, 'request.json');
    const answer = path.join(scratch, 'report.json');
    await writeFile(request, JSON.stringify(turn));
    const name = 'llm::agent_turn::compile::evaluation_tests::one_turn_for_the_wiki_evaluation';
    const child = spawn('cargo', ['test', '--quiet', '--manifest-path', path.join(repo, 'src-tauri/Cargo.toml'), '-p', 'vault-agent', '--lib', name, '--', '--ignored', '--exact'], {
      env: { ...process.env, ATLAS_COMPILE_TURN_REQUEST: request, ATLAS_COMPILE_TURN_REPORT: answer }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    if (code !== 0) throw new Error(`The Compile turn did not run: ${output.slice(-2000)}`);
    return JSON.parse(await readFile(answer, 'utf8'));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** A loopback runner that answers each request with the next call of `script`, given the tool replies so far. */
async function withScriptedRunner(script, drive) {
  let round = 0;
  const runner = createHttpServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    let reply = { details: { family: 'fixture' }, model_info: { 'general.architecture': 'fixture' } };
    if (!request.url.endsWith('/api/show')) {
      const replies = JSON.parse(body).messages.filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content.replace(/^ERROR: /, '')));
      const calls = script(round, replies);
      round += 1;
      reply = { choices: [{ message: { role: 'assistant', content: calls.length ? '' : 'Finished.',
        ...(calls.length ? { tool_calls: calls.map(([name, args], at) => ({ id: `c${round}-${at}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } : {}) } }] };
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply));
  });
  await new Promise((resolve) => { runner.listen(0, '127.0.0.1', resolve); });
  try {
    return await drive(`http://127.0.0.1:${runner.address().port}/v1`);
  } finally {
    runner.close();
  }
}

/** The Library's rows of `folder`, as the app's own Rust answers them once each source is measured. */
async function libraryOf(folder, sources, spliced) {
  const files = readFolderFiles(folder);
  const opened = await startOpenFolder(files);
  if ('error' in opened) throw new Error(`The folder did not open: ${opened.error}`);
  const at = { openId: opened.ok.openId, revision: opened.ok.messages.at(-1).revision };
  const measured = files.filter((file) => file.relativePath in sources)
    .map(({ relativePath, mtimeMs }) => ({ path: relativePath, mtime: mtimeMs, sha256: sha(sources[relativePath]) }));
  const reader = { nowMs: Date.now(), zone: [{ fromMs: 0, minutes: 0 }], language: 'en' };
  let rows = { sources: [], pages: [] };
  for (let base = null; ;) {
    const answered = await askServeProgram({ command: 'open_vault_library', at, reader, question: { asks: 'rows', base, measured: base === null ? measured : [] } });
    if ('error' in answered) throw new Error(`The Library did not answer: ${answered.error}`);
    const { answer, sources: movedSources, pages: movedPages, isReadingPages } = answered.ok;
    rows = { sources: spliced(rows.sources, movedSources), pages: spliced(rows.pages, movedPages) };
    if (!isReadingPages) return rows;
    base = answer;
  }
}

/** Reads every source, then the saved page to its end, then proposes the oracle's revision. */
function oracleScript(fixture) {
  return (round, replies) => {
    if (round === 0) return Object.keys(fixture.sources).map((sourcePath) => ['read_source_text', { path: sourcePath }]);
    const last = replies.at(-1);
    if (last.proposed !== undefined || last.problems) return [];
    if (last.receipt) return [['propose_wiki_page', { slug: fixture.existing.slug, title: fixture.existing.title, summary: fixture.existing.title, ...fixture.oracle, not_in_sources: [], receipt: last.receipt }]];
    return [['read_wiki_page', { slug: fixture.existing.slug, ...(typeof last.nextCursor === 'number' ? { cursor: last.nextCursor } : {}) }]];
  };
}

const toolReplies = (ran) => (ran.sends.at(-1)?.request.messages ?? []).filter((message) => message.role === 'tool').map((message) => JSON.parse(message.content.replace(/^ERROR: /, '')));

try {
  const load = (name) => server.ssrLoadModule(`/src/${name}.ts`);
  const { buildCompileConsentCard } = await load('features/vault-agent/model/compile/compile-consent-card');
  const { applyProposal } = await load('features/vault-agent/model/proposals/proposal-applier');
  const { spliced } = await load('entities/vault-session/model/held-folder/held-lists');
  const { buildCompileBrief } = await load('features/library/lib/wiki/compile/compile-brief');
  for (const fixture of selected) {
    const began = Date.now();
    const pages = [...distractors, fixture.existing];
    const sourceEntries = Object.entries(fixture.sources).map(([sourcePath, text]) => ({ path: sourcePath, name: path.basename(sourcePath), format: 'md', bytes: Buffer.byteLength(text), mtime: 100 }));
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), 'atlas-wiki-fixture-')));
    const fileOf = (relative) => path.join(folder, relative);
    const write = async (relative, text) => { await mkdir(path.dirname(fileOf(relative)), { recursive: true }); await writeFile(fileOf(relative), text); };
    for (const { slug, raw } of pages) await write(`${slug}.md`, raw);
    for (const [sourcePath, text] of Object.entries(fixture.sources)) await write(sourcePath, text);
    await write(negativeRetrieval.path, negativeRetrieval.text);
    const turnOf = (address, rest) => ({ vaultPath: folder, baseUrl: address, model: report.model, targets: [fixture.target], reviewPages: [],
      sources: sourceEntries.map(({ path: sourcePath, format }) => ({ path: sourcePath, format })), pages: pages.map(({ slug, title }) => ({ slug, title })), ...rest });
    let ran = null;
    let error = null;
    let retrieval = { candidates: [] };
    let negative = { candidates: [] };
    try {
      // The suggestions are the turn's own: a scripted runner reads the target and an unrelated source.
      const measured = await withScriptedRunner((round) => (round === 0 ? [fixture.target, negativeRetrieval.path].map((sourcePath) => ['read_source_text', { path: sourcePath }]) : []),
        (address) => compileTurn(turnOf(address, { brief: 'fixture', sources: [fixture.target, negativeRetrieval.path].map((sourcePath) => ({ path: sourcePath, format: 'md' })) })));
      const [target, unrelated] = toolReplies(measured);
      if (!target?.readable || !unrelated?.readable) throw new Error('The suggestions could not be measured.');
      retrieval = target.relatedPages ?? retrieval;
      negative = unrelated.relatedPages ?? negative;
      if (model) {
        const library = await libraryOf(folder, fixture.sources, spliced);
        const brief = buildCompileBrief({ sources: library.sources.filter((source) => source.path === fixture.target),
          existingPages: library.pages, locale: fixture.locale, writerId: `model:${model}`, vaultRoot: '/fixture', now: new Date('2026-09-10T00:00:00Z') });
        ran = await compileTurn(turnOf(baseUrl.href, { brief }));
      } else {
        ran = await withScriptedRunner(oracleScript(fixture), (address) => compileTurn(turnOf(address, { brief: 'fixture' })));
      }
      if (ran.error || ran.end?.kind !== 'done') error = ran.error ?? `${ran.end?.kind}: ${ran.end?.code ?? ''} ${ran.end?.detail ?? ''}`.trim();
    } catch (caught) { error = String(caught); }
    const proposals = ran?.end?.proposals ?? [];
    const card = buildCompileConsentCard(proposals, { vaultIsGit: false, labels: { createFile: (p) => `create ${p}`, modifyFile: (p) => `edit ${p}` } });
    const beforeApprovalUnchanged = await readFile(fileOf(`${fixture.existing.slug}.md`), 'utf8') === fixture.existing.raw;
    const mtimes = new Map(proposals.flatMap((proposal) => (proposal.existing ? [[proposal.slug, proposal.existing.mtime]] : [])));
    const writes = [];
    const save = async (slug, content) => { writes.push(slug); await write(`${slug}.md`, content); };
    const application = card.proposal ? await applyProposal(card.proposal, {
      createDoc: save, saveDoc: save, currentMtime: (slug) => mtimes.get(slug) ?? null, refresh: async () => {}, snapshot: async () => null,
    }, { snapshotLabel: 'fixture evaluation' }) : null;
    const page = await readFile(fileOf(`${fixture.existing.slug}.md`), 'utf8');
    const evaluated = evaluateAccumulation(fixture, { candidates: retrieval.candidates, page, applied: writes.includes(fixture.existing.slug) });
    report.cases.push({ ...evaluated, seconds: (Date.now() - began) / 1000, retrieval, negativeRetrieval: negative,
      beforeApprovalUnchanged, application, writes, page, turn: ran && { events: ran.events, audit: ran.audit }, error, proposals, trace: ran?.sends ?? [] });
    report.summary = summarizeAccumulation(report.cases);
    await writeFile(out, JSON.stringify(report, null, 2) + '\n');
    await rm(folder, { recursive: true, force: true });
    console.log(JSON.stringify({ case: fixture.id, seconds: report.cases.at(-1).seconds, failed: evaluated.failed, proposals: card.writableCount, error }));
  }
  console.log(JSON.stringify({ out, mode: report.mode, summary: report.summary }));
  if (report.cases.some((result) => result.failed.length || !result.beforeApprovalUnchanged || result.negativeRetrieval.candidates.length || result.error)) process.exitCode = 1;
} finally {
  await server.close();
}
