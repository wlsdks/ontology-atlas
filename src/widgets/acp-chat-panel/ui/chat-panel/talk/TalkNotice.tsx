import { needsTerminal, OpenTerminal, useNoticeWords, type BoxNotice } from '@/features/talk-box';

/** What became of the last message or Stop, in Work's words. */
export function TalkNotice({ notice, onOpenTerminal }: { notice: BoxNotice; onOpenTerminal: () => void }) {
  const wordsOf = useNoticeWords();
  return (
    <div role="status" data-testid="acp-chat-talk-notice" className="flex min-w-0 items-center gap-2 pt-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
      <p className="min-w-0 break-keep">{wordsOf(notice)}</p>
      {needsTerminal(notice) ? <OpenTerminal onPress={onOpenTerminal} /> : null}
    </div>
  );
}
