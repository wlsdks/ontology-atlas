import type { TalkModelsOffered } from '@/shared/contract/task-asks';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

import type { TalkSessionChoices } from '../session-choices/talk-session-choices';
import { talkProgramOf } from './program-of-talk';

type ModelsOfTalk = TalkSessionChoices['models'];

/** The names Claude Code itself documents for `--model`; each takes its newest of that kind. */
const CLAUDE_MODELS: ModelsOfTalk = ['opus', 'sonnet', 'haiku', 'fable'].map((id) => ({ id, name: `${id[0]!.toUpperCase()}${id.slice(1)}`, description: null }));
/** What is known before the program is asked. Codex has other ones for each account, and says which. */
export const MODELS_OF_TALK: Readonly<Record<TalkProgramId, ModelsOfTalk>> = { 'claude-code': CLAUDE_MODELS, codex: [] };

export const tellsItsModels = (program: TalkProgramId): boolean => program === 'codex';

export const modelsOffered = ({ models }: TalkModelsOffered): ModelsOfTalk => models.map(({ id, name }) => ({ id, name, description: null }));

export function modelsOfRuntime(runtimeId: string): ModelsOfTalk {
  const program = talkProgramOf(runtimeId);
  return program === null ? [] : MODELS_OF_TALK[program];
}
