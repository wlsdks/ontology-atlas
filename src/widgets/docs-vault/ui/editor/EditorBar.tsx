import { Columns2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { commandKey } from '@/shared/lib/keyboard/command-key';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton } from '@/shared/ui';
import { CopyWords } from '@/shared/ui/fields/gone-file';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { SaveState } from '../../lib/editor/save-status';
import { FormatButtons, type FormatButtonsProps } from './FormatButtons';

interface Props extends FormatButtonsProps {
  state: SaveState;
  preview: boolean;
  onTogglePreview: () => void;
  /** The text on screen once its file is gone: it can be copied, and `onSave` makes a new document of it. */
  goneText: string | null;
  onSave: () => void;
  onClose: () => void;
}

const STATE_INK: Record<SaveState, string> = {
  saved: 'text-[color:var(--color-text-tertiary)]',
  saving: 'text-[color:var(--color-text-tertiary)]',
  unsaved: 'text-[color:var(--color-text-secondary)]',
  failed: 'text-[color:var(--color-danger-text-strong)]',
};

/** The editor's one bar: the marks to write with, and the one place that says how the text stands. */
export function EditorBar({ state, preview, onTogglePreview, goneText, onSave, onClose, ...format }: Props) {
  const t = useTranslations('vaultWidgets.editor');
  const saving = state === 'saving';
  return (
    <div className="flex h-11 flex-none items-center gap-2 px-4">
      <FormatButtons {...format} />
      <div className="ml-auto flex flex-none items-center gap-1.5">
        <span data-testid="docs-save-state" data-state={state} aria-live="polite" className={cn('mr-1.5 whitespace-nowrap text-body leading-body', STATE_INK[state])}>
          {t(`state.${state}`)}
        </span>
        <IconButton
          label={t('preview')}
          aria-pressed={preview}
          active={preview}
          hoverInk="strong"
          hoverSurface="lift"
          onClick={onTogglePreview}
          className="size-8"
        >
          <Columns2 size={ICON_SIZE.lg} aria-hidden />
        </IconButton>
        <Button size="sm" variant="ghost" onClick={onClose} disabled={saving} title={t('closeTooltip')} className="px-2.5">
          {t('close')}
        </Button>
        {goneText === null ? null : <CopyWords text={goneText} variant="outline" />}
        <Button size="sm" onClick={onSave} busy={saving} disabled={state === 'saved'} className="gap-2.5 pr-2.5">
          {t(goneText === null ? 'save' : 'gone.saveAsNew')}
          <kbd aria-hidden className="rounded-micro px-1 font-mono text-caption leading-label opacity-55 ring-1 ring-current ring-inset">{commandKey()}S</kbd>
        </Button>
      </div>
    </div>
  );
}
