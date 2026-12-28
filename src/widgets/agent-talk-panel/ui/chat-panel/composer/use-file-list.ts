import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useState, type KeyboardEvent, type RefObject } from 'react';

import { fileAt, useFilesThatFit, writeFile, type NamedFile } from '@/features/agent-talk';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { FileSheetProps } from '@/shared/ui/agent-dock/file-sheet';
import { typedRowId } from '@/shared/ui/agent-dock/typed-sheet';

import type { ChatT } from '../chat-panel-props';
import type { CommandList } from './use-command-list';

interface FileListOf {
  t: ChatT;
  program: TalkProgramId;
  folder: string | null;
  fixId: string | null;
  draft: string;
  setDraft: (draft: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** The message box has the keyboard and nothing stands in the way of a list. */
  canShow: boolean;
}

export interface FileList extends Pick<CommandList, 'takesKey' | 'box'> {
  sheet: FileSheetProps;
  onCaret: (text: string, at: number | null) => void;
}

/** The list of files while one is named behind an `@`: which rows it has, and what each key does. */
export function useFileList({ t, program, folder, fixId, draft, setDraft, inputRef, canShow }: FileListOf): FileList {
  const id = useId();
  /** The file the caret stood in, within the text it was in then; `caret` where Atlas wrote and it has yet to go there. */
  const [seen, setSeen] = useState<{ text: string; file: NamedFile | null; caret?: number } | null>(null);
  const file = seen?.text === draft ? seen.file : null;
  const onCaret = useCallback((text: string, at: number | null) => {
    const file = at === null ? null : fileAt(text, at);
    // The caret moves with every key, and the panel is drawn again only where a file is named.
    setSeen((last) => (file === null && last === null ? last : file && { text, file }));
  }, []);
  const goesTo = seen?.caret;
  useLayoutEffect(() => {
    if (goesTo !== undefined) inputRef.current?.setSelectionRange(goesTo, goesTo);
  }, [goesTo, inputRef, seen]);

  /** Closed with Escape, it stays so until another file is named. */
  const [closedAt, setClosedAt] = useState<number | null>(null);
  if (closedAt !== null && file?.start !== closedAt) setClosedAt(null);
  const isWanted = canShow && file !== null && file.start !== closedAt;
  const typed = isWanted ? file.typed : null;
  const { names, stands } = useFilesThatFit(folder, fixId, typed);
  const open = isWanted && stands !== 'goes';

  /** The row the person moved to, as long as nothing more is typed. */
  const [moved, setMoved] = useState<{ typed: string; name: string } | null>(null);
  const active = moved !== null && moved.typed === typed && names.includes(moved.name) ? moved.name : names[0] ?? null;

  const writes = (text: string, caret: number) => {
    setDraft(text);
    setSeen({ text, file: fileAt(text, caret), caret });
  };
  /** What was typed when Enter came before its rows did: the first of them is taken as they come. */
  const [awaited, setAwaited] = useState<string | null>(null);
  // Somebody who types on, or for whom nothing fits, waits for no row.
  if (awaited !== null && (awaited !== typed || !open)) setAwaited(null);
  const pick = (name: string) => {
    if (file === null) return;
    if (stands === 'looks') return setAwaited(file.typed);
    setAwaited(null);
    const written = writeFile(program, draft, file, name);
    writes(written.text, written.caret);
  };

  const pickAwaited = useEffectEvent(() => pick(names[0]!));
  const isHere = awaited !== null && awaited === typed && stands === 'fits';
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the key was pressed before Rust answered
    if (isHere) pickAwaited();
  }, [isHere]);

  const takesKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || file === null || active === null || isImeComposing(event)) return false;
    const { key, shiftKey, altKey, metaKey, ctrlKey } = event;
    const takes = () => {
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    if (key === 'Escape') {
      setClosedAt(file.start);
      return takes();
    }
    if (shiftKey || altKey || metaKey || ctrlKey) return false;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const at = names.indexOf(active);
      const to = key === 'ArrowDown' ? Math.min(at + 1, names.length - 1) : Math.max(at - 1, 0);
      setMoved({ typed: file.typed, name: names[to]! });
      return takes();
    }
    if (key === ' ' && file.typed.endsWith('/') && draft[file.end - 1] === '"') {
      // Within the quotes a space would be one of the name.
      writes(`${draft.slice(0, file.end)} ${draft.slice(file.end)}`, file.end + 1);
      return takes();
    }
    if (key !== 'Enter' && key !== 'Tab') return false;
    if (!event.repeat) pick(active);
    return takes();
  };

  return {
    onCaret,
    takesKey,
    sheet: {
      id, open, names, active, onPick: pick,
      label: t('fileList.label'),
      foot: file?.typed.endsWith('/') ? t('fileList.footInFolder') : t('fileList.foot'),
    },
    box: { 'aria-autocomplete': 'list', 'aria-controls': id, ...(active === null ? {} : { 'aria-activedescendant': typedRowId(id, active) }) },
  };
}
