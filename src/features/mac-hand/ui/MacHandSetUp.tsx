import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { HandState } from '../model/fold-hand-state';
import { macosNoticeOf } from '../model/hand-standing';
import { useHandPress } from '../model/use-hand-press';
import { useAppInSentence } from '../model/use-hand-words';
import { HandFailure } from './HandFailure';
import { PermissionSteps } from './PermissionSteps';

/** The one step in macOS that everything else waits for, and a plain line once it is done. */
export function MacHandSetUp({ state }: { state: HandState }) {
  const t = useTranslations('macHand.permission');
  const inSentence = useAppInSentence();
  const { press, pressing, failure } = useHandPress();
  const notice = macosNoticeOf(state);
  // No press in macOS helps a build whose helper would not answer it.
  if (state.trouble === 'atlas-not-signed') return null;
  if (notice === null) {
    return !state.switch.isOn ? null : (
      <p role="status" data-testid="mac-hand-ready" className="flex items-center gap-2 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
        <Check aria-hidden size={ICON_SIZE.md} className="shrink-0 text-[color:var(--color-status-success)]" />
        {t('ready')}
      </p>
    );
  }
  const missing = notice === 'missing' ? inSentence(state.picks.find(({ permission }) => permission === 'this-app-not') ?? { name: '' }) : null;
  const ofApp = { app: missing?.app ?? '', josa: missing?.object ?? '' };
  const isKnown = notice !== 'unchecked';
  return (
    <div className="flex flex-col gap-2">
      <section
        data-testid="mac-hand-permission"
        data-permission={notice}
        className={cn(
          'flex items-center justify-between gap-6 rounded-panel border p-5 @max-[40rem]/page:flex-col @max-[40rem]/page:items-start @max-[40rem]/page:gap-4',
          isKnown ? 'border-[color:var(--color-amber-source-a25)] bg-[color:var(--color-amber-source-a08)]' : 'border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]',
        )}
      >
        <div className="min-w-0 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
          <h3 className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{notice === 'missing' ? t('missing.title', ofApp) : t(`${notice}.title`)}</h3>
          <p className="mt-1">{notice === 'missing' ? t('missing.detail', ofApp) : t(`${notice}.detail`)}</p>
          {notice === 'setUp' || notice === 'gone' ? <PermissionSteps isListAddedTo={state.isListAddedTo} className="mt-3" /> : null}
          {isKnown ? <p className="mt-2">{t('keepOff')}</p> : null}
        </div>
        <Button className="shrink-0" data-testid="mac-hand-permission-ask" busy={pressing === 'permission'} onClick={() => void press('permission', () => offerAndPress('hand_permission_ask', {}))}>{t('ask')}</Button>
      </section>
      <HandFailure sentence={failure} />
    </div>
  );
}
