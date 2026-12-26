import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import type { AgentTurnEvent } from '../../../src/shared/lib/llm-connection/agent-turn-protocol';
import { agentTurnPlayerState, installAgentTurnPlayer, releaseAgentTurn } from '../../helpers/agent-turn-player';
import { CODE_CONCEPTS, installCodeReaderRuntime, openConceptOnMap } from '../code-reader-fixture';

const STREAMS = (JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../../src-tauri/crates/vault-agent/src/llm/agent_turn/goldens/event-streams.json'), 'utf8')) as {
  cases: { provider: string; name: string; events: AgentTurnEvent[] }[];
}).cases;

for (const { name, holdBeforeSeq, state } of [
  { name: 'rate-limited', holdBeforeSeq: 1, state: 'failed' },
  { name: 'no-tool-call', holdBeforeSeq: 1, state: 'done' },
] as const) {
  test(`a built-in agent's turn that goes on behind him ends ${state}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await installCodeReaderRuntime(page);
    await installAgentTurnPlayer(page, { streams: [STREAMS.find((entry) => entry.provider === 'anthropic' && entry.name === name)!.events], holdBeforeSeq });
    await openConceptOnMap(page, CODE_CONCEPTS.current, 'en');
    await page.getByTestId('map-detail-panel-action-ask-agent').click();
    await page.getByTestId('agent-scope-accept').click();
    await page.getByTestId('vault-agent-input').fill('What is this?');
    await page.getByTestId('vault-agent-input').press('Enter');
    await expect.poll(async () => (await agentTurnPlayerState(page)).holding).toBe(true);
    await page.getByTestId('vault-agent-panel-close').click();
    const figure = page.getByTestId('moru-figure');
    await expect(figure).toHaveAttribute('data-moru-state', 'working');
    await releaseAgentTurn(page);
    await expect(figure).toHaveAttribute('data-moru-state', state);
    await page.getByTestId('moru').click();
    await page.getByTestId('vault-agent-panel-close').click();
    await expect(figure).toHaveAttribute('data-moru-state', 'resting');
  });
}
