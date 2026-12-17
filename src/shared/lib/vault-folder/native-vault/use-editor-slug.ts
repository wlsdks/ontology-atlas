import { useMemo } from 'react';

import { useHeldAnswer } from '@/shared/lib/open-vault/use-held-answer';

import { editorSlug } from './tauri-vault-edit';

/** The scope the held answer lives in: a slug depends on its title alone, never on the folder. */
const SLUG_SCOPE = 'editor-slug';

export interface EditorSlugState {
  /** The editor's slug of the current title; `null` while Rust has not answered for it. */
  slug: string | null;
  /** The last slug Rust answered, the current title's or an older one's, to draw while it asks. */
  shown: string;
  /** Rust failed to answer for the current title. */
  failed: boolean;
}

/**
 * The bare name Rust's editor makes of `title`, asked once per keystroke; an older title's answer
 * is never shown as the current one's. An empty title is the empty slug without asking.
 */
export function useEditorSlug(title: string): EditorSlugState {
  const input = title.trim() ? title : null;
  const ask = useMemo(() => (input === null ? null : () => editorSlug(input)), [input]);
  const { held } = useHeldAnswer({ input, scope: SLUG_SCOPE, ask });
  if (input === null) return { slug: '', shown: '', failed: false };
  const shown = held?.status === 'answered' ? held.value : '';
  if (held?.input !== input) return { slug: null, shown, failed: false };
  return held.status === 'answered' ? { slug: held.value, shown, failed: false } : { slug: null, shown, failed: true };
}
