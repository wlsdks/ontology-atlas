import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react';

import type { StrayKey } from '@/shared/lib/keyboard/stray-key';
import { ComposerText } from '@/shared/ui/agent-dock/chat-composer';

import type { ChatT } from '../chat-panel-props';

interface ComposerInputProps {
  t: ChatT;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  mirrorRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  composerFocused: boolean;
  setComposerFocused: (focused: boolean) => void;
  composerSubject: string | null;
  /** What is sent now goes out after the turn that runs. */
  queues: boolean;
  canType: boolean;
  submit: () => void;
  /** Knows an Enter or Escape that was meant for the card that stood before. */
  strayKey: StrayKey;
}

export function ComposerInput({
  t,
  inputRef,
  mirrorRef,
  draft,
  setDraft,
  composerFocused,
  setComposerFocused,
  composerSubject,
  queues,
  canType,
  submit,
  strayKey,
}: ComposerInputProps) {
  const takesKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (strayKey.takes(e)) {
      e.preventDefault();
      return true;
    }
    return false;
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
      isDisabled={!canType}
      isFocused={composerFocused}
      onFocusChange={setComposerFocused}
      takesKey={takesKey}
      onSubmit={submit}
    />
  );
}
