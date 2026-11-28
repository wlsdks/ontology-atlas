import { useTranslations } from 'use-intl';

import { Link } from '@/shared/ui/routing/link';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { cn } from '@/shared/lib/cn';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { controlClass } from '@/shared/ui/control-class';

/**
 * The route to `/guide` and `/changelog` below `sm`, where `GatewayNav` collapses them and nothing
 * else offers them. `sm:hidden` because above it the chrome does; the current page keeps its link
 * with `aria-current` so the row count stays stable.
 */
export function GatewayReadingLinks({ className }: { className?: string }) {
  const t = useTranslations('gatewayNav');
  const path = stripLocalePrefix(useCommittedAddress().pathname);
  const items = [
    { path: '/guide', to: '/$locale/guide/', label: t('guide'), testId: 'gateway-footer-guide' },
    { path: '/changelog', to: '/$locale/changelog/', label: t('changelog'), testId: 'gateway-footer-changelog' },
  ] as const;

  return (
    <div
      data-testid="gateway-footer-reading"
      className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 sm:hidden', className)}
    >
      {items.map((item) => {
        const active = path.startsWith(item.path);
        return (
          <Link
            key={item.path}
            to={item.to}
            data-testid={item.testId}
            aria-current={active ? 'page' : undefined}
            className={controlClass({
              shape: 'link',
              tone: active ? 'default' : 'secondary',
              // The only route to these pages on a phone, so `touch-hit-expand` raises the hit box
              // to `--touch-target-min`; the 16px gap keeps the widened boxes apart.
              className: 'touch-hit-expand',
            })}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
