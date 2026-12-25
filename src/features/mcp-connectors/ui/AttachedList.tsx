import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Checkbox, IconButton, ServiceMark, resolveServiceMark } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { readConnectorAddress } from '@/shared/lib/connectors/connector-address';
import { markHidden } from '@/shared/lib/connectors/connector-hidden-character';
import {
  INSTALL_LINK_ORIGIN,
  connectorProblems,
  type ConnectorProblem,
  type ConnectorRecord,
} from '@/shared/lib/connectors/connector-record';

import { connectorPlace } from '../model/connector-place';
import { lineOf, lineProblem } from '../model/connector-line';
import { ownRefs } from '../model/connector-secrets';
import { coversValue, markSubject, whatRuns } from '../model/connector-summary';
import type { KeychainAnswer } from '../model/use-connector-secret-presence';
import type { VaultConnectorsState } from '../model/use-vault-connectors';
import { KeychainWait } from './KeychainWait';
import { PassedValues } from './PassedValues';
import { WaitingHere } from './WaitingHere';
import { WholeText } from './WholeText';

type ProblemKey = `problem.${ConnectorProblem}`;

/** Problem, keychain and collision lines stay in the row because they explain a disabled switch. */
export function AttachedList({
  connectors,
  /* Destructure it: left out, `status` resolves to the global `window.status` and the static export throws on the server. */
  status,
  registeredNames,
  keychain,
  isOnHere,
  allowedHere,
  waitingHere,
  changedSinceAllowed,
  onToggle,
  onAllow,
  onOpenDetail,
  onRename,
  onChangeLine,
  testIdPrefix,
  countStatedAbove,
}: {
  connectors: ConnectorRecord[];
  status: VaultConnectorsState['status'];
  registeredNames: Set<string>;
  /** What the keychain says of each reference; one that is absent is still being asked. */
  keychain: ReadonlyMap<string, KeychainAnswer>;
  isOnHere: (connector: ConnectorRecord) => boolean;
  allowedHere: (connector: ConnectorRecord) => boolean;
  waitingHere: ReadonlySet<ConnectorRecord>;
  changedSinceAllowed: ReadonlySet<ConnectorRecord>;
  onToggle: (connector: ConnectorRecord, enabled: boolean) => void;
  onAllow: (connector: ConnectorRecord) => void;
  onOpenDetail: (connector: ConnectorRecord) => void;
  onRename: (connector: ConnectorRecord) => void;
  onChangeLine: (connector: ConnectorRecord) => void;
  testIdPrefix: string;
  countStatedAbove?: boolean;
}) {
  const t = useTranslations('connectors');
  /* Which version of a row the person asked to read whole: another one is covered again. */
  const [shown, setShown] = useState<Readonly<Record<string, string>>>({});
  /* "Nothing attached yet" cannot be claimed before the first read. */
  if (status === 'loading') {
    return (
      <p
        role="status"
        data-testid={`${testIdPrefix}-loading`}
        className="mt-3 break-keep text-label leading-prose text-[color:var(--color-text-quaternary)]"
      >
        {t('loading')}
      </p>
    );
  }
  if (connectors.length === 0) return null;
  const enabled = connectors.filter(isOnHere).length;
  return (
    <>
      {countStatedAbove ? null : (
        <p
          data-testid={`${testIdPrefix}-on-of-total`}
          className="mt-3 text-label leading-label text-[color:var(--color-text-quaternary)]"
        >
          {t('onOfTotal', { on: enabled, total: connectors.length })}
        </p>
      )}
    <ul
      data-testid={`${testIdPrefix}-list`}
      aria-label={t('title')}
      className="mt-2 flex flex-col gap-2"
    >
      {connectors.map((connector) => {
        const refs = ownRefs(connector.id, [...connector.env, ...connector.headers]);
        const isKeychainLate = refs.some((ref) => keychain.get(ref) === 'late');
        const awaitsKeychain = isKeychainLate || refs.some((ref) => !keychain.has(ref));
        const problems = connectorProblems(
          connector,
          connectors,
          awaitsKeychain ? undefined : new Set(refs.filter((ref) => keychain.get(ref) === 'stored')),
        );
        const place = connectorPlace(connectors, connector);
        const version = connector.rowVersion ?? connector.line ?? '';
        const isShown = shown[place] === version;
        const isAllowed = allowedHere(connector);
        const mayTurnOn = problems.length === 0 && !awaitsKeychain && (isAllowed || isShown || !coversValue(connector));
        const collides = registeredNames.has(connector.name.trim());
        const needsName = problems.some((problem) => problem === 'name-empty' || problem === 'name-not-unique');
        const rename = (
          <button
            type="button"
            data-testid={`${testIdPrefix}-item-rename`}
            className={controlClass({ shape: 'link', tone: 'accent', className: 'text-label' })}
            onClick={() => onRename(connector)}
          >
            {t('rename')}
          </button>
        );
        const changeLine = lineProblem(connector, lineOf(connector)) === null ? null : (
          <button
            type="button"
            data-testid={`${testIdPrefix}-item-change-line`}
            className={controlClass({ shape: 'link', tone: 'accent', className: 'text-label' })}
            onClick={() => onChangeLine(connector)}
          >
            {t(connector.transport === 'stdio' ? 'changeCommand' : 'changeUrl')}
          </button>
        );
        const runs = whatRuns(connector);
        const exposed = [...connector.env, ...connector.headers].filter((entry) => entry.exposed).map((entry) => entry.name);
        const on = isOnHere(connector);
        const waiting = waitingHere.has(connector);
        const address = connector.transport === 'http' ? readConnectorAddress(connector.url ?? '') : null;
        // The switch allows as the button does, so a server that is only off shows the same.
        const passed = isAllowed ? null : (
          <PassedValues
            connector={connector}
            isShown={isShown}
            onShow={() => setShown((previous) => ({ ...previous, [place]: version }))}
            testIdPrefix={testIdPrefix}
          />
        );
        return (
          <li
            key={place}
            data-testid={`${testIdPrefix}-item`}
            data-connector-name={connector.name}
            data-connector-enabled={on ? 'true' : 'false'}
            data-connector-waiting={waiting ? 'true' : undefined}
            className="wrap-anywhere rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-3 py-2.5"
          >
            <div className="flex items-center gap-3">
              <ServiceMark
                mark={resolveServiceMark(markSubject(connector))}
                className="text-[color:var(--color-text-tertiary)]"
              />
              <div className="flex min-w-0 flex-1 items-baseline gap-2">
                <p
                  title={markHidden(connector.name)}
                  className="min-w-0 truncate text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]"
                >
                  {markHidden(connector.name)}
                </p>
                {connector.origin === INSTALL_LINK_ORIGIN ? (
                  <span
                    data-testid={`${testIdPrefix}-item-from-link`}
                    className={badgeClass({
                      shape: 'micro',
                      className:
                        'shrink-0 border border-[color:var(--color-border-soft)] text-[color:var(--color-text-quaternary)]',
                    })}
                  >
                    {t('fromLinkBadge')}
                  </span>
                ) : null}
              </div>
              {/* `gap-3`: the more-actions button's 44px `touch-hit-expand` area overhangs 8px each side, and a narrower gap puts the switch label under it. */}
              <div className="flex shrink-0 items-center gap-3">
                <Checkbox
                  data-testid={`${testIdPrefix}-item-toggle`}
                  label={on ? t('on') : t('off')}
                  checked={on}
                  /* Turning a server off waits for nothing. */
                  disabled={!on && !mayTurnOn}
                  onChange={(event) => onToggle(connector, event.target.checked)}
                  className="justify-center text-label text-[color:var(--color-text-secondary)]"
                />
                <IconButton
                  data-testid={`${testIdPrefix}-item-menu`}
                  label={t('detailOpen', { name: connector.name })}
                  hoverSurface="lift"
                  hoverBorder="strong"
                  onClick={() => onOpenDetail(connector)}
                >
                  <MoreHorizontal size={ICON_SIZE.md} aria-hidden />
                </IconButton>
              </div>
            </div>

            {/* What will actually run, on a line no name can push it out of. */}
            <WholeText
              text={runs}
              testId={`${testIdPrefix}-item-runs`}
              className="mt-1 block text-[color:var(--color-text-quaternary)]"
            />

            {problems.length > 0 ? (
              <p
                role="status"
                data-testid={`${testIdPrefix}-item-problem`}
                className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
              >
                {problems.map((problem) => t(`problem.${problem}` as ProblemKey)).join(' ')}
                {needsName ? <> {rename}</> : null}
                {changeLine ? <> {changeLine}</> : null}
              </p>
            ) : null}

            {exposed.length > 0 ? (
              <p
                data-testid={`${testIdPrefix}-item-exposed`}
                className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
              >
                {t('exposed', { keys: markHidden(exposed.join(', ')) })}
              </p>
            ) : null}

            {connector.lineHoldsSecret ? (
              <p
                data-testid={`${testIdPrefix}-item-exposed-line`}
                className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
              >
                {t('exposedLine')}
              </p>
            ) : null}

            {awaitsKeychain && !on ? (
              <KeychainWait isLate={isKeychainLate} testId={`${testIdPrefix}-item-keychain-wait`} />
            ) : null}

            {address?.hostDiffersFromWritten ? (
              <p
                data-testid={`${testIdPrefix}-item-real-host`}
                className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
              >
                {t('addressReallyGoesTo', { host: address.host })}
              </p>
            ) : null}

            {address?.unencrypted ? (
              <p
                data-testid={`${testIdPrefix}-item-unencrypted`}
                className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
              >
                {t('addressUnencrypted', { host: address.host })}
              </p>
            ) : null}

            {collides ? (
              <p
                role="status"
                data-testid={`${testIdPrefix}-item-collision`}
                className="mt-2 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]"
              >
                {t('collision', { name: markHidden(connector.name) })}
                {needsName ? null : <> {rename}</>}
              </p>
            ) : null}

            {waiting ? (
              <WaitingHere
                changed={changedSinceAllowed.has(connector)}
                mayAllow={mayTurnOn}
                onAllow={() => onAllow(connector)}
                testIdPrefix={testIdPrefix}
              >
                {passed}
              </WaitingHere>
            ) : passed}
          </li>
        );
      })}
    </ul>
    </>
  );
}
