/** What a stopped turn says, live and kept: one quiet line as tall as the turn's last one. */
export const TRANSCRIPT_STOP_CLASS = 'flex min-h-6 items-center break-keep text-label leading-label text-[color:var(--color-text-tertiary)]';

/** Why the step above it failed: part of that step, so it stands under its words with no frame of its own. */
export const TRANSCRIPT_REASON_CLASS = '-mt-2.5 wrap-anywhere px-2.5 text-label leading-label text-[color:var(--color-text-secondary)]';

/** The bordered line a notice in the transcript is drawn as. */
export const TRANSCRIPT_NOTICE_CLASS =
  'break-keep rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)] px-2.5 py-1.5 text-label leading-prose text-[color:var(--color-text-secondary)]';
