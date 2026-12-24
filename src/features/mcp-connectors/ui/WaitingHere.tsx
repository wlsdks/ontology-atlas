import { ShieldCheck } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Chip } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import {
  allowsHiddenCharacter,
  type ConnectorRecord,
} from '@/shared/lib/connectors/connector-record';

import { connectorPasses, hiddenInPasses } from '../model/connector-summary';

/** The row shows what runs, whole; this adds what it would pass, the rest of what the press allows. */
export function WaitingHere({
  connector,
  changed,
  mayAllow,
  onAllow,
  testIdPrefix,
}: {
  connector: ConnectorRecord;
  changed: boolean;
  /** Allowing switches the server on, so it waits for what its switch waits for. */
  mayAllow: boolean;
  onAllow: () => void;
  testIdPrefix: string;
}) {
  const t = useTranslations('connectors');
  const passes = connectorPasses(connector, (name) => t('waitingFromKeychain', { name }));
  const hidden = hiddenInPasses(connector);
  return (
    <div
      data-testid={`${testIdPrefix}-item-waiting`}
      data-waiting-changed={changed ? 'true' : 'false'}
      className="mt-2 border-t border-[color:var(--color-border-soft)] pt-2"
    >
      <p role="status" className="text-label leading-prose text-[color:var(--color-status-warning)]">
        {changed ? t('waitingChanged') : t('waitingHere')}
      </p>
      {passes.length > 0 ? (
        <div
          data-testid={`${testIdPrefix}-item-waiting-passes`}
          className="mt-1 text-label leading-label text-[color:var(--color-text-tertiary)]"
        >
          <p>{t('waitingPasses')}</p>
          {/* One to a line, so no value can read as the next one. */}
          <ul className="mt-1 flex flex-col gap-1">
            {passes.map((pass, index) => (
              <li key={index}>
                <code className="break-all font-mono text-[color:var(--color-text-secondary)]">{pass}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {hidden.length > 0 ? (
        <p
          data-testid={`${testIdPrefix}-item-waiting-hidden`}
          className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
        >
          {t('waitingHidden', { names: hidden.join(', ') })}
        </p>
      ) : null}
      {allowsHiddenCharacter(connector) ? (
        <p
          data-testid={`${testIdPrefix}-item-waiting-unseen`}
          className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
        >
          {t('waitingUnseen')}
        </p>
      ) : null}
      <Chip
        data-testid={`${testIdPrefix}-item-allow`}
        hoverSurface="lift"
        className="mt-2"
        disabled={!mayAllow}
        onClick={onAllow}
      >
        <ShieldCheck size={ICON_SIZE.sm} aria-hidden />
        {t('allowHere')}
      </Chip>
    </div>
  );
}
