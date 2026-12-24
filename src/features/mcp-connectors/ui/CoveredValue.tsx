import { useTranslations } from 'use-intl';

import { controlClass } from '@/shared/ui/control-class';

import { WholeText } from './WholeText';

export function CoveredValue({ name, onShow, testIdPrefix }: { name: string; onShow: () => void; testIdPrefix: string }) {
  const t = useTranslations('connectors');
  return (
    <span className="flex items-baseline gap-2">
      <WholeText name={name} text="••••" />
      <button
        type="button"
        data-testid={`${testIdPrefix}-item-show`}
        aria-label={t('showValueOf', { name })}
        onClick={onShow}
        className={controlClass({ shape: 'link', tone: 'accent', className: 'shrink-0 text-label' })}
      >
        {t('showValue')}
      </button>
    </span>
  );
}
