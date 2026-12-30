import type { FileRead, FileText, StartedWorkFileOutput } from '@/shared/contract/work-changes';
import type { Reply } from '@/shared/lib/atlas-client/call';

import type { TaskChangesRead } from './changes-reader';

/** What the page holds of the open file. Its text lives here alone, while the file is open. */
export type FileAnswer = { is: 'text'; file: FileText } | { is: 'noLonger' } | { is: 'folderGone' } | { is: 'failed' };

export function answerOf(reply: Reply<StartedWorkFileOutput>): FileAnswer {
  if (reply.kind === 'failed' || reply.value.kind !== 'asked') return { is: 'failed' };
  return fileAnswerOf(reply.value.answer);
}

export function fileAnswerOf(answer: FileRead): FileAnswer {
  if (answer.kind === 'read') return { is: 'text', file: answer.file };
  if (answer.kind === 'no-longer-changed') return { is: 'noLonger' };
  return { is: answer.kind === 'not-read' && answer.why === 'gone' ? 'folderGone' : 'failed' };
}

export type SinceRead = 'changedAgain' | 'noLonger' | 'folderGone';

/**
 * What happened to the file since its text was read, by the list. `listThen` is the list as it stood at that
 * moment: the text may be the newer of the two, and then the list has nothing to say yet.
 */
export function sinceRead({ since, how, changedAt }: FileText, path: string, listThen: TaskChangesRead | null, list: TaskChangesRead | null): SinceRead | null {
  if (list?.kind === 'not-read') return list.why === 'gone' ? 'folderGone' : null;
  if (list?.kind !== 'read') return null;
  const listed = list.files.find((file) => file.path === path);
  const isListNewer = list !== listThen;
  if (!listed) return isListNewer ? 'noLonger' : null;
  if (listed.changedAt !== null && changedAt !== null && Date.parse(listed.changedAt) > Date.parse(changedAt)) return 'changedAgain';
  const isOther = list.since !== since || (listed.how.kind === 'deleted') !== (how.kind === 'deleted');
  return isListNewer && isOther ? 'changedAgain' : null;
}
