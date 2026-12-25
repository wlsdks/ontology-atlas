import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Chip } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import type { OneSave } from '../model/use-one-save';

/** A field of the server saved by a press: half a value written at each key would be another server to an agent. */
export function SavedField({ label, saved, placeholder, problemOf, isAskedFor = false, hint = null, control, saves, onType, onSave, testId, className }: {
  label: string;
  saved: string;
  placeholder?: string;
  /** The sentence of what is wrong with a value, as it stands or as it is typed; it is not saved. */
  problemOf?: (value: string) => string | null;
  /** Opened to change this one, so the field takes the focus. */
  isAskedFor?: boolean;
  /** What saving a changed value brings with it. */
  hint?: string | null;
  /** Its name among the controls whose saves wait for each other. */
  control: string;
  saves: OneSave;
  onType?: (value: string) => void;
  onSave: (value: string) => Promise<ConnectorWriteResult | null>;
  testId: string;
  className?: string;
}) {
  const t = useTranslations('connectors');
  const [draft, setDraft] = useState(saved);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!isAskedFor) return;
    field.current?.focus();
    field.current?.select();
  }, [isAskedFor]);
  const value = draft.trim();
  const problem = problemOf?.(value) ?? null;
  const canSave = value !== saved.trim() && problem === null;
  const save = () => {
    if (!canSave) return;
    saves.run(control, async () => {
      if ((await onSave(value))?.status === 'saved') field.current?.focus();
    });
  };
  return (
    <div className={className}>
      <div className="flex items-end gap-2">
        <Input
          ref={field}
          label={label}
          size="md"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder={placeholder}
          onChange={(event) => {
            setDraft(event.target.value);
            onType?.(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !isImeComposing(event)) save();
          }}
          data-testid={testId}
          className="w-full"
        />
        <Chip onClick={save} disabled={!canSave || saves.waits(control)} data-testid={`${testId}-save`} className="shrink-0">
          {t('secretSave')}
        </Chip>
      </div>
      {problem ? (
        <p role="status" data-testid={`${testId}-problem`} className="mt-1 break-keep text-label leading-prose text-[color:var(--color-status-warning)]">
          {problem}
        </p>
      ) : canSave && hint ? (
        <p data-testid={`${testId}-hint`} className="mt-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
