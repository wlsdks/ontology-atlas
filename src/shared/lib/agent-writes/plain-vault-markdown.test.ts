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

  it('keeps its own hidden-character rule, which is narrower than the one for connector text', () => {
    expect(plain('notes/pay\u200Bment.md')).toBe(false);
    for (const character of ['\u3164', '\uFE0F', '\u2800']) expect(plain(`notes/pay${character}ment.md`)).toBe(true);
  });

  it('passes a backslash path that names an ordinary note', () => {
    expect(plain('capabilities\\payment.md')).toBe(true);
  });
});
