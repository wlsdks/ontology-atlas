import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { Checkbox, Chip } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { hostPlatform, storesKeysInSharedKeyring } from '@/shared/lib/desktop-shell/shared-keyring';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { CONNECTORS_RELATIVE_PATH } from '@/shared/lib/connectors/connector-store';
import { connectorSecretSet } from '@/shared/lib/connectors/tauri-connector-secrets';

import { inTurn } from '../model/connector-secrets';
import { isCovered } from '../model/connector-summary';
import type { KeychainAnswer } from '../model/use-connector-secret-presence';
import type { OneSave } from '../model/use-one-save';
import {
  asItStands,
  keepInKeychain,
  letGoOfKeychain,
  namesTwice,
  withVariable,
  type KeychainNote,
  type MovesToken,
} from '../model/variable-keychain';
import { CoveredValue } from './CoveredValue';
import { KeychainWait } from './KeychainWait';
import { SavedField } from './SavedField';
import { WholeText } from './WholeText';

/** The person chooses per variable, because a name does not reveal a credential (`OPENAPI_MCP_HEADERS` carries a bearer token). A value the file already holds moves into the keychain with the tick. */
export function VariableFields({
  connector,
  keychain,
  isAllowed,
  saves,
  testIdPrefix,
  ...moves
}: {
  connector: ConnectorRecord;
  keychain: ReadonlyMap<string, KeychainAnswer>;
  /** This computer already allowed it as it stands. */
  isAllowed: boolean;
  saves: OneSave;
  testIdPrefix: string;
} & MovesToken) {
  const t = useTranslations('connectors');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // What came of a variable's last keychain write or delete, keyed like `drafts`.
  const [notes, setNotes] = useState<Record<string, KeychainNote>>({});
  const [readVersion, setReadVersion] = useState<string | null>(null);
  const isRead = readVersion !== null && readVersion === connector.rowVersion;

  const slots = [
    { slot: 'env' as const, entries: connector.env },
    { slot: 'headers' as const, entries: connector.headers },
  ].filter(({ entries }) => entries.length > 0);
  if (slots.length === 0) return null;
  const twice = namesTwice(connector);
  if (twice.length > 0) {
    return (
      <p
        role="status"
        data-testid={`${testIdPrefix}-item-names-twice`}
        className="mt-2 break-keep text-label leading-prose text-[color:var(--color-status-warning)]"
      >
        {t('nameTwice', { names: twice.join(', '), path: CONNECTORS_RELATIVE_PATH })}
      </p>
    );
  }

  return (
    <div className="wrap-anywhere mt-2 flex flex-col gap-2">
      {slots.flatMap(({ slot, entries }) =>
        entries.map((entry) => {
          const inKeychain = typeof entry.secretRef === 'string';
          const answer = inKeychain ? keychain.get(entry.secretRef!) : undefined;
          const draftKey = `${slot}:${entry.name}`;
          const note = notes[draftKey] ?? null;
          return (
            <div
              key={draftKey}
              data-testid={`${testIdPrefix}-item-variable`}
              data-variable-name={entry.name}
              data-variable-keychain={inKeychain ? 'true' : 'false'}
              className="flex flex-col gap-1"
            >
              <Checkbox
                data-testid={`${testIdPrefix}-item-variable-keychain`}
                label={t(storesKeysInSharedKeyring(hostPlatform()) ? 'keepInKeychainLinux' : 'keepInKeychain', { name: entry.name })}
                checked={inKeychain}
                /* In the keychain nobody can read it any more, so what this computer has not allowed is read first. */
                disabled={(isCovered(entry) && !isAllowed && !isRead) || saves.waits(draftKey)}
                onChange={(event) => {
                  const move = event.target.checked ? keepInKeychain : letGoOfKeychain;
                  saves.run(draftKey, async () => {
                    const note = await move(connector, slot, entry, moves);
                    setNotes((previous) => ({ ...previous, [draftKey]: note }));
                  });
                }}
                className="text-label text-[color:var(--color-text-secondary)]"
              />
              {inKeychain ? (
                <>
                  {answer === 'stored' ? (
                    <p
                      data-testid={`${testIdPrefix}-item-secret-stored`}
                      className="text-label leading-label text-[color:var(--color-text-tertiary)]"
                    >
                      {t('secretStoredPlain')}
                    </p>
                  ) : answer !== 'missing' ? (
                    <KeychainWait isLate={answer === 'late'} testId={`${testIdPrefix}-item-variable-keychain-wait`} />
                  ) : (
                    <p
                      data-testid={`${testIdPrefix}-item-secret-missing`}
                      className="text-label leading-label text-[color:var(--color-status-warning)]"
                    >
                      {t('secretMissing')}
                    </p>
                  )}
                  <div className="flex items-end gap-2">
                    <Input
                      label={entry.name}
                      size="md"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={drafts[draftKey] ?? ''}
                      onChange={(event) =>
                        setDrafts((previous) => ({ ...previous, [draftKey]: event.target.value }))
                      }
                      data-testid={`${testIdPrefix}-item-secret-input`}
                      className="w-full"
                    />
                    <Chip
                      data-testid={`${testIdPrefix}-item-secret-save`}
                      className="shrink-0"
                      disabled={!(drafts[draftKey] ?? '').trim() || saves.waits(draftKey)}
                      onClick={() => {
                        const value = (drafts[draftKey] ?? '').trim();
                        if (!value || !entry.secretRef) return;
                        const { secretRef } = entry;
                        void inTurn(secretRef, () => connectorSecretSet(secretRef, value)).then(
                          () => {
                            // Cleared once stored; the keychain has no read path back.
                            setDrafts((previous) => ({ ...previous, [draftKey]: '' }));
                            setNotes((previous) => ({ ...previous, [draftKey]: null }));
                          },
                          // Kept in the box, so trying again needs no retyping.
                          () => setNotes((previous) => ({ ...previous, [draftKey]: 'keychainRefused' })),
                        );
                      }}
                    >
                      {t('secretSave')}
                    </Chip>
                  </div>
                </>
              ) : null}
              {note ? (
                <p
                  role="alert"
                  data-testid={`${testIdPrefix}-item-keychain-refused`}
                  className="text-label leading-label text-[color:var(--color-status-danger)]"
                >
                  {t(note, { name: entry.name })}
                </p>
              ) : null}
              {entry.exposed ? (
                <div data-testid={`${testIdPrefix}-item-variable-exposed`} className="flex flex-col items-start gap-1">
                  <p className="break-keep text-label leading-prose text-[color:var(--color-status-warning)]">
                    {t(inKeychain ? 'exposedBesideKeychain' : 'exposedValue')}
                  </p>
                  {!isCovered(entry) ? null : isRead ? (
                    <WholeText name={entry.name} text={entry.value ?? ''} className="text-[color:var(--color-text-secondary)]" />
                  ) : (
                    <CoveredValue
                      name={entry.name}
                      onShow={() => setReadVersion(connector.rowVersion ?? null)}
                      testIdPrefix={`${testIdPrefix}-variable`}
                    />
                  )}
                  {/* A save writes the variable without the value the file still holds. */}
                  {inKeychain ? <Chip disabled={saves.waits(draftKey)} onClick={() => saves.run(draftKey, () => moves.onEdit(connector, asItStands))}>{t('exposedDrop')}</Chip> : null}
                </div>
              ) : null}
              {!inKeychain && !entry.exposed && entry.secretName && !entry.value ? (
                /* No box: the writer refuses a new literal under this name. */
                <p
                  data-testid={`${testIdPrefix}-item-variable-refused`}
                  className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]"
                >
                  {t('valueNotInFile')}
                </p>
              ) : null}
              {/* An input cuts a long value off and says nothing of a character that does not show. */}
              {!isAllowed && !entry.exposed && entry.value ? (
                <WholeText name={entry.name} text={entry.value} className="text-[color:var(--color-text-secondary)]" />
              ) : null}
              {!inKeychain && !entry.exposed && (!entry.secretName || entry.value) ? (
                <SavedField
                  label={entry.name}
                  saved={entry.value ?? ''}
                  placeholder={t('valuePlaceholder')}
                  control={draftKey}
                  saves={saves}
                  /* Ticked before it is saved, what was typed goes on in the keychain's box. */
                  onType={(value) => setDrafts((previous) => ({ ...previous, [draftKey]: value }))}
                  onSave={(value) => moves.onEdit(connector, withVariable(slot, entry, { name: entry.name, ...(value ? { value } : {}) }))}
                  testId={`${testIdPrefix}-item-variable-value`}
                />
              ) : null}
            </div>
          );
        }),
      )}
      {isAllowed ? (
        <p data-testid={`${testIdPrefix}-item-variables-ask-again`} className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {t('variableAsksAgain')}
        </p>
      ) : null}
    </div>
  );
}
