import { expect, it } from 'vitest';

import { createAgentInstalls } from './agent-installs';

const LINE = { line: 'npm install -g @github/copilot', name: 'Install Copilot' };

function desk({ opens = true }: { opens?: boolean } = {}) {
  const now = { here: new Set<string>(), isOver: false };
  const typed: string[] = [];
  const installs = createAgentInstalls({
    type: async (_project, line) => {
      typed.push(line);
      return opens ? 'terminal' : null;
    },
    here: async () => now.here,
    isOver: async () => now.isOver,
  });
  return { installs, now, typed };
}

it('runs until the agent is there, and says that it came until somebody was told', async () => {
  const { installs, now, typed } = desk();
  await installs.start('/shop', 'copilot', LINE);
  expect(typed).toEqual([LINE.line]);
  await installs.look();
  expect(installs.read().copilot).toEqual({ is: 'runs', terminal: 'terminal' });
  now.here = new Set(['copilot']);
  // Its command may be over in the same moment.
  now.isOver = true;
  await installs.look();
  expect(installs.read().copilot).toEqual({ is: 'came' });
  installs.forget('copilot');
  expect(installs.read()).toEqual({});
});

it('says that the command came to nothing once it is over and the agent is not there', async () => {
  const { installs, now } = desk();
  await installs.start('/shop', 'copilot', LINE);
  now.isOver = true;
  await installs.look();
  expect(installs.read().copilot).toEqual({ is: 'cameToNothing' });
});

it('says the same where no terminal opened', async () => {
  const { installs } = desk({ opens: false });
  await installs.start('/shop', 'copilot', LINE);
  expect(installs.read().copilot).toEqual({ is: 'cameToNothing' });
});

it('types the command once however often it is pressed, until it came to nothing', async () => {
  const { installs, now, typed } = desk();
  await Promise.all([installs.start('/shop', 'copilot', LINE), installs.start('/shop', 'copilot', LINE)]);
  await installs.start('/shop', 'copilot', LINE);
  expect(typed).toHaveLength(1);
  now.isOver = true;
  await installs.look();
  await installs.start('/shop', 'copilot', LINE);
  expect(typed).toHaveLength(2);
});
