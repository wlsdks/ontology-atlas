import { keepUnsentWords, unsentWords } from '@/shared/lib/agent-chat/unsent-words';
import { parseStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { nextAgentPreference, taskAgentOf } from '@/shared/lib/started-work/task-agents';

import type { StartBox } from './start-boxes';

const PLACE = 'start-work';

/** All that decides where the sentence goes stays with it: without one of them it would start somewhere the person did not choose. */
export const KEPT_PARTS = ['text', 'takes', 'project', 'branch', 'startsFrom', 'goesOnWith', 'opensTerminalOnly', 'agent', 'account', 'place', 'model', 'rules'] as const;

export type KeptStart = Pick<StartBox, (typeof KEPT_PARTS)[number]>;

type Stored = Record<string, unknown>;
const isText = (value: unknown): value is string => typeof value === 'string';
const partsOf = (stored: unknown): Stored => (typeof stored === 'object' && stored !== null ? (stored as Stored) : {});
const textOr = (value: unknown, otherwise: string | null = null): string | null => (isText(value) ? value : otherwise);

function takesOf(stored: unknown): StartBox['takes'] {
  const { ticket, repository, project } = partsOf(stored);
  return isText(ticket) && isText(repository) && isText(project) ? { ticket, repository, project } : null;
}

function startsFromOf(stored: unknown): StartBox['startsFrom'] {
  const { kind, reference } = partsOf(stored);
  if (kind === 'automatic') return { kind };
  return kind === 'branch' && isText(reference) ? { kind, reference } : null;
}

function placeOf(stored: unknown): StartBox['place'] {
  const { slug, title, folder } = partsOf(stored);
  return isText(slug) && isText(title) && isText(folder) ? { slug, title, folder } : null;
}

function rulesOf(stored: unknown): StartBox['rules'] {
  const { kind, number } = partsOf(stored);
  if (kind === 'folder') return { kind };
  return kind === 'version' && typeof number === 'number' ? { kind, number } : null;
}

/** What a person wrote and chose for a new task and did not start before Atlas ended. What reads as nothing known is as in an empty box. */
export function readKeptStart(): KeptStart | null {
  const stored = partsOf(parseStoredJson(unsentWords(PLACE)));
  if (!isText(stored.text)) return null;
  const takes = takesOf(stored.takes);
  return {
    text: stored.text,
    takes,
    project: textOr(stored.project, takes?.project),
    branch: textOr(stored.branch),
    startsFrom: startsFromOf(stored.startsFrom),
    goesOnWith: textOr(stored.goesOnWith),
    opensTerminalOnly: stored.opensTerminalOnly === true,
    agent: taskAgentOf(stored.agent) ?? nextAgentPreference.read(),
    account: textOr(stored.account),
    place: placeOf(stored.place),
    model: textOr(stored.model),
    rules: rulesOf(stored.rules),
  };
}

export function keepStart(box: KeptStart): void {
  keepUnsentWords(PLACE, box.text.trim() === '' ? '' : JSON.stringify(Object.fromEntries(KEPT_PARTS.map((part) => [part, box[part]]))));
}
