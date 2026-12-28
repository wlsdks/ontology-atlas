import { TypedSheet, type TypedSheetProps } from './typed-sheet';

export interface CommandSheetProps extends Pick<TypedSheetProps, 'id' | 'open' | 'label' | 'foot' | 'active'> {
  commands: readonly { name: string; what: string }[];
  /** Where another kind begins, after a rule. */
  ruledBefore: string | null;
  onRun: (name: string) => void;
}

/** The commands that fit what is typed after a `/`. */
export function CommandSheet({ commands, ruledBefore, onRun, ...sheet }: CommandSheetProps) {
  const rows = commands.map(({ name, what }) => ({
    name,
    isRuledBefore: name === ruledBefore,
    words: (
      <>
        <span title={name} className="min-w-22 max-w-3/5 shrink-0 truncate font-mono text-code text-[color:var(--color-text-primary)]">{`/${name}`}</span>
        {what ? <span title={what} className="min-w-0 truncate text-body font-normal text-[color:var(--color-text-tertiary)]">{what}</span> : null}
      </>
    ),
  }));
  return <TypedSheet {...sheet} testId="talk-commands" rows={rows} onPick={onRun} />;
}
