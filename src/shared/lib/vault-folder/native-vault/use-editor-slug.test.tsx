import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const answers = vi.hoisted(() => new Map<string, (slug: string) => void>());
vi.mock('./tauri-vault-edit', () => ({
  editorSlug: (title: string) => new Promise<string>((answer) => answers.set(title, answer)),
}));

import { useEditorSlug } from './use-editor-slug';

describe('useEditorSlug', () => {
  it('answers an empty title at once and never shows an older title as the current one', async () => {
    const { result, rerender } = renderHook(({ title }) => useEditorSlug(title), { initialProps: { title: '  ' } });
    expect(result.current).toEqual({ slug: '', shown: '', failed: false });

    rerender({ title: 'Pay' });
    rerender({ title: 'Pay by card' });
    await act(async () => answers.get('Pay')?.('pay'));
    expect(result.current.slug).toBeNull();
    expect(result.current.shown).toBe('');

    await act(async () => answers.get('Pay by card')?.('pay-by-card'));
    expect(result.current).toEqual({ slug: 'pay-by-card', shown: 'pay-by-card', failed: false });
  });
});
