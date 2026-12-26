import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react';

import type { AcpSlashCommand } from '@/features/acp-session';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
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
  canType: boolean;
  slash: {
    open: boolean;
    matches: readonly AcpSlashCommand[];
    activeIndex: number;
    setActive: Dispatch<SetStateAction<number>>;
    setDismissed: Dispatch<SetStateAction<boolean>>;
    choose: (name: string) => void;
  };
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
  canType,
  slash,
  submit,
  strayKey,
}: ComposerInputProps) {
  const takesKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (strayKey.takes(e)) {
      e.preventDefault();
      return true;
    }
    if (!slash.open) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      slash.setActive((previous) => (previous + step + slash.matches.length) % slash.matches.length);
    } else if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) {
      slash.choose(slash.matches[slash.activeIndex]?.name ?? slash.matches[0].name);
    } else if (e.key === 'Escape') {
      slash.setDismissed(true);
    } else {
      return false;
    }
    e.preventDefault();
    return true;
  };
  return (
    <ComposerText
      inputRef={inputRef}
      mirrorRef={mirrorRef}
      mirrorTestId="acp-chat-composer-mirror"
      label={t('composerLabel')}
      placeholder={composerSubject ? t('composerPlaceholderSubject', { subject: composerSubject }) : t('composerPlaceholder')}
      text={draft}
      onWrite={(text) => {
        setDraft(text);
        slash.setDismissed(false);
      }}
      isDisabled={!canType}
      isFocused={composerFocused}
      onFocusChange={setComposerFocused}
      takesKey={takesKey}
      onSubmit={submit}
    />
  );
}
