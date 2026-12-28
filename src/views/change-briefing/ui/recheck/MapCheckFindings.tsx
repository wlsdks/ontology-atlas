import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

import type { RecheckMapCheck } from '../../model/use-recheck';
import { mapCheckAddress } from './map-check-address';

const NEXT_STEP = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'flex-none border-[color:var(--color-border-soft)]' });

/** What the last finished map check adds to To recheck: when it ran and what it left out, above the groups only it finds. */
export function MapCheckFindings({ mapCheck, children }: { mapCheck: RecheckMapCheck; children: ReactNode }) {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const { found, scheduleId } = mapCheck;
  const address = mapCheckAddress(found, scheduleId);
  return <div data-testid="recheck-map-check" data-state={found.state} className="space-y-4">
    {found.state === 'reading' ? <p role="status" className="text-body text-[color:var(--color-text-tertiary)]">{t('checkReading')}</p> : null}
    {found.state === 'none' ? <NextStep sentence={t('checkNone')} address={address} label={scheduleId ? t('openAutomations') : t('scheduleCheck')} /> : null}
    {found.state === 'failed' ? <NextStep sentence={t('checkFailed')} address={address} label={t('openAutomations')} /> : null}
    {found.state === 'newer' ? <p className="max-w-[72ch] text-body text-[color:var(--color-text-secondary)]">{t('checkNewer')}</p> : null}
    {found.state === 'ready' ? <>
      <div className="flex flex-row items-center gap-6">
        <div className="min-w-0 space-y-1 text-label text-[color:var(--color-text-tertiary)]">
          <p>{t('checkFrom', { date: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(found.checkedAt)) })}</p>
          <LeftOut found={found} />
        </div>
        <Link {...address} data-testid="recheck-map-check-next" className={cn(NEXT_STEP, 'ml-auto')}>{t('openAutomations')}</Link>
      </div>
      {children}
    </> : null}
  </div>;
}

/** What the last check did not say of the folder, so its groups are not taken for all of it. */
export function LeftOut({ found }: { found: Extract<RecheckMapCheck['found'], { state: 'ready' }> }) {
  const t = useTranslations('changeBriefing.recheck');
  return <>
    {found.notDated > 0 ? <p>{t('checkPartial', { count: found.notDated })}</p> : null}
    {found.partlyListed ? <p>{t('checkPartlyListed')}</p> : null}
    {found.tooMany ? <p>{t('checkTooMany')}</p> : null}
  </>;
}

function NextStep({ sentence, address, label }: { sentence: string; address: AppAddress; label: string }) {
  return <div className="flex flex-row items-center gap-6">
    <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)]">{sentence}</p>
    <Link {...address} data-testid="recheck-map-check-next" className={NEXT_STEP}>{label}</Link>
  </div>;
}
