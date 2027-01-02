import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { lanesOf, runLanes, signalOnce } from './check-lanes.mjs';

const row = (command, more = {}) => ({ command, ...more });

describe('lanesOf', () => {
  it('puts each check in one lane, by what it waits for', () => {
    const lanes = lanesOf([
      row('pnpm typecheck'), row('pnpm rust:test -p a'), row('node --test a.test.mjs'), row('pnpm test:tools'),
      row('cargo clippy --workspace'), row('pnpm test:contracts'), row('pnpm x', { slow: {} }),
    ], { 'test:tools': 'node --test b.test.mjs', 'test:contracts': 'vitest run tests/contract' });
    assert.deepEqual(lanes.map((lane) => lane.map(({ command }) => command)), [
      ['pnpm rust:test -p a', 'cargo clippy --workspace', 'pnpm x'],
      ['node --test a.test.mjs', 'pnpm test:tools'],
      ['pnpm typecheck', 'pnpm test:contracts'],
    ]);
  });

  it('loses no check and runs none twice, whatever it is', () => {
    const commands = ['x', 'pnpm build', 'node --test a', 'cargo fmt', 'pnpm exec vitest run a', 'pnpm walk', 'bash a.sh'].map((command) => row(command));
    const ran = lanesOf(commands, {}).flat();
    assert.deepEqual(new Set(ran), new Set(commands));
    assert.equal(ran.length, commands.length);
  });

  it('makes no lane without a check', () => {
    assert.deepEqual(lanesOf([row('pnpm typecheck')], {}), [[row('pnpm typecheck')]]);
  });
});

describe('runLanes', () => {
  const lane = () => Object.assign(new EventEmitter(), { stdout: new PassThrough() });
  const ends = async (one, code) => { one.stdout.end(); await new Promise((resolve) => { one.stdout.on('close', resolve); }); one.emit('close', code); };

  it('starts every lane at once, passes on whole steps and every wait, and ends with what each lane says at its end', async () => {
    const lanes = [lane(), lane()];
    const started = [];
    let said = '';
    const write = (text) => { said += text; };
    const says = async (one, text) => { one.stdout.write(text); await new Promise((resolve) => { setImmediate(resolve); }); };
    const ran = runLanes(2, { write, start: (at) => { started.push(at); return lanes[at]; } });
    assert.deepEqual(started, [0, 1]);
    await says(lanes[0], '(1/1) a\n[heavy-slots] a waits.\nhalf of a ');
    assert.equal(said, '[heavy-slots] a waits.\n');
    await says(lanes[1], '(1/1) b\n[focused-checks] FAIL 2.0s\nb failed\n');
    await says(lanes[0], 'line\n[focused-checks] PASS 3.1s\na passed\n');
    await Promise.all([ends(lanes[0], 0), ends(lanes[1], 3)]);
    assert.equal(await ran, 3);
    assert.equal(said, '[heavy-slots] a waits.\n(1/1) b\n[focused-checks] FAIL 2.0s\n(1/1) a\nhalf of a line\n[focused-checks] PASS 3.1s\na passed\nb failed\n');
  });

  it('counts a lane that was killed as failed', async () => {
    const one = lane();
    const ran = runLanes(1, { write() {}, start: () => one });
    await ends(one, null);
    assert.equal(await ran, 1);
  });
});

describe('the signal that ends lanes', () => {
  it('goes once to a lane that still runs, and never to one that ended', () => {
    const slow = { pid: 11, exitCode: null, signalCode: null };
    const lanes = [slow, { pid: 12, exitCode: 0, signalCode: null }, { pid: 13, exitCode: null, signalCode: 'SIGTERM' }];
    const sent = [];
    const end = signalOnce(lanes, (to, signal) => sent.push([to, signal]));
    end('SIGTERM');
    lanes.push({ pid: 14, exitCode: null, signalCode: null });
    end('SIGTERM');
    end('SIGINT');
    assert.deepEqual(sent, [[-11, 'SIGTERM'], [-14, 'SIGTERM'], [-11, 'SIGINT'], [-14, 'SIGINT']]);
  });
});

describe('a run that is told to stop', { skip: process.platform === 'win32' && 'no process groups' }, () => {
  const LANES = fileURLToPath(new URL('./check-lanes.mjs', import.meta.url));

  for (const [name, signal] of [['ends its lanes and what they run', 'SIGTERM'], ['ends them too when it is killed', 'SIGKILL']]) {
    it(name, async () => {
      const folder = mkdtempSync(path.join(tmpdir(), 'lanes-stop-'));
      // Each step calls in as it starts, and its call ends with it.
      const calls = [];
      const ends = [];
      const door = createServer((call) => { calls.push(call); ends.push(once(call.resume(), 'close')); });
      try {
        await once(door.listen(path.join(folder, 'door')), 'listening');
        const step = { command: `node -e "require('net').connect('${path.join(folder, 'door')}')"` };
        const plan = path.join(folder, 'plan.json');
        writeFileSync(plan, JSON.stringify([0, 1].map(() => ({ keepGoing: true, commands: [step, { command: `${step.command} later` }] }))));
        // The run itself waits in `spawnSync` and hears nothing. The lanes hold its error output open.
        const run = spawn(process.execPath, ['-e', `require('child_process').spawnSync(process.execPath, ${JSON.stringify([LANES, plan])}, { stdio: 'inherit' })`], { cwd: folder, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, CI: '' } });
        while (calls.length < 2) await once(door, 'connection');
        run.kill(signal);
        await Promise.all([...ends, once(run.stderr.resume(), 'close')]);
        assert.equal(calls.length, 2, 'no later step started');
      } finally {
        door.close();
        rmSync(folder, { recursive: true, force: true });
      }
    });
  }
});
