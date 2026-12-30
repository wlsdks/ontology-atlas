import type { ReactNode, RefObject } from 'react';
import { ArrowDown } from 'lucide-react';

import { chatTextSize } from '@/shared/lib/preferences/text-size';

import { ChromeChip } from '../controls/chrome-chip';
import { Surface } from '../surfaces/surface';

/**
 * The fade at the transcript's edges: at the top once it scrolled, at the bottom above the
 * Jump to latest chip while it shows.
 */
export function chatTranscriptMask(scrolled: boolean, jumpShown: boolean): string | undefined {
  if (!scrolled && !jumpShown) return undefined;
  return `linear-gradient(to bottom, ${scrolled ? 'transparent 0, black var(--tabbar-edge-fade)' : 'black 0'}, ${jumpShown ? 'black calc(100% - var(--chrome-tile-size) - var(--tabbar-edge-fade)), transparent calc(100% - var(--chrome-tile-size))' : 'black 100%'})`;
}

/**
 * A conversation's scroll area. It starts at the top and keeps the reader's place; when something
 * lands below a reader who scrolled up, Jump to latest appears at its foot.
 */
export function ChatTranscriptPane({
  listRef,
  contentRef,
  listTestId,
  jumpTestId,
  jumpLabel,
  jumpShown,
  inert,
  mask,
  onScrolledChange,
  onJumpToLatest,
  logLabel,
  children,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  listTestId: string;
  jumpTestId: string;
  jumpLabel: string;
  jumpShown: boolean;
  inert: boolean;
  mask: string | undefined;
  onScrolledChange: (scrolled: boolean) => void;
  onJumpToLatest: () => void;
  /** Names the area as a log that is read by its reader and not aloud, and gives it the keyboard's scrolling. */
  logLabel?: string;
  children: ReactNode;
}) {
  const textSize = chatTextSize.use();
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        data-testid={listTestId}
        data-chat-scroller=""
        data-jump-band={jumpShown ? 'true' : undefined}
        inert={inert ? true : undefined}
        {...(logLabel === undefined ? null : { role: 'log', 'aria-live': 'off', 'aria-label': logLabel, tabIndex: 0 })}
        onScroll={(event) => onScrolledChange(event.currentTarget.scrollTop > 1)}
        style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
        className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <div ref={contentRef} data-chat-text={textSize} className="flex flex-1 flex-col gap-3">
          {children}
        </div>
      </div>
      <Surface
        open={jumpShown}
        origin="bottom center"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-2"
      >
        <ChromeChip
          data-testid={jumpTestId}
          icon={<ArrowDown aria-hidden className="text-[color:var(--color-text-tertiary)]" />}
          onClick={onJumpToLatest}
          // A chat stands on the app's warm ground, not on the map the chip was made for.
          className="pointer-events-auto max-w-full border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)] text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-frame)]"
        >
          {jumpLabel}
        </ChromeChip>
      </Surface>
    </div>
  );
}
