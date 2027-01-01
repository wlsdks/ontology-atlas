import { useId, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ActionFeedbackGlyph } from '@/shared/motion/status-glyphs/ActionFeedbackGlyph';
import { Button, Dialog, DialogFooter, Textarea } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { noteIsSavable } from '@/shared/lib/organization/note-source';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { todayStamp } from '@/shared/lib/organization/today-stamp';

import type { useOrganizationSources } from '../../model/use-organization-sources';

type Sources = Pick<ReturnType<typeof useOrganizationSources>, 'addFiles' | 'addFeedback' | 'busy' | 'over'>;

/**
 * The one door into `sources/` once the stage is gone: a note typed now, or files from the disk.
 * Nothing is written until Add note or a chosen file; Escape and Close return focus to the opener.
 */
export function AddSourcesDialog({
  folder,
  open,
  onClose,
  sources,
  canAdd,
  onSaveNote,
  onOpenSources,
}: {
  /** The open folder's path: a half-written note waits there for the person's return. */
  folder: string | null;
  open: boolean;
  onClose: () => void;
  sources: Sources;
  /** False while no folder is open to write into. */
  canAdd: boolean;
  /** Writes the note; true once it is in `sources/`. */
  onSaveNote: (date: string, text: string) => Promise<boolean>;
  onOpenSources: (() => void) | null;
}) {
  const t = useTranslations('organization');
  const tForm = useTranslations('settings.projectForm.actions');
  const tLibrary = useTranslations('library');
  const titleId = useId();
  const [text, setText] = useArrivalMemory(folder && `${folder}:source-note`, '', (note) => note.trim() !== '');
  const [date, setDate] = useState(todayStamp);
  const [saving, setSaving] = useState(false);
  // Each opening starts on today; the text typed before stays for the next one.
  const [openedFor, setOpenedFor] = useState(open);
  if (open !== openedFor) {
    setOpenedFor(open);
    if (open) setDate(todayStamp());
  }
  const savable = canAdd && noteIsSavable(text) && /^\d{4}-\d{2}-\d{2}$/.test(date) && !saving;

  const save = async () => {
    if (!savable) return;
    setSaving(true);
    try {
      if (await onSaveNote(date, text)) {
        setText('');
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} size="md" labelledBy={titleId} testId="organization-add-sources-dialog">
      <div className="flex flex-col gap-5">
        <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t('addSources')}
        </h2>
        <div className="flex flex-col gap-3">
          <Textarea
            label={t('noteLabel')}
            className="w-full"
            rows={6}
            autoGrow
            maxRows={14}
            value={text}
            placeholder={t('notePlaceholder')}
            onChange={(event) => setText(event.target.value)}
            data-testid="organization-note-text"
          />
          <div className="flex flex-wrap items-end justify-between gap-3">
            <Input
              type="date"
              label={t('noteDate')}
              className="w-44"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              data-testid="organization-note-date"
            />
            <Button size="sm" data-testid="organization-note-save" busy={saving} busyLabel={tForm('saving')} disabled={!savable} onClick={() => void save()}>
              {t('addNote')}
            </Button>
          </div>
        </div>
        <section className="flex flex-col gap-3 border-t border-[color:var(--color-divider)] pt-5" aria-labelledby={`${titleId}-files`}>
          <h3 id={`${titleId}-files`} className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">
            {t('filesHeading')}
          </h3>
          <p
            data-testid="organization-add-files-body"
            className={cn('text-body text-[color:var(--color-text-tertiary)]', sources.over && 'text-[color:var(--color-text-primary)]')}
          >
            {sources.over ? tLibrary('start.drop.over') : t('emptyBody')}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button
              variant="outline"
              size="sm"
              data-testid="organization-add-files"
              disabled={sources.busy || !canAdd}
              aria-busy={sources.addFeedback === 'working' || undefined}
              onClick={sources.addFiles}
              className="gap-2"
            >
              <ActionFeedbackGlyph state={sources.addFeedback} icon={<FilePlus2 size={ICON_SIZE.sm} aria-hidden />} size={ICON_SIZE.sm} />
              {tLibrary('sources.add')}
            </Button>
            <p data-testid="organization-copy-note" className="min-w-0 flex-1 text-label text-[color:var(--color-text-tertiary)]">{tLibrary('start.copyNote')}</p>
          </div>
        </section>
        <DialogFooter>
          {onOpenSources ? (
            <button
              type="button"
              data-testid="organization-add-open-sources"
              onClick={onOpenSources}
              className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'mr-auto' })}
            >
              {t('openSources', { fileManager: fileManager() })}
            </button>
          ) : null}
          <Button variant="ghost" size="sm" data-testid="organization-add-sources-close" onClick={onClose}>
            {t('close')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}
