import { useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { Checkbox, Chip } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { hostPlatform, storesKeysInSharedKeyring } from '@/shared/lib/desktop-shell/shared-keyring';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { connectorSecretSet } from '@/shared/lib/connectors/tauri-connector-secrets';

import type { KeychainAnswer } from '../model/use-connector-secret-presence';
import {
  keepInKeychain,
  letGoOfKeychain,
  withVariable,
  type KeychainNote,
  type MovesToken,
} from '../model/variable-keychain';
import { KeychainWait } from './KeychainWait';

/** The person chooses per variable, because a name does not reveal a credential (`OPENAPI_MCP_HEADERS` carries a bearer token). A value the file already holds moves into the keychain with the tick. */
export function VariableFields({
  connector,
  keychain,
  isShown,
  onUpsert,
  testIdPrefix,
}: {
  connector: ConnectorRecord;
  keychain: ReadonlyMap<string, KeychainAnswer>;
  testIdPrefix: string;
} & MovesToken) {
  const t = useTranslations('connectors');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // What came of a variable's last keychain write or delete, keyed like `drafts`.
  const [notes, setNotes] = useState<Record<string, KeychainNote>>({});
  const moving = useRef(new Set<string>());

  const slots = [
    { slot: 'env' as const, entries: connector.env },
    { slot: 'headers' as const, entries: connector.headers },
  ].filter(({ entries }) => entries.length > 0);
  if (slots.length === 0) return null;

  return (
    <div className="mt-2 flex flex-col gap-2">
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
                onChange={(event) => {
                  if (moving.current.has(draftKey)) return;
                  moving.current.add(draftKey);
                  const move = event.target.checked ? keepInKeychain : letGoOfKeychain;
                  void move(connector, slot, entry, { isShown, onUpsert })
                    .then((note) => setNotes((previous) => ({ ...previous, [draftKey]: note })))
                    .finally(() => moving.current.delete(draftKey));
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
                      disabled={!(drafts[draftKey] ?? '').trim()}
                      onClick={() => {
                        const value = (drafts[draftKey] ?? '').trim();
                        if (!value || !entry.secretRef) return;
                        void connectorSecretSet(entry.secretRef, value).then(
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
                  {/* A save writes the variable without the value the file still holds. */}
                  {inKeychain ? <Chip onClick={() => void onUpsert(connector)}>{t('exposedDrop')}</Chip> : null}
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
              {!inKeychain && !entry.exposed && (!entry.secretName || entry.value) ? (
                <Input
                  label={entry.name}
                  size="md"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={entry.value ?? ''}
                  placeholder={t('valuePlaceholder')}
                  data-testid={`${testIdPrefix}-item-variable-value`}
                  onChange={(event) => {
                    const next = event.target.value;
                    const { name } = entry;
                    void onUpsert(withVariable(connector, slot, next ? { name, value: next } : { name }));
                  }}
                  className="w-full"
                />
              ) : null}
            </div>
          );
        }),
      )}
    </div>
  );
}
