import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { figureGroups } from './unknown-figures';

/**
 * The For you rows as a Markdown checklist, one heading per concept, for a meeting or a message.
 * A reserved document without a note stands as `reservedLine`.
 */
export function questionsChecklist(
  rows: readonly RecordedUnknown[],
  titleOf: (slug: string) => string,
  reservedLine: string,
): string {
  return figureGroups(rows, 'forYou')
    .map((group) => [
      `## ${titleOf(group.slug)}`,
      '',
      ...group.rows.map((row) => `- [ ] ${row.statement.trim() || reservedLine}`),
    ].join('\n'))
    .join('\n\n');
}
