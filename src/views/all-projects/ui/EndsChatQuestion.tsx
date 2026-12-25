import { useTranslations } from 'use-intl';

import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { Button, Dialog } from '@/shared/ui';

const TITLE_ID = 'all-projects-ends-title';

export interface EndingChat {
  /** The project to open. */
  opens: string;
  /** Where the conversation is that would end. */
  endsIn: string;
  waits: boolean;
}

/** Asked before another project opens while an agent has work in the conversation that ends with it. */
export function EndsChatQuestion({ ending, onStay, onOpen }: { ending: EndingChat | null; onStay: () => void; onOpen: () => void }) {
  const t = useTranslations('projects.all');
  const held = useHeldValue(ending);
  return (
    <Dialog open={ending !== null} onClose={onStay} role="alertdialog" labelledBy={TITLE_ID} size="sm" testId="all-projects-ends-chat">
      <h2 id={TITLE_ID} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('endsTitle', { name: held?.opens ?? '' })}</h2>
      <p className="mt-3 text-body leading-body text-[color:var(--color-text-secondary)]">{t(held?.waits ? 'endsWaits' : 'endsWorks', { name: held?.endsIn ?? '' })}</p>
      {/* The answer that loses nothing stands first and strongest, so the keyboard starts on it. */}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="primary" onClick={onStay}>{t('stay')}</Button>
        <Button variant="ghost" onClick={onOpen}>{t('open')}</Button>
      </div>
    </Dialog>
  );
}
