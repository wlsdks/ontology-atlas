import { controlClass } from '../control-class';

/** The composer: one card holding the box and its footer of status, Stop and Send. */
export const CHAT_COMPOSER_CARD_CLASS =
  '@container/composer relative shrink-0 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)] transition-colors focus-within:border-[color:var(--color-indigo-focus-ring)]';

/** The round Send at the composer's lower right. */
export const CHAT_SEND_BUTTON_CLASS = controlClass({
  shape: 'pill',
  size: 'md',
  tone: 'onAccent',
  className: 'w-8 justify-center px-0',
});
