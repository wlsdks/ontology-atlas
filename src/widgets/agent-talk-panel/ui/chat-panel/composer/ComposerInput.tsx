import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react';

import type { StrayKey } from '@/shared/lib/keyboard/stray-key';
import { ComposerText } from '@/shared/ui/agent-dock/chat-composer';

import type { ChatT } from '../chat-panel-props';
import type { CommandList } from './use-command-list';
import type { FileList } from './use-file-list';

interface ComposerInputProps {
  t: ChatT;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  mirrorRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setComposerFocused: (focused: boolean) => void;
  composerSubject: string | null;
  /** What is sent now goes out after the turn that runs. */
  queues: boolean;
  canType: boolean;
  submit: () => void;
  /** Knows an Enter or Escape that was meant for the card that stood before. */
  strayKey: StrayKey;
  commands: CommandList;
  files: FileList;
  /** The keys a program takes at its input line. */
  takesBoxKey: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
}

export function ComposerInput({
  t,
  inputRef,
  mirrorRef,
  draft,
  setDraft,
  setComposerFocused,
  composerSubject,
  queues,
  canType,
  submit,
  strayKey,
  commands,
  files,
  takesBoxKey,
}: ComposerInputProps) {
  const takesKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (strayKey.takes(e)) {
      e.preventDefault();
      return true;
    }
    return commands.takesKey(e) || files.takesKey(e) || takesBoxKey(e);
  };
  return (
    <ComposerText
      inputRef={inputRef}
      mirrorRef={mirrorRef}
      mirrorTestId="talk-composer-mirror"
      label={t('composerLabel')}
      placeholder={queues ? t('composerPlaceholderQueues') : composerSubject ? t('composerPlaceholderSubject', { subject: composerSubject }) : t('composerPlaceholder')}
      text={draft}
      onWrite={setDraft}
      onCaret={files.onCaret}
      isDisabled={!canType}
      onFocusChange={setComposerFocused}
      takesKey={takesKey}
      onSubmit={submit}
      list={files.sheet.open ? files.box : commands.box}
    />
  );
}
