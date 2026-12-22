import { describe, expect, it } from 'vitest';

import { readForYouRowCount, readForYouRows, type ForYouVaultRows } from './tauri-for-you';
import type { TauriInvoke } from './tauri-vault-runtime';

interface Call {
  command: string;
  args?: Record<string, unknown>;
}

/** An invoke that answers `answers[command]` and records every command it is sent. */
function recordingInvoke(answers: Record<string, unknown>): { invoke: TauriInvoke; calls: Call[] } {
  const calls: Call[] = [];
  const invoke = (async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    if (!(command in answers)) throw new Error(`unexpected command: ${command}`);
    return answers[command];
  }) as TauriInvoke;
  return { invoke, calls };
}

describe('readForYouRows', () => {
  it('asks the folder reader by its root path and the reader\'s language, and returns its rows', async () => {
    const answer: ForYouVaultRows = {
      kept: [{ slug: 'domains/billing', note: null, questions: [{ line: 9, statement: 'Who approves?' }], name: '결제', domain: null }],
      questions: [{ slug: 'capabilities/import', line: 7, statement: 'Stop on a bad row?', name: '가져오기', domain: '결제' }],
      documents: [
        {
          slug: 'capabilities/import',
          definition: '주문 파일을 읽는다.',
          excludes: ['환불'],
          includes: [],
          unverified: [{ line: 8, statement: '한 번 실행한다.' }],
          path: 'src/import.ts',
          readingChars: 22,
        },
      ],
    };
    const { invoke, calls } = recordingInvoke({ for_you_rows: answer });
    await expect(readForYouRows('/vault', 'ko', undefined, invoke)).resolves.toEqual(answer);
    expect(calls).toEqual([{ command: 'for_you_rows', args: { rootPath: '/vault', locale: 'ko', answered: [] } }]);
  });

  it('names the answered documents it wants described beside the rows', async () => {
    const { invoke, calls } = recordingInvoke({ for_you_rows: { kept: [], questions: [], documents: [] } });
    await readForYouRows('/vault', 'en', ['capabilities/import'], invoke);
    expect(calls).toEqual([{ command: 'for_you_rows', args: { rootPath: '/vault', locale: 'en', answered: ['capabilities/import'] } }]);
  });

  it('asks for the count alone by the same root path', async () => {
    const { invoke, calls } = recordingInvoke({ for_you_row_count: 2 });
    await expect(readForYouRowCount('/vault', invoke)).resolves.toBe(2);
    expect(calls).toEqual([{ command: 'for_you_row_count', args: { rootPath: '/vault' } }]);
  });

  it('answers null without the installed app', async () => {
    await expect(readForYouRows('/vault', 'en')).resolves.toBeNull();
    await expect(readForYouRowCount('/vault')).resolves.toBeNull();
  });
});
