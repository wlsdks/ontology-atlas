import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import type { NotShown, Row, TaskAskFileOutput } from '@/shared/contract/task-asks';

/** What is known of the file that an agent asks to write whole. `late`: it could not be read in the time a person waits. */
export type AskedFile = Exclude<TaskAskFileOutput, { kind: 'not-asked' }> | { kind: 'late' };

/** How the title names what the agent wants: `writes` as long as nobody knows whether the file is there. */
export type WritesHow = 'creates' | 'overwrites' | 'writes';
export type EffectWords =
  | 'onlyBreaks' | 'allGoes' | 'someGoes' | 'onlyComes' | 'onlyGoes' | 'emptiesAll' | 'sameText'
  | 'newFile' | 'newEmptyFile' | 'wasEmpty' | 'goesUnseen' | 'emptiesUnseen' | 'mayGo';
export type WhyUnseen = NotShown | 'too-many-lines' | 'late';

export interface WriteEffect {
  how: WritesHow;
  says: EffectWords;
  /** Lines there now, those that go and those that come. */
  all: number;
  gone: number;
  come: number;
  /** Both texts by lines; `null` where only the new one is shown. */
  rows: readonly Row[] | null;
  /** Lines go that the newest commit does not have, so Git cannot give them back; `null`: Git did not say. */
  isLastCopy: boolean | null;
  /** Why nobody can see here what goes. */
  why: WhyUnseen | null;
}

const lineCount = (text: string): number => (text === '' ? 0 : text.replace(/\n$/, '').split('\n').length);

/** What allowing the write does to the file. O(rows). */
export function effectOf(text: string, file: AskedFile): WriteEffect {
  const come = lineCount(text);
  const plain = { all: 0, gone: 0, come, rows: null, isLastCopy: false, why: null };
  const unseen = (why: WhyUnseen, isThere: boolean): WriteEffect =>
    ({ ...plain, why, how: isThere ? 'overwrites' : 'writes', says: !isThere ? 'mayGo' : come === 0 ? 'emptiesUnseen' : 'goesUnseen' });
  if (file.kind === 'late') return unseen('late', false);
  // Of a name that may hold a secret, and of a file outside, Rust does not say whether it is there.
  if (file.kind === 'not-shown') return unseen(file.why, file.why === 'binary' || file.why === 'too-large');
  if (file.kind === 'new') return { ...plain, how: 'creates', says: come === 0 ? 'newEmptyFile' : 'newFile' };
  const { lines: all, shows } = file;
  if (shows === null) return { ...plain, how: 'overwrites', says: 'sameText' };
  if (shows.kind !== 'rows') return { ...unseen('too-many-lines', true), isLastCopy: lacksCommit(file) };
  const { added, removed, rows } = shows;
  const whole = withWholeNewLines(rows, text);
  const isSameText = hasSameText(rows, whole);
  const says: EffectWords = added === 0 && removed === 0 ? 'sameText' : isSameText ? 'onlyBreaks'
    : all === 0 ? 'wasEmpty'
      : come === 0 ? 'emptiesAll'
        : removed === 0 ? 'onlyComes'
          : added === 0 ? 'onlyGoes'
            : removed === all ? 'allGoes' : 'someGoes';
  return { how: 'overwrites', says, all, gone: removed, come: added, rows: whole, isLastCopy: removed > 0 && !isSameText ? lacksCommit(file) : false, why: null };
}

const lacksCommit = ({ isCommitted }: Extract<AskedFile, { kind: 'there' }>) => (isCommitted === null ? null : !isCommitted);

/** Whether each line that goes comes again, with another line end alone. Two masked secrets read the same, so a line that `rows` tells otherwise than `whole` is no such line. O(rows). */
function hasSameText(rows: readonly Row[], whole: readonly Row[]): boolean {
  const linesOf = (of: readonly Row[], change: 'removed' | 'added') => of.flatMap((row) => (row.kind === 'line' && row.line.change === change ? [row.line] : []));
  const [gone, come, sent] = [linesOf(rows, 'removed'), linesOf(rows, 'added'), linesOf(whole, 'added')];
  return gone.length > 0 && gone.length === come.length && gone.every(({ text, cut }, at) => cut === null && text === come[at]!.text && text === sent[at]!.text);
}

/** Nothing the agent sent is left out: a line that Rust cut or masked is taken from the request itself. */
function withWholeNewLines(rows: readonly Row[], text: string): Row[] {
  const asked = text.split('\n');
  return rows.map((row) => {
    if (row.kind === 'gap' || row.line.change !== 'added') return row;
    const { line } = row;
    const whole = asked[line.after! - 1]!;
    return { kind: 'line', line: { ...line, cut: null, text: spelledOut(line.end === 'crlf' ? whole.replace(/\r$/, '') : whole) } };
  });
}

/** Whether an Allow could lose what nobody has seen or nobody can give back. */
export const mayLose = ({ isLastCopy, why }: WriteEffect): boolean => isLastCopy !== false || why !== null;
