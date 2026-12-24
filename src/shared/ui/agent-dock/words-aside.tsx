import { Chip } from '../controls/controls';

/** The person's own words, set aside while the app's request stands in the box, with the press that adds them to it. */
export function WordsAside({ words, label, addLabel, onAdd }: {
  words: string;
  label: string;
  addLabel: string;
  onAdd: () => void;
}) {
  if (words === '') return null;
  return (
    <div data-testid="chat-words-aside" className="mb-2 flex min-w-0 items-center gap-2 text-label leading-label">
      <p className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{label}</span>
        <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]" title={words}>{words}</span>
      </p>
      <Chip size="sm" tone="secondary" data-testid="chat-words-aside-add" onClick={onAdd} className="shrink-0">
        {addLabel}
      </Chip>
    </div>
  );
}
