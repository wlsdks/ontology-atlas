import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { Checkbox, Chip } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { hostPlatform, storesKeysInSharedKeyring } from '@/shared/lib/desktop-shell/shared-keyring';
import {
  looksLikeSecretKey,
  type ConnectorRecord,
  type ConnectorValueEntry,
} from '@/shared/lib/connectors/connector-record';
import {
  connectorSecretRef,
  connectorSecretSet,
} from '@/shared/lib/connectors/tauri-connector-secrets';

import { forgetSecrets } from '../model/connector-secrets';
import type { KeychainAnswer } from '../model/use-connector-secret-presence';
import { KeychainWait } from './KeychainWait';

/** The person chooses per variable, because a name does not reveal a credential (`OPENAPI_MCP_HEADERS` carries a bearer token). A credential-shaped name is still never written to the file. */
export function VariableFields({
  connector,
  keychain,
  onUpsert,
  testIdPrefix,
}: {
  connector: ConnectorRecord;
  keychain: ReadonlyMap<string, KeychainAnswer>;
  onUpsert: (connector: ConnectorRecord) => void;
  testIdPrefix: string;
}) {
  const t = useTranslations('connectors');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Variables whose last keychain write or delete was refused, keyed like `drafts`.
  const [refused, setRefused] = useState<Record<string, boolean>>({});

  const slots = [
    { slot: 'env' as const, entries: connector.env },
    { slot: 'headers' as const, entries: connector.headers },
  ].filter(({ entries }) => entries.length > 0);
  if (slots.length === 0) return null;

  const rewriteVariable = (
    slot: 'env' | 'headers',
    name: string,
    next: (entry: ConnectorValueEntry) => ConnectorValueEntry,
  ) => {
    onUpsert({
      ...connector,
      [slot]: connector[slot].map((entry) => (entry.name === name ? next(entry) : entry)),
    });
  };

  return (
    <div className="mt-2 flex flex-col gap-2">
      {slots.flatMap(({ slot, entries }) =>
        entries.map((entry) => {
          const inKeychain = typeof entry.secretRef === 'string';
          const answer = inKeychain ? keychain.get(entry.secretRef!) : undefined;
          const draftKey = `${slot}:${entry.name}`;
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
                  if (event.target.checked) {
                    rewriteVariable(slot, entry.name, (current) => ({
                      name: current.name,
                      secretRef: connectorSecretRef(connector.id, current.name),
                    }));
                    return;
                  }
                  // Turning the choice off means the value should not be on this machine; dropping only the
                  // reference would orphan it.
                  // A delete the keychain refused keeps the reference, so the box stays ticked over a
                  // value that is still on this machine.
                  void forgetSecrets(connector.id, [entry]).then((kept) => {
                    setRefused((previous) => ({ ...previous, [draftKey]: kept.length > 0 }));
                    if (kept.length === 0) rewriteVariable(slot, entry.name, (current) => ({ name: current.name }));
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
                      disabled={!(drafts[draftKey] ?? '').trim()}
                      onClick={() => {
                        const value = (drafts[draftKey] ?? '').trim();
                        if (!value || !entry.secretRef) return;
                        void connectorSecretSet(entry.secretRef, value).then(
                          () => {
                            // Cleared once stored; the keychain has no read path back.
                            setDrafts((previous) => ({ ...previous, [draftKey]: '' }));
                            setRefused((previous) => ({ ...previous, [draftKey]: false }));
                          },
                          // Kept in the box, so trying again needs no retyping.
                          () => setRefused((previous) => ({ ...previous, [draftKey]: true })),
                        );
                      }}
                    >
                      {t('secretSave')}
                    </Chip>
                  </div>
                </>
              ) : null}
              {refused[draftKey] ? (
                <p
                  role="alert"
                  data-testid={`${testIdPrefix}-item-keychain-refused`}
                  className="text-label leading-label text-[color:var(--color-status-danger)]"
                >
                  {t('keychainRefused')}
                </p>
              ) : null}
              {!inKeychain && looksLikeSecretKey(entry.name) ? (
                /* No box: the writer refuses a literal under this name. */
                <p
                  data-testid={`${testIdPrefix}-item-variable-refused`}
                  className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]"
                >
                  {t('valueNotInFile')}
                </p>
              ) : null}
              {!inKeychain && !looksLikeSecretKey(entry.name) ? (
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
                    rewriteVariable(slot, entry.name, (current) =>
                      next ? { name: current.name, value: next } : { name: current.name },
                    );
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
