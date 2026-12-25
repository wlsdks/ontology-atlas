import type { ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { LineRefusal } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import type { FocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Button, LiveAnnouncer } from '@/shared/ui';
import { SECTION_WORD } from '@/shared/ui/surfaces/banded-body';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { caseState, draftKey, hasOpenBlank, isCopied, nextCase, textToCopy, unsettledBy, waitsForRedo, withCopied, withDecider, withFilled, withOpened, type JobWork, type TaughtCase } from '../model/job-work';
import { blankLabel } from '../model/result-text';
import type { KeepRules } from '../model/use-keep-rules';
import { AnswerPanel, type Signing } from './AnswerPanel';
import type { ChangeWork } from './change-work';
import { ResultWords } from './ResultWords';
import { WritingSeconds } from './StateWords';
import { FIELD_GROUND, Warning } from './teach-parts';
import { useSignedLine } from './use-rule-words';

const HELD: Record<LineRefusal, 'rule' | 'blank' | 'shape'> = {
  'rule-not-given': 'rule', blank: 'blank', shape: 'shape', 'not-asked': 'shape', 'already-answered': 'shape', 'out-of-place': 'shape',
};
const COPIED_MS = 2000;
/** Opaque, since the letter scrolls under its foot. */
const CARD = 'bg-[color:var(--color-elevated)] bg-[image:linear-gradient(var(--color-overlay-2),var(--color-overlay-2))]';
const FOOT = 'sticky bottom-0 rounded-b-[calc(var(--radius-panel)-1px)] border-t px-6';

export interface LetterProps {
  work: JobWork;
  one: TaughtCase;
  signing: Signing;
  change: ChangeWork;
  keep: KeepRules['keep'];
  /** The page's one filled press may stand here; else it stands in the field or in a rule. */
  leads: boolean;
  onRedo: (caseId: number, note: string | null) => void;
  /** Does again a case whose answer is not in its result yet. */
  onRedoWaiting: (caseId: number) => void;
  /** Opens a case and goes to its letter. */
  onGoTo: (id: number) => void;
  focus: FocusIntent;
}

/** What the agent wrote for the open case, whole, and at its foot the one thing to do next. */
export function Letter(props: LetterProps) {
  const { work, one, change, onRedo, onRedoWaiting, focus } = props;
  const t = useTranslations('teachAi');
  const state = caseState(work, one);
  const isBusy = state.kind === 'writing' || state.kind === 'waiting';
  const isWrong = work.panel?.kind === 'wrong' && work.panel.caseId === one.id;
  const hasCopied = isCopied(work, one);
  const copy = () => {
    const text = textToCopy(work, one)!;
    void copyText(text).then((isDone) => isDone && change((now) => withCopied(now, one.id, text)));
  };
  return (
    <div
      ref={focus.target('letter')}
      tabIndex={-1}
      data-testid="teach-letter"
      data-letter={one.id}
      data-state={state.kind}
      className={cn('mt-6 rounded-panel border border-[color:var(--color-overlay-3)] outline-hidden focus-visible:border-[color:var(--color-border-strong)]', CARD)}
    >
      <LiveAnnouncer message={hasCopied ? t('results.copied') : ''} />
      {state.kind === 'held' ? (
        <div className="flex min-h-16 flex-wrap items-center gap-2 px-6 py-4">
          <Warning className="flex-1">{t(`held.${HELD[state.why]}`)}</Warning>
          <Button size="sm" variant={props.leads ? 'primary' : 'outline'} onClick={() => onRedo(one.id, null)}>{t('tryAgain')}</Button>
        </div>
      ) : (
        <>
          <div className="flex h-13 items-center gap-2 px-6">
            <h3 className={cn(SECTION_WORD, 'mr-auto')}>{t('results.answer')}</h3>
            {one.result === null || isBusy ? null : (
              <>
                {!work.madeUp && work.asked ? (
                  <Button size="xs" variant="ghost" onClick={copy} data-testid="teach-copy-blanks">
                    {hasCopied ? <Check size={ICON_SIZE.md} aria-hidden /> : <Copy size={ICON_SIZE.md} aria-hidden />}
                    {t(hasCopied ? 'results.copied' : 'results.copyWithBlanks')}
                  </Button>
                ) : null}
                {work.asked && waitsForRedo(work, one) ? (
                  // The question holds the foot, where this press stands otherwise.
                  <Button size="xs" variant="outline" onClick={() => onRedoWaiting(one.id)} data-testid="teach-redo">{t('results.redo')}</Button>
                ) : (
                  <Button
                    ref={focus.target('wrong')}
                    size="xs"
                    variant="outline"
                    aria-expanded={isWrong}
                    onClick={() => change((now) => ({ ...now, panel: isWrong ? null : { kind: 'wrong', caseId: one.id } }))}
                    className={cn(isWrong && 'bg-[color:var(--color-overlay-3)]')}
                  >
                    {t('wrong.press')}
                  </Button>
                )}
              </>
            )}
          </div>
          {one.result === null ? (
            <Standing className="px-6 pt-1.5 pb-7" work={work} one={one} />
          ) : (
            <>
              <ResultWords
                work={work}
                one={one}
                onAsk={(waiting) => {
                  change((now) => withOpened(now, one.id, waiting));
                  focus.focus(() => document.querySelector<HTMLElement>('[data-testid=teach-ask] textarea'), { preventScroll: true });
                }}
                onFill={(key, words) => change((now) => withFilled(now, one.id, key, words))}
              />
              <Foot {...props} isWrong={isWrong} onCopy={copy} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** That the agent is on it, or that its turn is still to come. */
function Standing({ work, one, className }: { work: JobWork; one: TaughtCase; className?: string }) {
  const t = useTranslations('teachAi');
  const state = caseState(work, one);
  return (
    <p data-testid="teach-writing" className={cn('flex min-w-0 items-center gap-2.5 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]', className)}>
      {state.kind === 'writing' ? (
        <>
          <span aria-hidden className="motion-writing-dot" />
          <WritingSeconds since={state.since} again={state.again} />
        </>
      ) : t(state.kind === 'waiting' ? 'results.waiting' : 'results.notDone')}
    </p>
  );
}

/** One state at a time: a panel a person opened, the question, the redo, or what to do with a finished result. */
function Foot({ work, one, signing, change, keep, leads, onRedo, onRedoWaiting, onGoTo, focus, isWrong, onCopy }: LetterProps & { isWrong: boolean; onCopy: () => void }) {
  const t = useTranslations('teachAi');
  const signed = useSignedLine();
  const { asked } = work;
  const setDraft = (key: string, words: string) => change((now) => ({ ...now, drafts: { ...now.drafts, [key]: words } }));
  const PANEL = cn(FOOT, FIELD_GROUND, 'bg-[color:var(--color-elevated)] pt-4.5 pb-5');

  if (isWrong) {
    const key = draftKey({ kind: 'wrong', caseId: one.id });
    return (
      <div className={cn(PANEL, 'border-[color:var(--color-divider)]')}>
        <AnswerPanel
          subject={key}
          takesFocus
          leads
          title={t('wrong.question')}
          placeholder={t('wrong.placeholder')}
          words={work.drafts[key] ?? ''}
          onWords={(words) => setDraft(key, words)}
          named={work.deciders[key] ?? null}
          onNamed={(name) => change((now) => withDecider(now, key, name))}
          signing={signing}
          onKeep={(words, by) => keep(work.id, { kind: 'wrong', caseId: one.id, about: t('wrong.about'), words }, by)}
          onCancel={() => {
            change((now) => ({ ...now, panel: null }));
            focus.focus('wrong');
          }}
          more={<Button size="sm" variant="outline" onClick={() => {
            onRedo(one.id, work.drafts[key] ?? null);
            focus.focus('letter', { preventScroll: true });
          }}>{t('wrong.onlyThis')}</Button>}
        />
      </div>
    );
  }
  if (asked) {
    const key = draftKey({ kind: 'ask', key: asked.key });
    const unsettled = unsettledBy(work, one, asked.key);
    const disagreeing = asked.disagree.flatMap((number) => work.rules?.rules.filter((rule) => rule.number === number) ?? []);
    return (
      <div data-testid="teach-ask" className={cn(PANEL, 'border-[color:var(--color-amber-source-a30)]')}>
        {unsettled ? <Warning className="motion-swap-in pb-2.5" testId="teach-unsettled">{t('ask.unsettled', { name: blankLabel(asked.about) })}</Warning> : null}
        <AnswerPanel
          subject={key}
          leads={leads}
          title={asked.question}
          placeholder={t('ask.placeholder')}
          words={work.drafts[key] ?? unsettled?.words ?? ''}
          standing={unsettled ?? undefined}
          refused={unsettled?.words}
          onWords={(words) => setDraft(key, words)}
          named={work.deciders[key] ?? null}
          onNamed={(name) => change((now) => withDecider(now, key, name))}
          signing={signing}
          onKeep={(words, by) => keep(work.id, { kind: 'answer', words, settled: { words }, typed: words }, by)}
          onDiffers={(words, by, typed) => keep(work.id, { kind: 'answer', words, settled: 'differs', typed }, by)}
          more={<CopyQuestion key={asked.key} question={asked.question} />}
        >
          {disagreeing.length > 1 ? (
            <div className="mt-2.5 flex min-w-0 flex-col gap-1 border-l border-[color:var(--color-border-strong)] pl-3" data-testid="teach-disagree">
              {disagreeing.map((rule) => (
                <p key={rule.number} className="flex gap-3 text-label leading-label text-[color:var(--color-text-secondary)]">
                  <span className="w-20 flex-none text-[color:var(--color-text-tertiary)]">{signed(rule).short}</span>
                  <span className="min-w-0 break-words">{rule.words}</span>
                </p>
              ))}
            </div>
          ) : null}
        </AnswerPanel>
      </div>
    );
  }

  const state = caseState(work, one);
  const isBusy = state.kind === 'writing' || state.kind === 'waiting';
  const next = nextCase(work);
  const primary = leads ? 'primary' : 'outline';
  const { doubt } = one.result!;
  const goOn = next ? <Button key="next" size="sm" variant={primary} onClick={() => onGoTo(next.id)} data-testid="teach-next">{t('results.next')}</Button> : null;
  let says: ReactNode = doubt ? <Warning className="flex-1" testId="teach-doubt" label={t('results.doubt')}>{doubt}</Warning> : null;
  let presses: ReactNode;
  if (isBusy) {
    says = <Standing className="flex-1" work={work} one={one} />;
    presses = goOn;
  } else if (waitsForRedo(work, one)) {
    presses = <Button size="sm" variant={primary} onClick={() => onRedoWaiting(one.id)} data-testid="teach-redo">{t('results.redo')}</Button>;
  } else if (work.madeUp) {
    if (!doubt && !goOn) return null;
    presses = goOn;
  } else {
    const hasCopied = isCopied(work, one);
    const label = t(hasOpenBlank(work, one) ? 'results.copyWithBlanks' : 'results.copy');
    presses = (
      <>
        {hasCopied ? goOn : null}
        <Button key="copy" size="sm" variant={hasCopied ? 'outline' : primary} onClick={onCopy} data-testid="teach-copy">
          <span className="grid justify-items-center">
            <span className="col-start-1 row-start-1 inline-flex items-center gap-2">
              {hasCopied ? <Check size={ICON_SIZE.md} aria-hidden /> : <Copy size={ICON_SIZE.md} aria-hidden />}
              {hasCopied ? t('results.copied') : label}
            </span>
            {/* Holds the width of the other word. */}
            <span aria-hidden className="invisible col-start-1 row-start-1 inline-flex h-0 gap-2">
              <Copy size={ICON_SIZE.md} />
              {hasCopied ? label : t('results.copied')}
            </span>
          </span>
        </Button>
      </>
    );
  }
  return (
    <div data-testid="teach-foot" className={cn(FOOT, CARD, 'flex min-h-16 items-center gap-2 border-[color:var(--color-divider)] py-4')}>
      {says}
      <div className="ml-auto flex flex-none items-center gap-2 pl-4">{presses}</div>
    </div>
  );
}

function CopyQuestion({ question }: { question: string }) {
  const t = useTranslations('teachAi');
  const { state, copy } = useCopyFeedback(COPIED_MS);
  return (
    <Button size="sm" variant="ghost" onClick={() => void copy(question)}>
      <Copy size={ICON_SIZE.md} aria-hidden />
      <span aria-live="polite">{t(state === 'copied' ? 'results.copied' : 'ask.copy')}</span>
    </Button>
  );
}
