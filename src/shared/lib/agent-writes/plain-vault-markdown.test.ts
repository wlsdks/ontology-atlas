import { describe, expect, it } from 'vitest';

import { isPlainVaultMarkdown } from './plain-vault-markdown';

/** As the API-key agent's no-card check calls it, splitting the proposal's path on `/` only. */
const plain = (path: string) => isPlainVaultMarkdown(path.split('/'));

describe('plain vault Markdown', () => {
  it('passes an ordinary note at any slash depth', () => {
    expect(plain('capabilities/payment.md')).toBe(true);
    expect(plain('notes/2026/review.md')).toBe(true);
  });

  it.each([
    'capabilities\\CLAUDE.md',
    'capabilities\\AGENTS.override.md',
    'capabilities\\.github\\x.md',
    'capabilities\\..\\outside.md',
    'notes\\\\double.md',
  ])('reads %s as Windows does, folder by folder, and refuses it', (path) => {
    expect(plain(path)).toBe(false);
  });

  it('passes a backslash path that names an ordinary note', () => {
    expect(plain('capabilities\\payment.md')).toBe(true);
  });
});
