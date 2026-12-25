import { useTranslations } from 'use-intl';

import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { Button, Dialog } from '@/shared/ui';

const TITLE_ID = 'all-projects-ends-title';

/** Asked before another project opens while an agent works in the conversation that ends with it. */
export function EndsChatQuestion({ name, onStay, onOpen }: { name: string | null; onStay: () => void; onOpen: () => void }) {
  const t = useTranslations('projects.all');
  const held = useHeldValue(name) ?? '';
  return (
    <Dialog open={name !== null} onClose={onStay} role="alertdialog" labelledBy={TITLE_ID} size="sm" testId="all-projects-ends-chat">
      <h2 id={TITLE_ID} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('endsTitle', { name: held })}</h2>
      <p className="mt-3 text-body leading-body text-[color:var(--color-text-secondary)]">{t('endsBody')}</p>
      {/* The answer that loses nothing stands first, so the keyboard starts on it. */}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onStay}>{t('stay')}</Button>
        <Button variant="primary" onClick={onOpen}>{t('open')}</Button>
      </div>
    </Dialog>
  );
}
