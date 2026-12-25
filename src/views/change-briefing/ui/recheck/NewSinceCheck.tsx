import { useTranslations } from 'use-intl';
import { badgeClass } from '@/shared/ui/badge-class';

export function NewSinceCheck() {
  const t = useTranslations('changeBriefing.recheck');
  return <span className={badgeClass({ shape: 'tag', className: 'flex-none border border-[color:var(--color-indigo-accent-a32)] bg-[color:var(--color-indigo-accent-a12)] text-[color:var(--color-indigo-text-soft)]' })}>{t('newSinceCheck')}</span>;
}
