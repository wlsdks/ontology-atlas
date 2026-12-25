import type { Found, Look } from '@/shared/contract/projects-folder';
import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';

import type { FolderLook } from './use-folder-look';

export type WindowCase =
  /** Nothing to show yet; most folders are past it before a window is due. */
  | { kind: 'looking'; looked: number }
  /** It opens as one, with no question. */
  | { kind: 'as-one' }
  | { kind: 'list'; found: Found }
  | { kind: 'nothing'; found: Found }
  | { kind: 'inside'; name: string }
  | { kind: 'refused' }
  | { kind: 'gone' }
  | { kind: 'unanswered' }
  | { kind: 'barred'; isHome: boolean };

export function windowCase(picked: PickedProjects, { look, isUnanswered }: FolderLook): WindowCase {
  if ('barred' in picked) return picked.barred === null ? { kind: 'unanswered' } : { kind: 'barred', isHome: picked.barred === 'home-directory' };
  if (isUnanswered) return { kind: 'unanswered' };
  if (look === null) return { kind: 'looking', looked: 0 };
  return caseOfLook(look);
}

function caseOfLook(look: Look): WindowCase {
  switch (look.kind) {
    case 'whole':
    case 'one':
      return { kind: 'as-one' };
    case 'several':
      return { kind: 'list', found: look.found };
    case 'nothing':
      // Until the look is over, no project is only none so far.
      return look.found.stage.kind === 'done' ? { kind: 'nothing', found: look.found } : { kind: 'looking', looked: look.found.looked };
    case 'inside':
      return { kind: 'inside', name: look.name };
    case 'refused':
      return { kind: 'refused' };
    case 'gone':
      return { kind: 'gone' };
  }
}
