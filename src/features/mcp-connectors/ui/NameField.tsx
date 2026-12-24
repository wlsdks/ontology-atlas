import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { connectorProblems, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import type { ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Chip } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

/** The server's name, saved by a press: half a name written at each key would be another server to an agent. */
export function NameField({ connector, siblings, isAskedFor, onRename, testIdPrefix }: {
  connector: ConnectorRecord;
  siblings: readonly ConnectorRecord[];
  /** Opened to rename it, so the field takes the focus. */
  isAskedFor: boolean;
  onRename: (connector: ConnectorRecord, name: string) => Promise<ConnectorWriteResult | null>;
  testIdPrefix: string;
}) {
  const t = useTranslations('connectors');
  const [draft, setDraft] = useState(connector.name);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!isAskedFor) return;
    field.current?.focus();
    field.current?.select();
  }, [isAskedFor]);
  const name = draft.trim();
  const isTaken = connectorProblems({ ...connector, name }, siblings).includes('name-not-unique');
  const isChanged = name !== '' && name !== connector.name.trim();
  const save = () => {
    if (!isChanged || isTaken) return;
    void onRename(connector, name).then((result) => {
      if (result?.status === 'saved') field.current?.focus();
    });
  };
  return (
    <div className="mt-4">
      <div className="flex items-end gap-2">
        <Input
          ref={field}
          label={t('fieldName')}
          size="md"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !isImeComposing(event)) save();
          }}
          data-testid={`${testIdPrefix}-item-name`}
          className="w-full"
        />
        <Chip onClick={save} disabled={!isChanged || isTaken} data-testid={`${testIdPrefix}-item-name-save`}>
          {t('secretSave')}
        </Chip>
      </div>
      {isChanged && isTaken ? (
        <p role="status" className="mt-1 break-keep text-label leading-prose text-[color:var(--color-status-warning)]">
          {t('problem.name-not-unique')}
        </p>
      ) : null}
    </div>
  );
}
