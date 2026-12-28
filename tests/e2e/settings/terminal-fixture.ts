import { expect, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { FIVE, monitorWorld } from '../monitor-sessions-fixture';
import { inAtlas, taskOf, workRowOf } from '../work-screen-fixture';
import { installWorkStatusBridge } from '../work-status-bridge';
import { shopTalk } from '../work-talk-fixture';

/** What the stand-in for Rust's terminals and for the clipboard was handed. */
interface Heard {
  typed: Record<string, string>;
  copied: string[];
  cols: Record<string, number>;
}

interface World extends Window {
  __TAURI_INTERNALS__: { invoke: (command: string, input?: Record<string, unknown>, options?: unknown) => Promise<unknown> };
  __terminals: Heard & { say: (id: string, text: string) => void };
}

export const AGENT = 'agent-1';
export const PLAIN = 'plain-1';

/** Work over `count` tasks, each with an agent and a plain terminal; the first one is on screen. */
export async function openTerminals(page: Page, { count = 1, locale = 'en', width = 1512, height = 945, output = '' } = {}): Promise<void> {
  const nowMs = Date.now();
  const samples = FIVE.slice(0, count).map(inAtlas);
  const world = monitorWorld(nowMs, samples);
  const tasks = samples.map((sample, index) => taskOf(nowMs, sample, {
    terminals: [
      { id: `agent-${index + 1}`, kind: 'claude', isRunning: true, agent: { is: 'running' } },
      { id: `plain-${index + 1}`, kind: 'shell', isRunning: true, agent: null },
    ],
  }));
  await seedFirstRunSeen(page);
  await installWorkStatusBridge(page, world.rows, world.activity, { system: 'macos', sessions: world.sessions, tasks, talks: Object.fromEntries(tasks.map((_, index) => [`agent-${index + 1}`, shopTalk('en')])) });
  await page.addInitScript((wrote) => {
    const shell = window as unknown as World;
    const channels = new Map<string, (bytes: ArrayBuffer) => void>();
    const heard: Heard = { typed: {}, copied: [], cols: {} };
    const say = (id: string, text: string) => channels.get(id)!(new TextEncoder().encode(text).buffer);
    shell.__terminals = Object.assign(heard, { say });
    // Never the clipboard of the computer the test runs on.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void heard.copied.push(text) } });
    document.addEventListener('readystatechange', () => {
      const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
      shell.__TAURI_INTERNALS__.invoke = async (command, input = {}, options) => {
        const id = String(input.id);
        if (command === 'terminal_write') heard.typed[id] = (heard.typed[id] ?? '') + String(input.text);
        if (command === 'terminal_resize') heard.cols[id] = Number(input.cols);
        if (command === 'terminal_attach') {
          channels.set(id, (input.output as { onmessage: (bytes: ArrayBuffer) => void }).onmessage);
          if (wrote) say(id, wrote);
          return { attach: 1, cols: 100, rows: 30 };
        }
        return below(command, input, options);
      };
    }, { once: true });
  }, output);
  await page.setViewportSize({ width, height });
  await arrive(page, locale);
}

/** From the first screen to the first task's terminals, also after the app started again. */
export async function arrive(page: Page, locale = 'en'): Promise<void> {
  // With tasks in the list only a view of the computer asks for the folder in the pane.
  await page.goto(`/${locale}/work-status/?view=resources`);
  await page.getByTestId('work-status-choose').click();
  await page.getByTestId('work-computer').waitFor();
  await openTask(page, 0);
}

export async function openTask(page: Page, index: number): Promise<void> {
  await workRowOf(page, FIVE[index]!.name).getByRole('button').first().click();
  // A task opens at its conversation; once turned to the terminal, it stays there.
  await page.getByTestId('talk-switch-terminal').click();
  await expect(page.getByTestId('work-agent').locator('.xterm-screen')).toBeVisible();
}

export const heard = (page: Page): Promise<Heard> => page.evaluate(() => {
  const { typed, copied, cols } = (window as unknown as World).__terminals;
  return { typed, copied, cols };
});

export const say = (page: Page, id: string, text: string) => page.evaluate(([where, what]) => (window as unknown as World).__terminals.say(where, what), [id, text] as const);

/** The letters' size in the terminal at `place`: D2Coding is half as wide as its size, and the program was told the columns. */
export const textSizeAt = (page: Page, place: 'work-agent' | 'work-terminals', id: string): Promise<number> =>
  page.getByTestId(place).locator('.xterm-screen').first().evaluate((screen, terminal) => {
    const cols = (window as unknown as World).__terminals.cols[terminal];
    return cols ? (2 * screen.clientWidth) / cols : 0;
  }, id);
