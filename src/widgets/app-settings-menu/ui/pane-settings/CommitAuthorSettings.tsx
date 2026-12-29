import { useTranslations } from 'use-intl';

import { CommitNameFields, CommitNameLine, useCommitName } from '@/features/commit-author';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Chip } from '@/shared/ui/controls/controls';

import { DETAIL_TOGGLE_CHIP, SettingsRow } from '../settings-primitives';

const CHANGE = 'app-settings-commit-author-change';

/** Whose name the commits of the open folder carry, as in the panel at the end of Git's bar. Nothing stands here outside a repository. */
export function CommitAuthorSettings({ vaultPath }: { vaultPath: string }) {
  const t = useTranslations('atlasGit.account');
  const name = useCommitName(vaultPath, null);
  const intent = useFocusIntent();
  const { identity, isMissing, isChanging, said } = name;
  if (identity === null) return null;
  const backToRow = () => intent.focus(() => document.querySelector<HTMLElement>(`[data-testid="${CHANGE}"]`));
  return (
    <div>
      <SettingsRow
        testId="app-settings-commit-author"
        settingId="folder-commit-author"
        label={t('author')}
        caption={isMissing ? undefined : `${identity.name} ${identity.email}`}
        control={
          isMissing || isChanging ? null : (
            <Chip size="lg" tone="secondary" data-testid={CHANGE} onClick={name.change} className={DETAIL_TOGGLE_CHIP}>
              {t('change')}
            </Chip>
          )
        }
      />
      {isMissing || isChanging ? (
        <div className="px-4 pb-4">
          <CommitNameFields
            name={name}
            onCancel={() => {
              name.cancel();
              backToRow();
            }}
            onSet={backToRow}
          />
        </div>
      ) : said?.kind === 'set' ? (
        <div className="px-4 pb-3"><CommitNameLine name={name} onChange={name.change} /></div>
      ) : null}
    </div>
  );
}
