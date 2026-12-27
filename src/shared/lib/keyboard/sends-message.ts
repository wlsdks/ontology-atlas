import type { KeyboardEvent } from 'react';

import { chatSendKey } from '../preferences/agent-default-preferences';
import { holdsCommandKey } from './command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

/** Whether this press in a message box sends it. An Enter that finishes a syllable never does. */
export function sendsMessage(event: KeyboardEvent): boolean {
  if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return false;
  return chatSendKey.read() === 'enter' || holdsCommandKey(event);
}
