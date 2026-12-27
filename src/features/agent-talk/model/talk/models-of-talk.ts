import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

import type { TalkSessionChoices } from '../session-choices/talk-session-choices';
import { talkProgramOf } from './program-of-talk';

/** The names Claude Code itself documents for `--model`; each takes its newest of that kind. */
const CLAUDE_MODELS: TalkSessionChoices['models'] = ['opus', 'sonnet', 'haiku', 'fable'].map((id) => ({ id, name: `${id[0]!.toUpperCase()}${id.slice(1)}`, description: null }));
/** Codex documents no name that takes its newest, so it runs with the model of the person's own settings. */
export const MODELS_OF_TALK: Readonly<Record<TalkProgramId, TalkSessionChoices['models']>> = { 'claude-code': CLAUDE_MODELS, codex: [] };

export function modelsOfRuntime(runtimeId: string): TalkSessionChoices['models'] {
  const program = talkProgramOf(runtimeId);
  return program === null ? [] : MODELS_OF_TALK[program];
}
