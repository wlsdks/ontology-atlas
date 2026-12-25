import type { FileText, Line, Row, Shows } from '@/shared/contract/work-changes';

export const lineOf = (change: Line['change'], before: number | null, after: number | null, text: string, cut: number | null = null): Row => ({ kind: 'line', line: { before, after, change, text, cut, end: 'lf' } });

/** Rows from a drawing: ` text`, `+text` and `-text`, numbered from the first line. */
export function rowsOf(drawing: readonly string[]): Row[] {
  let [before, after] = [0, 0];
  return drawing.map((each) => {
    const [sign, text] = [each[0], each.slice(1)];
    if (sign === '+') return lineOf('added', null, (after += 1), text);
    if (sign === '-') return lineOf('removed', (before += 1), null, text);
    return lineOf('same', (before += 1), (after += 1), text);
  });
}

export const same = (count: number, name = 'line'): string[] => Array.from({ length: count }, (_, index) => ` ${name} ${index + 1}`);

export const fileOf = (shows: Shows | readonly Row[], patch: Partial<Omit<FileText, 'shows'>> = {}): FileText => ({
  since: 'a'.repeat(40),
  how: { kind: 'edited' },
  changedAt: '2026-12-25T00:00:00.000Z',
  shows: 'kind' in shows ? shows : { kind: 'rows', rows: [...shows], added: 0, removed: 0, encoding: 'utf8' },
  ...patch,
});
