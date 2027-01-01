import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import type { TalkView } from '@/shared/contract/task-asks';
import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import { useTranscriptFollow } from '@/shared/lib/agent-chat/use-transcript-follow';
import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button } from '@/shared/ui';
import { CHAT_STEP_ACT_CLASS, CHAT_STEP_CODE_CLASS, CHAT_STEP_ROW_CLASS, ChatToolRun } from '@/shared/ui/agent-dock/chat-tool-row';
import { chatTranscriptMask, ChatTranscriptPane } from '@/shared/ui/agent-dock/chat-transcript-pane';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph } from '@/widgets/work-monitor';

import type { SubagentRow } from '../../../model/work/subagents';
import { aboutStep, actOf, recordOf, type StepLine } from '../../../model/talk/talk-rows';
import { WaitAge } from '../head/WaitingMark';
import { SUBAGENT_GLYPH, SubagentTime } from '../result/SubagentsCard';
import { FOCUS_CLASS, RAISED_CLASS } from '../work-classes';
import { KindRow } from './StepRows';
import { COLUMN_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useMissingKeys } from './past-talk';
import { TaskFolder, useShownCommand } from './use-shown-command';

/** The work it was given, whole, as the step that started it holds it. */
function useGiven(of: TalkOf, line: string | null): string | null {
  const [given, setGiven] = useState<string | null>(null);
  useEffect(() => {
    if (line === null) return undefined;
    let isLeft = false;
    void call('task_talk_step', { of, step: line }).then((reply) => {
      const what = reply.kind === 'ok' ? reply.value.given : null;
      const prompt = what?.kind === 'tool' ? what.fields.find(({ name }) => name === 'prompt')?.value : undefined;
      if (!isLeft) setGiven(prompt?.trim() || null);
    });
    return () => {
      isLeft = true;
    };
  }, [of, line]);
  return given;
}

/** Its first steps may lie before the lines held here: only the turn it worked in tells. */
const mayGoFurtherBack = ({ lines, earlier, letGo }: TalkView, first: StepLine | undefined) => first !== undefined && (earlier > 0 || letGo > 0) && lines[0]?.turn === first.turn;

function Now({ line, asks, nowMs }: { line: StepLine; asks: boolean; nowMs: number }) {
  const t = useTranslations('workStatus.conversation');
  const { step, startedAt } = line.body;
  const act = actOf(step);
  const { shown, whole } = useShownCommand()(aboutStep(step));
  return (
    <ChatToolRun isJoined={false}>
      <div data-testid="subagent-now" className={CHAT_STEP_ROW_CLASS}>
        <StateGlyph glyph={asks ? 'waits' : 'works'} />
        {act === 'used' ? null : <span className={CHAT_STEP_ACT_CLASS}>{t(act)}</span>}
        <span title={whole} className={CHAT_STEP_CODE_CLASS}>{shown}</span>
        {startedAt === null ? null : <span className="flex-none tabular-nums text-[color:var(--color-text-tertiary)]"><WaitAge sinceMs={Date.parse(startedAt)} nowMs={nowMs} /></span>}
      </div>
    </ChatToolRun>
  );
}

export interface SubagentRecordProps {
  of: TalkOf;
  folder: string;
  talk: TaskTalk;
  row: SubagentRow & { id: string };
  /** What the middle goes back to. */
  place: 'talk' | 'terminal';
  nowMs: number;
  onClose: () => void;
}

/** What one subagent was given and did, in the middle in place of its agent: to read, as nobody can write to it. */
export default function SubagentRecord({ of, folder, talk: store, row, place, nowMs, onClose }: SubagentRecordProps) {
  const t = useTranslations('workStatus.subagents');
  const ofTalk = useTranslations('workStatus.conversation');
  const chat = useTranslations('agentTalk');
  const missing = useMissingKeys();
  const { talk, isEarlierLost } = useSyncExternalStore(store.subscribe, store.read);
  const lines = talk?.lines;
  const { rows, now } = useMemo(() => recordOf(lines ?? [], row.id), [lines, row.id]);
  const first = rows[0]?.steps[0] ?? now ?? undefined;
  const isCut = talk !== null && mayGoFurtherBack(talk, first);
  const canLoad = isCut && talk.earlier > 0 && !isEarlierLost;
  useEffect(() => {
    if (canLoad) void store.loadEarlier();
  }, [canLoad, lines, store]);
  const given = useGiven(of, row.handedBy);
  const [scrollerRef, contentRef] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const { jumpVisible, follow, stay } = useTranscriptFollow({ scrollerRef, contentRef, reducedMotion: usePrefersReducedMotion() });
  const close = useCallback(() => onClose(), [onClose]);
  useEscapeLayer({ open: true, onEscape: close });
  return (
    <section aria-label={row.name} data-testid="work-subagent-record" data-subagent-record className="absolute inset-0 z-2 flex min-h-0 flex-col bg-[color:var(--color-elevated)]">
      <header className="flex h-13 flex-none items-center gap-2.5 border-b border-[color:var(--color-divider)] pl-2.5 pr-4 text-body leading-body">
        <Button size="sm" variant="ghost" data-testid="work-subagent-back" className={cn('mr-1.5 flex-none', RAISED_CLASS)} onClick={onClose}><ChevronLeft aria-hidden size={ICON_SIZE.sm} />{ofTalk(`view.${place}`)}</Button>
        <StateGlyph glyph={SUBAGENT_GLYPH[row.does]} isQuiet />
        <h2 title={row.name} className="min-w-0 truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{row.name}</h2>
        <span className="ml-auto flex-none tabular-nums text-[color:var(--color-text-secondary)]"><SubagentTime row={row} nowMs={nowMs} /></span>
      </header>
      <ChatTranscriptPane listRef={scrollerRef} contentRef={contentRef} listTestId="subagent-scroller" jumpTestId="subagent-jump" jumpLabel={chat('jumpToLatest')} jumpShown={jumpVisible} inert={false} mask={chatTranscriptMask(false, jumpVisible)} logLabel={row.name} onScrolledChange={() => {}} onJumpToLatest={follow}>
        <div className={cn(COLUMN_CLASS, 'flex flex-col gap-3 pb-5 pt-6')}>
          {given === null ? null : (
            <div className="pb-1">
              <h3 className="px-3.5 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('given')}</h3>
              <p tabIndex={0} data-testid="subagent-given" className={cn('atlas-scroll-quiet max-h-60 select-text overflow-y-auto whitespace-pre-wrap break-keep rounded-card px-3.5 py-3 text-body-lg leading-body-lg text-[color:var(--color-text-primary)] wrap-anywhere', RAISED_CLASS, FOCUS_CLASS)}>{spelledOut(given)}</p>
            </div>
          )}
          {isCut && !canLoad ? <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{ofTalk(missing.earlier)}</p> : null}
          <TaskFolder value={folder}>
            {rows.length > 0 ? <div>{rows.map((kind) => <KindRow key={kind.key} of={of} kind={kind} onPress={stay} />)}</div> : null}
            {now ? <Now line={now} asks={row.does === 'waits'} nowMs={nowMs} /> : null}
          </TaskFolder>
        </div>
      </ChatTranscriptPane>
      <p className="grid h-11 flex-none place-items-center text-body leading-body text-[color:var(--color-text-tertiary)]">{t('viewOnly')}</p>
    </section>
  );
}
