import { useTranslations } from 'use-intl';

import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

/** The way to Agents, where an account that let nothing start is put right. */
export function AccountsLink() {
  const t = useTranslations('workStatus.taskAccount');
  return <Link to="/$locale/agents/" data-testid="work-accounts" className={buttonVariants({ size: 'xs', variant: 'outline', className: 'flex-none' })}>{t('manage')}</Link>;
}
