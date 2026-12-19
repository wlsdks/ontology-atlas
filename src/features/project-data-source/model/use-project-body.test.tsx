import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const vault = vi.hoisted(() => ({
  manifest: null as unknown,
  fileHandles: new Map<string, { getFile: () => Promise<{ text: () => Promise<string> }> }>(),
}));

vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => vault,
  projectNoteOfManifest: (_manifest: unknown, slug: string) =>
    slug === 'missing' ? null : { doc: { slug: `projects/${slug}` } },
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-note-texts', () => ({
  readNoteText: async (text: string) => ({ body: text.split('---\n').pop() ?? '' }),
}));

import { useProjectBody } from './use-project-body';

describe('project body', () => {
  it('a project with no note is settled on its first render, with no body', () => {
    const { result } = renderHook(() => useProjectBody('missing'));
    expect(result.current).toEqual({ body: null, settled: true });
  });

  it('reads the body of a project note, and is unsettled until it has', async () => {
    vault.fileHandles.set('projects/atlas', {
      getFile: async () => ({ text: async () => '---\ntitle: Atlas\n---\n\nThe map of the code.\n' }),
    });
    const { result } = renderHook(() => useProjectBody('atlas'));
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current).toEqual({ body: 'The map of the code.', settled: true }));
  });
});
