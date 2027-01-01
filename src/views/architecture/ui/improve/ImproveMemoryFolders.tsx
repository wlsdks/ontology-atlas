import { useFormatter, useTranslations } from 'use-intl';

import type { HarnessImproveFolderQuestion, HarnessImproveMemoryFolder } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { RowButton } from '@/shared/ui';

import { shortDate } from './improve-text';

/** The memory folders of this repository, to pick one from. Without a `question` one is picked already. */
export function ImproveMemoryFolders({
  folders,
  question = null,
  busy,
  onChoose,
}: {
  folders: HarnessImproveMemoryFolder[];
  question?: HarnessImproveFolderQuestion | null;
  busy: boolean;
  onChoose: (folderId: string) => void;
}) {
  const t = useTranslations('harnessImprove');
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-1.5" data-testid="harness-improve-folders">
      <p tabIndex={-1} data-asks={question !== null || undefined} className="max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)] focus:outline-hidden">
        {t(question === null || question === 'several' ? 'folders.title' : `folders.${question}`, { count: folders.length })}
      </p>
      <ul className="flex flex-col gap-0.5">
        {folders.map((folder) => (
          <li key={folder.id}>
            <RowButton
              active={folder.chosen}
              aria-pressed={folder.chosen}
              disabled={busy}
              data-testid="harness-improve-folder"
              onClick={() => onChoose(folder.id)}
              className="w-full text-left"
            >
              <span className="min-w-0 break-all font-mono text-label">
                {t('folders.row', {
                  path: folder.path,
                  count: folder.notes,
                  date: folder.changedAtMs === null ? '—' : shortDate(format, folder.changedAtMs),
                })}
              </span>
            </RowButton>
          </li>
        ))}
      </ul>
    </div>
  );
}
