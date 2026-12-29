import { describe, expect, it } from 'vitest';

import { documentAnswersIn } from '../../../scripts/design/look/source-text-program.mjs';
import { readDocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';
import type { TauriInvoke } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

const STAMP = "(a person's answer, 2026-12-22)";
const FILES = {
  'domains/shop.md': `---\nkind: domain\n---\n환불은 주문을 닫는다. ${STAMP}\n\n## Uncertainty\n- Who approves?\n  The shop. ${STAMP}\n`,
  'wiki/page.md': '---\nkind: document\n---\n## Uncertainty\n- Who?\n',
};

/** An invoke answered by the app's own reader from `FILES`, recording what it is sent. */
function readerInvoke() {
  const calls: { command: string; args?: Record<string, unknown> }[] = [];
  const invoke = (async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    return documentAnswersIn(FILES, String(args?.slug));
  }) as TauriInvoke;
  return { invoke, calls };
}

describe('readDocumentAnswers', () => {
  it('asks for one document by root and slug, and returns the shape the app reads it in', async () => {
    const { invoke, calls } = readerInvoke();
    await expect(readDocumentAnswers('/vault', 'domains/shop', invoke)).resolves.toEqual({
      questions: [{ line: 7, statement: 'Who approves?' }],
      passages: [
        { line: 4, text: '환불은 주문을 닫는다.', marks: [], stamp: STAMP, under: null },
        { line: 8, text: 'The shop.', marks: [], stamp: STAMP, under: 'Who approves?' },
      ],
    });
    expect(calls).toEqual([{ command: 'document_answers', args: { rootPath: '/vault', slug: 'domains/shop' } }]);
  });

  it('answers null for a document the folder does not read, and without the installed app', async () => {
    const { invoke } = readerInvoke();
    await expect(readDocumentAnswers('/vault', 'domains/gone', invoke)).resolves.toBeNull();
    await expect(readDocumentAnswers('/vault', 'wiki/page', invoke)).resolves.toBeNull();
    await expect(readDocumentAnswers('/vault', 'domains/shop')).resolves.toBeNull();
  });
});
