import { useTranslations } from 'use-intl';

import type { PendingPermission } from '@/features/agent-talk';
import { firstPress } from '@/shared/lib/first-press';
import { controlClass } from '@/shared/ui/control-class';

/** What the agent itself offers beside yes and no, in the words it was offered in, and how long it keeps it. */
export function PermissionOffer({ offer, onTake }: { offer: NonNullable<PendingPermission['offer']>; onTake: () => void }) {
  const t = useTranslations('agentTalk.talk.offer');
  const names = offer.kind === 'rules' ? offer.rules : offer.kind === 'folders' ? offer.folders : [];
  const lasts = t(`lasts.${offer.lasts}`);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <button
        type="button"
        data-testid="talk-permission-offer"
        data-offer={offer.kind}
        onClick={firstPress(onTake)}
        className={controlClass({ shape: 'card', size: 'sm', tone: 'secondary', hoverBorder: 'strong', hoverInk: 'strong', className: 'shrink-0' })}
      >
        {t(offer.kind === 'folders' && names.length > 1 ? 'foldersMany' : offer.kind)}
      </button>
      <p data-testid="talk-permission-offer-covers" className="min-w-0 wrap-anywhere text-label leading-label text-[color:var(--color-text-tertiary)]">
        {names.length > 0 ? t('covers', { names: names.join(' · '), lasts }) : lasts}
      </p>
    </div>
  );
}
