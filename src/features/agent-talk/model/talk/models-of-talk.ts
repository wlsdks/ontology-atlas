import type { TalkModel, TalkModelsOffered } from '@/shared/contract/task-asks';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

import type { TalkChoice, TalkSessionChoices } from '../session-choices/talk-session-choices';
import { talkProgramOf } from './program-of-talk';

type ModelsOfTalk = TalkSessionChoices['models'];

/** No model is named, so the person's own settings of the program say which one answers. */
export const NO_MODEL_NAMED = 'the-persons';

/** What a program offers a conversation. */
export interface ModelsOffer {
  models: ModelsOfTalk;
  answers: TalkChoice | null;
  /** How long the model can think that answers where none is named. */
  efforts: readonly string[];
}

/** What Claude Code documents for `--effort`; a model without one of them takes the next lower it has. */
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
/** The names Claude Code itself documents for `--model`; each takes its newest of that kind. */
export const CLAUDE_MODELS: ModelsOfTalk = ['opus', 'sonnet', 'haiku', 'fable'].map((id) => ({ id, name: `${id[0]!.toUpperCase()}${id.slice(1)}`, description: null, efforts: CLAUDE_EFFORTS }));
/** What is known before the program is asked. Codex has other ones for each account, and says which. */
export const OFFERED_UNASKED: Readonly<Record<TalkProgramId, ModelsOffer>> = {
  'claude-code': { models: CLAUDE_MODELS, answers: null, efforts: CLAUDE_EFFORTS },
  codex: { models: [], answers: null, efforts: [] },
};

export const tellsItsModels = (program: TalkProgramId): boolean => program === 'codex';

const choiceOf = ({ id, name, efforts }: TalkModel): TalkChoice => ({ id, name, efforts, description: null });

export const modelsOffered = ({ models, answers }: TalkModelsOffered): ModelsOffer =>
  ({ models: models.map(choiceOf), answers: answers && choiceOf(answers), efforts: answers?.efforts ?? [] });

export function modelsOfRuntime(runtimeId: string): ModelsOfTalk {
  const program = talkProgramOf(runtimeId);
  return program === null ? [] : OFFERED_UNASKED[program].models;
}
