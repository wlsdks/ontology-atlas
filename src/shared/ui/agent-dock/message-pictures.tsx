import { X } from 'lucide-react';
import { lazy, useState, type ClipboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { holdsPictureOnly, keepPictures, usePicturesIn, withMarks, withoutPicture, type ShownPicture } from '@/shared/lib/agent-chat/chat-pictures';
import { cn } from '@/shared/lib/cn';

import { IconButton } from '../controls/controls';
import { SilentSuspense } from '../fallbacks/silent-suspense';
import { ICON_SIZE } from '../tokens/icon-size';

const EarlierPictures = lazy(() => import('./EarlierPictures').then((module) => ({ default: module.EarlierPictures })));

function PictureRow({ pictures, onRemove, className }: { pictures: readonly ShownPicture[]; onRemove?: (number: number) => void; className?: string }) {
  const t = useTranslations('messagePictures');
  if (pictures.length === 0) return null;
  return (
    <ul data-testid="message-pictures" className={cn('flex flex-wrap gap-2', className)}>
      {pictures.map(({ number, url }) => (
        <li key={number} className="relative">
          <img src={url} alt={t('name', { number })} title={t('name', { number })} className="size-16 rounded-chip border border-[color:var(--color-border-soft)] object-cover" />
          {onRemove ? (
            <IconButton size="xs" label={t('remove', { number })} onClick={() => onRemove(number)} className="absolute right-0.5 top-0.5 bg-[color:var(--color-elevated)]">
              <X size={ICON_SIZE.sm} aria-hidden />
            </IconButton>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The pictures `text` holds a mark of, small. `onRemove` where it is still written. */
export function MessagePictures({ text, onRemove, className }: { text: string; onRemove?: (number: number) => void; className?: string }) {
  const { pasted, earlier } = usePicturesIn(text, onRemove !== undefined);
  return (
    <>
      <PictureRow pictures={pasted} onRemove={onRemove} className={className} />
      {earlier.length > 0 ? (
        <SilentSuspense>
          <EarlierPictures pictures={earlier}>{(shown) => <PictureRow pictures={shown} className={className} />}</EarlierPictures>
        </SilentSuspense>
      ) : null}
    </>
  );
}

/** Takes a pasted picture into a message box: its mark goes where the caret stands. */
export function usePicturePaste(onWrite: (text: string) => void) {
  const [isLost, setIsLost] = useState(false);
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { clipboardData, currentTarget: box } = event;
    setIsLost(false);
    if (!holdsPictureOnly(clipboardData)) return;
    event.preventDefault();
    void keepPictures(clipboardData).then((marks) => {
      setIsLost(marks === null);
      if (marks !== null) onWrite(withMarks(box, marks));
    });
  };
  return { isLost, onPaste };
}

/** Beside the text of a message box: the pictures in it, or that one was not taken. */
export function PicturesOfBox({ text, isLost, onWrite, className }: { text: string; isLost: boolean; onWrite: (text: string) => void; className?: string }) {
  const t = useTranslations('messagePictures');
  return (
    <>
      <MessagePictures text={text} onRemove={(number) => onWrite(withoutPicture(text, number))} className={cn('mb-2', className)} />
      {isLost ? <p role="status" data-testid="picture-lost" className={cn('mb-2 break-keep text-label leading-label text-[color:var(--color-text-secondary)]', className)}>{t('notKept')}</p> : null}
    </>
  );
}
