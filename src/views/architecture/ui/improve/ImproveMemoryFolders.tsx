import { useFormatter, useTranslations } from 'use-intl';

import type { HarnessImproveMemoryFolder } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { RowButton } from '@/shared/ui';

import { shortDate } from './improve-text';

/** The memory folders of this repository, to pick one from. Rust picks a lone one itself, unless a place that may hold another was not read. */
export function ImproveMemoryFolders({
  folders,
  chosenIsMissing = false,
  busy,
  onChoose,
}: {
  folders: HarnessImproveMemoryFolder[];
  chosenIsMissing?: boolean;
  busy: boolean;
  onChoose: (folderId: string) => void;
}) {
  const t = useTranslations('harnessImprove');
  const format = useFormatter();
  const isPicked = folders.some((folder) => folder.chosen);
  const title = chosenIsMissing ? 'folders.chosenNotFound' : folders.length === 1 ? 'folders.othersUnread' : 'folders.title';
  return (
    <div className="flex flex-col gap-1.5" data-testid="harness-improve-folders">
      <p tabIndex={-1} data-asks={isPicked ? undefined : true} className="max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)] focus:outline-hidden">
        {t(title, { count: folders.length })}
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
