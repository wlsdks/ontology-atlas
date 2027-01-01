import type { KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { pickGitKey, type AccountSignIn } from '@/shared/lib/git/accounts';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { wordsOf, type AccountDraft } from '../model/account-draft';
import { signInKey } from './sign-in-words';

const WAYS: readonly AccountSignIn['kind'][] = ['computer', 'key', 'saved'];
const QUIET = 'text-body text-[color:var(--color-text-secondary)]';

/** What an account is: its email, and the rest as it was filled in until the person asks for it. */
export function AccountFields({ draft, filled, asksAddress, onWrite, onEnter }: {
  draft: AccountDraft;
  filled: { name: string | null; host: string | null };
  /** A key needs the SSH address of the open repository. */
  asksAddress: boolean;
  onWrite: (draft: AccountDraft) => void;
  onEnter: () => void;
}) {
  const t = useTranslations('atlasGit.account');
  const words = wordsOf(draft, filled);
  const isWhole = draft.isWhole || filled.name === null;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || isImeComposing(event)) return;
    event.preventDefault();
    onEnter();
  };
  const field = (part: 'email' | 'name' | 'label' | 'user' | 'host' | 'address', value: string) => (
    <Input
      leads
      label={t(`field.${part}`)}
      data-testid={`git-account-${part}`}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      value={value}
      onChange={(event) => onWrite({ ...draft, [part]: event.target.value })}
      onKeyDown={onKeyDown}
      className="min-w-0"
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {field('email', draft.email)}
      {isWhole ? (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
            {field('name', words.name)}
            {field('label', words.label)}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-body text-[color:var(--color-text-secondary)]">{t('field.way')}</span>
            <SegmentedControl
              ariaLabel={t('field.way')}
              testId="git-account-way"
              fill
              value={draft.by}
              options={WAYS.map((by) => ({ value: by, label: t(signInKey(by)) }))}
              onChange={(by) => onWrite({ ...draft, by })}
            />
          </div>
          {draft.by === 'computer' ? <p className={QUIET}>{t('wayDefaultIs')}</p> : null}
          {draft.by === 'key' ? (
            <>
              <div className="flex items-center gap-3">
                <p data-testid="git-account-key" className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${draft.keyPath === null ? QUIET : 'font-mono text-label text-[color:var(--color-text-primary)]'}`}>{draft.keyPath ?? t('keyNone')}</p>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="git-account-pick-key"
                  onClick={() => void pickGitKey(t('keyPickTitle')).then((keyPath) => keyPath !== null && onWrite({ ...draft, keyPath }))}
                  className="shrink-0"
                >
                  {t('keyPick')}
                </Button>
              </div>
              <p data-testid="git-account-key-locked" className={QUIET}>{t('keyLocked')}</p>
              {asksAddress ? field('address', draft.address) : null}
            </>
          ) : null}
          {draft.by === 'saved' ? (
            <>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
                {field('user', draft.user)}
                {field('host', words.host)}
              </div>
              <p className={QUIET}>{t('waySavedIs')}</p>
            </>
          ) : null}
        </>
      ) : (
        <div className="flex items-center gap-3">
          <p data-testid="git-account-filled" className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${QUIET}`}>
            {words.label === '' ? t('filledNoLabel', { name: words.name, way: t(signInKey(draft.by)) }) : t('filled', { name: words.name, label: words.label, way: t(signInKey(draft.by)) })}
          </p>
          <Button size="sm" variant="outline" data-testid="git-account-whole" onClick={() => onWrite({ ...draft, isWhole: true })} className="shrink-0">
            {t('editFilled')}
          </Button>
        </div>
      )}
    </div>
  );
}
