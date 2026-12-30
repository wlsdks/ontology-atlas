import type { ReactNode } from 'react';

import type { SessionTalk } from '@/features/agent-talk';
import { needsTerminal, OpenTerminal, useNoticeWords, type BoxNotice } from '@/features/talk-box';

import { useToolsLeftOut } from '@/shared/lib/connectors/tools-left-out';

import type { ChatT } from '../chat-panel-props';
import { useProgramOfPanel } from './program-context';
import { lineKeyOf } from './TalkTerminal';

function NoticeRow({ testId, onOpenTerminal, children }: { testId: string; onOpenTerminal: (() => void) | null; children: ReactNode }) {
  return (
    <div role="status" data-testid={testId} className="flex min-w-0 items-center gap-2 pt-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
      <p className="min-w-0 break-keep">{children}</p>
      {onOpenTerminal ? <OpenTerminal onPress={onOpenTerminal} /> : null}
    </div>
  );
}

/** What became of the last message or Stop, in Work's words. No `onOpenTerminal` while the terminal stands there already. */
export function TalkNotice({ notice, onOpenTerminal }: { notice: BoxNotice; onOpenTerminal: (() => void) | null }) {
  const wordsOf = useNoticeWords(useProgramOfPanel().program);
  return <NoticeRow testId="talk-notice" onOpenTerminal={needsTerminal(notice) ? onOpenTerminal : null}>{wordsOf(notice)}</NoticeRow>;
}

/** Only the terminal can go on, and the person went back to the conversation. */
export function NeedsTerminalNotice({ t, needs, onOpenTerminal }: { t: ChatT; needs: NonNullable<SessionTalk['needs']>; onOpenTerminal: () => void }) {
  const { program, name } = useProgramOfPanel();
  return <NoticeRow testId="talk-needs-terminal" onOpenTerminal={onOpenTerminal}>{t(`talk.away.${lineKeyOf(needs, program)}`, { program: name })}</NoticeRow>;
}

/** For a command the list does not have: it runs all the same, and this says where its answer shows. */
export function CommandsNotice({ t, isKnown, onOpenTerminal }: { t: ChatT; isKnown: boolean; onOpenTerminal: (() => void) | null }) {
  const { name } = useProgramOfPanel();
  return <NoticeRow testId="talk-commands-in-terminal" onOpenTerminal={onOpenTerminal}>{t(isKnown ? 'talk.commands' : 'talk.commandUnknown', { program: name })}</NoticeRow>;
}

/** Codex tells nothing of a message before it is finished, which may take minutes. */
export function WholeWordsNotice({ t, onOpenTerminal }: { t: ChatT; onOpenTerminal: () => void }) {
  return <NoticeRow testId="talk-whole-words" onOpenTerminal={onOpenTerminal}>{t('talk.wholeWords')}</NoticeRow>;
}

/** Codex is handed no connected tool, so it leaves none out. */
export function ToolsLeftOutNotice({ t, folder }: { t: ChatT; folder: string | null }) {
  const { program } = useProgramOfPanel();
  const tools = useToolsLeftOut(folder);
  if (program !== 'claude-code' || tools.length === 0) return null;
  return <NoticeRow testId="talk-tools-left-out" onOpenTerminal={null}>{t('talk.toolsLeftOut', { tools: tools.join(', ') })}</NoticeRow>;
}
