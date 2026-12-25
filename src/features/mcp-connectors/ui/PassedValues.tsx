import { useRef } from 'react';
import { useTranslations } from 'use-intl';

import { HIDDEN_IN_CONNECTOR_TEXT } from '@/shared/lib/connectors/connector-hidden-character';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';

import { coversValue, isCovered, whatRuns } from '../model/connector-summary';
import { CoveredValue } from './CoveredValue';
import { WholeText } from './WholeText';

/** What a server not allowed here would be given. Nothing covered can be allowed, so `isShown` decides the press too. */
export function PassedValues({
  connector,
  isShown,
  onShow,
  testIdPrefix,
}: {
  connector: ConnectorRecord;
  isShown: boolean;
  onShow: () => void;
  testIdPrefix: string;
}) {
  const t = useTranslations('connectors');
  const list = useRef<HTMLUListElement | null>(null);
  const entries = [...connector.env, ...connector.headers];
  const show = () => {
    onShow();
    // The button that was pressed goes.
    list.current?.focus();
  };
  const texts = [whatRuns(connector), ...entries.flatMap((entry) => [entry.name, isCovered(entry) && !isShown ? '' : entry.value ?? ''])];
  return (
    <>
      {entries.length > 0 ? (
        <div
          data-testid={`${testIdPrefix}-item-waiting-passes`}
          className="mt-2 text-label leading-label text-[color:var(--color-text-tertiary)]"
        >
          <p>{t('waitingPasses')}</p>
          {/* One to a line, so no value can read as the next one. */}
          <ul ref={list} tabIndex={-1} className="mt-1 flex flex-col gap-1 text-[color:var(--color-text-secondary)] outline-none">
            {entries.map((entry, index) => (
              <li key={index}>
                {typeof entry.secretRef === 'string' ? (
                  <WholeText text={t('waitingFromKeychain', { name: entry.name })} />
                ) : isCovered(entry) && !isShown ? (
                  <CoveredValue name={entry.name} onShow={show} testIdPrefix={testIdPrefix} />
                ) : entry.value === undefined ? (
                  <WholeText text={entry.name} />
                ) : (
                  <WholeText name={entry.name} text={entry.value} />
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!isShown && coversValue(connector) ? (
        <p
          data-testid={`${testIdPrefix}-item-show-first`}
          className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
        >
          {t('showFirst')}
        </p>
      ) : null}
      {texts.some((text) => HIDDEN_IN_CONNECTOR_TEXT.test(text)) ? (
        <p
          data-testid={`${testIdPrefix}-item-waiting-unseen`}
          className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
        >
          {t('waitingUnseen')}
        </p>
      ) : null}
    </>
  );
}
