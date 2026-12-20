#!/usr/bin/env node
// Asks the persona panel (`docs/design/persona-panel.md`) about one or more screen images. Each
// persona is a fresh headless `claude -p` run whose system prompt is only its card, in a scratch
// folder outside the repository that holds only the images, so no project instructions, brief or
// intent reach it. It may only read the images.

import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const USAGE = 'Usage: pnpm persona:ask -- --image=<png>[,<png>] [--persona=<id,...>|all] [--ask=<extra question>] [--model=sonnet] [--budget=0.5] [--out=<dir>]';

const PANEL = fileURLToPath(new URL('../../docs/design/persona-panel.md', import.meta.url));

/** Parses the command line; throws with the usage on a missing image or an unknown option. */
export function parseArgs(argv) {
  const options = { images: [], personas: ['all'], ask: '', model: 'sonnet', budget: '0.5', out: '' };
  for (const arg of argv) {
    if (arg === '--') continue;
    const [key, ...rest] = arg.split('=');
    const value = rest.join('=');
    if (key === '--image') options.images = value.split(',').map((item) => item.trim()).filter(Boolean);
    else if (key === '--persona') options.personas = value.split(',').map((item) => item.trim()).filter(Boolean);
    else if (key === '--ask') options.ask = value;
    else if (key === '--model') options.model = value;
    else if (key === '--budget') options.budget = value;
    else if (key === '--out') options.out = value;
    else throw new Error(`unknown option ${arg}\n${USAGE}`);
  }
  if (options.images.length === 0) throw new Error(`--image is required\n${USAGE}`);
  return options;
}

/** The panel's cards (each `###` under `## Cards`) and its numbered questions. */
export function readPanel(markdown) {
  const section = (title) => {
    const start = markdown.indexOf(`\n## ${title}\n`);
    if (start < 0) return '';
    const after = markdown.slice(start + title.length + 5);
    const end = after.search(/\n## /);
    return end < 0 ? after : after.slice(0, end);
  };
  const cards = {};
  for (const block of section('Cards').split('\n### ').slice(1)) {
    const [id, ...body] = block.split('\n');
    cards[id.trim()] = body.join('\n').trim().replace(/\s*\n\s*/g, ' ');
  }
  const questions = section('Questions')
    .split('\n')
    .filter((line) => /^\d+\. /.test(line) || (/^\s{3}\S/.test(line)))
    .join('\n')
    .replace(/\n\s{3}/g, ' ');
  return { cards, questions };
}

/** The prompt a persona answers: the images by file name, the panel's questions, one optional extra. */
export function personaPrompt({ images, questions, ask }) {
  return [
    `Open and look at ${images.length === 1 ? 'this screen' : 'these screens'} with the Read tool: ${images.join(', ')}.`,
    'You see it for the first time. Answer as yourself, briefly, in the language the screen uses.',
    questions,
    ask ? `6. ${ask}` : '',
    'Do not guess what the designer intended. Say only what you saw and felt.',
  ].filter(Boolean).join('\n\n');
}

function runPersona({ id, card, prompt, cwd, model, budget }) {
  const args = [
    '-p',
    '--system-prompt', card,
    '--model', model,
    '--tools', 'Read',
    '--allowedTools', 'Read',
    '--permission-mode', 'dontAsk',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--max-budget-usd', budget,
    '--output-format', 'json',
  ];
  return new Promise((done) => {
    const child = spawn('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', (error) => done({ id, ok: false, answer: `could not start claude: ${error.message}` }));
    child.on('close', (code) => {
      try {
        const parsed = JSON.parse(out);
        done({ id, ok: code === 0 && !parsed.is_error, answer: String(parsed.result ?? '').trim(), cost: parsed.total_cost_usd });
      } catch {
        done({ id, ok: false, answer: (err || out).trim().slice(0, 600) });
      }
    });
    child.stdin.end(prompt);
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { cards, questions } = readPanel(readFileSync(PANEL, 'utf8'));
  const ids = options.personas.includes('all') ? Object.keys(cards) : options.personas;
  const unknown = ids.filter((id) => !cards[id]);
  if (unknown.length) throw new Error(`unknown persona ${unknown.join(', ')}; the panel has ${Object.keys(cards).join(', ')}`);

  const cwd = mkdtempSync(join(tmpdir(), 'persona-ask-'));
  const images = options.images.map((path, index) => {
    const name = `${index + 1}-${basename(path)}`;
    copyFileSync(resolve(path), join(cwd, name));
    return name;
  });
  const prompt = personaPrompt({ images, questions, ask: options.ask });
  const answers = await Promise.all(ids.map((id) => runPersona({ id, card: cards[id], prompt, cwd, model: options.model, budget: options.budget })));

  const report = answers.map(({ id, ok, answer, cost }) =>
    `## ${id}${ok ? '' : ' (failed)'}${typeof cost === 'number' ? ` · $${cost.toFixed(3)}` : ''}\n\n${answer}\n`).join('\n');
  if (options.out) {
    mkdirSync(options.out, { recursive: true });
    writeFileSync(join(options.out, 'persona-answers.md'), `# Persona panel\n\nImages: ${options.images.join(', ')}\n\n${report}`);
  }
  process.stdout.write(report);
  process.exitCode = answers.every((answer) => answer.ok) ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`[persona-ask] ${error.message}\n`);
    process.exitCode = 2;
  });
}
