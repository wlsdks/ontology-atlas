import { useState, type RefObject } from 'react';
import { Copy, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { LineRefusal } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { useFocusIntent, type FocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Button, RowDisclosure } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { askedAt, draftKey, hasOpenBlank, isQueued, unsettledBy, waitsForRedo, whoKey, wordsInBlank, type JobWork, type TaughtCase } from '../model/job-work';
import { blankLabel, copiedText } from '../model/result-text';
import type { KeepRules } from '../model/use-keep-rules';
import { AnswerPanel } from './AnswerPanel';
import type { ChangeWork } from './change-work';
import { ResultWords } from './ResultWords';
import { ASKING_PRESS, ROW_PRESS, TERTIARY, TWO_PARTS } from './teach-parts';
import { useSignedLine } from './use-rule-words';

const COPIED_MS = 2000;
/** A closing panel and the one that opens elsewhere change height together, over the settle step. */
const TOGETHER = '[--motion-base:var(--motion-settle)]';
const HELD: Record<LineRefusal, 'rule' | 'blank' | 'shape'> = {
  'rule-not-given': 'rule', blank: 'blank', shape: 'shape', 'not-asked': 'shape', 'already-answered': 'shape', 'out-of-place': 'shape',
};

interface RowProps {
  work: JobWork;
  signs: string | null;
  change: ChangeWork;
  keep: KeepRules['keep'];
  onRedo: (caseId: number, note: string | null) => void;
  /** Does again a case whose answer is not in its result yet. */
  onRedoWaiting: (caseId: number) => void;
  /** Its press is not the latest: a question opens in its own row. */
  isEarlier: boolean;
  mayScroll: RefObject<boolean>;
}

/** Cases with their results, made-up ones in a dashed box of their own. */
export function Results({ cases, isEarlier = false, ...props }: Omit<RowProps, 'isEarlier'> & { cases: readonly TaughtCase[]; isEarlier?: boolean }) {
  const t = useTranslations('teachAi');
  const focus = useFocusIntent();
  const { work } = props;
  const id = isEarlier ? 'teach-results-earlier' : 'teach-results';
  // The agent does not say which case it is on; it does them in order.
  const writing = cases.find((one) => one.redoing && one.result === null)?.id;
  return (
    <section aria-labelledby={id} className="@container flex min-w-0 flex-col">
      <h3 id={id} className="sr-only">{t(isEarlier ? 'results.earlier' : 'results.heading', { count: cases.length })}</h3>
      <ul aria-label={t('results.label')} data-testid={id} className={cn('flex min-w-0 flex-col', work.madeUp && 'rounded-card border border-dashed border-[color:var(--color-border-strong)] px-5')}>
        {cases.map((one) => <ResultRow key={one.id} one={one} isWriting={one.id === writing} isEarlier={isEarlier} focus={focus} {...props} />)}
      </ul>
    </section>
  );
}

function ResultRow({ one, isWriting, isEarlier, focus, work, signs, change, keep, onRedo, onRedoWaiting, mayScroll }: RowProps & { one: TaughtCase; isWriting: boolean; focus: FocusIntent }) {
  const t = useTranslations('teachAi');
  const signed = useSignedLine();
  const { state: copied, copy } = useCopyFeedback(COPIED_MS);
  const asked = work.panel === null && work.asked?.caseId === one.id ? work.asked : null;
  // A closing panel keeps the question it had.
  const [shown, setShown] = useState(asked);
  if (asked && asked !== shown) setShown(asked);

  const failed = asked ? unsettledBy(work, one, asked.key) : null;
  const [unsettled, setUnsettled] = useState(failed);
  if (asked && failed !== unsettled) setUnsettled(failed);

  const isLong = one.text.length > 200 || one.text.split('\n').length > 6;
  const isWrong = work.panel?.kind === 'wrong' && work.panel.caseId === one.id;
  const wrong = { kind: 'wrong', caseId: one.id } as const;
  const setDraft = (key: string, words: string) => change((now) => ({ ...now, drafts: { ...now.drafts, [key]: words } }));
  const sign = (key: string) => ({ signs, who: work.drafts[whoKey(key)] ?? '', onWho: (who: string) => setDraft(whoKey(key), who) });
  const closeWrong = () => {
    change((now) => ({ ...now, panel: null }));
    focus.focus(`wrong:${one.id}`);
  };

  const question = shown ? { kind: 'ask', key: shown.key } as const : null;
  const disagreeing = shown?.disagree.flatMap((number) => work.rules?.rules.filter((rule) => rule.number === number) ?? []) ?? [];
  const askPanel = (
    <div className={TOGETHER} onTransitionEnd={(event) => {
      const panel = event.currentTarget;
      if (event.propertyName === 'height' && asked && panel.contains(document.activeElement)) panel.scrollIntoView({ block: 'nearest' });
    }}>
      <RowDisclosure open={asked !== null} id={`teach-ask-${one.id}`} className="py-2">
        {shown && question ? (
          <AnswerPanel
            subject={`ask:${shown.key}`}
            title={shown.question}
            placeholder={t('ask.placeholder')}
            words={work.drafts[draftKey(question)] ?? unsettled?.words ?? ''}
            standing={unsettled ?? undefined}
            onWords={(words) => setDraft(draftKey(question), words)}
            {...sign(draftKey(question))}
            onKeep={(words, decidedBy) => keep(work.id, { kind: 'answer', words, settled: { words }, typed: words }, decidedBy)}
            onDiffers={(words, decidedBy, typed) => keep(work.id, { kind: 'answer', words, settled: 'differs', typed }, decidedBy)}
            aside={<CopyQuestion key={shown.key} question={shown.question} />}
            mayScroll={mayScroll}
          >
            {unsettled ? <p className="break-words text-label leading-label text-[color:var(--color-text-secondary)]" data-testid="teach-unsettled">{t('ask.unsettled', { name: blankLabel(shown.about) })}</p> : null}
            {disagreeing.length > 1 ? (
              <div className="flex min-w-0 flex-col gap-1 border-l border-[color:var(--color-border-strong)] pl-3" data-testid="teach-disagree">
                {disagreeing.map((rule) => (
                  <p key={rule.number} className="flex gap-3 text-label leading-label text-[color:var(--color-text-secondary)]">
                    <span className="w-20 flex-none text-[color:var(--color-text-tertiary)]">{signed(rule).short}</span>
                    <span className="min-w-0 break-words">{rule.words}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </AnswerPanel>
        ) : null}
      </RowDisclosure>
    </div>
  );

  const waits = hasOpenBlank(work, one);
  // Nothing yet, and nothing to say of it: its text stands alone.
  const isEmpty = one.result === null && one.held === null && !isWriting;
  return (
    <li data-testid="teach-result" className={cn(TWO_PARTS, 'group/row motion-row-in border-b border-[color:var(--color-divider)] py-3 last:border-b-0', !work.madeUp && 'px-2')}>
      <p title={isLong ? one.text : undefined} className="line-clamp-6 self-start whitespace-pre-line break-words text-body leading-body text-[color:var(--color-text-tertiary)]">{one.text}</p>
      <div className={cn('flex min-w-0 items-start gap-6', isEmpty && 'hidden')}>
        <div className="min-w-0 flex-1">
          {one.result?.doubt ? (
            // Read before the text is copied, and no part of it.
            <p className="flex items-start gap-1.5 pb-2 text-label leading-label text-[color:var(--color-text-secondary)]" data-testid="teach-doubt">
              <TriangleAlert size={ICON_SIZE.sm} role="img" aria-label={t('results.doubt')} className="mt-0.5 flex-none text-[color:var(--color-status-warning)]" />
              <span className="min-w-0 break-words">{one.result.doubt}</span>
            </p>
          ) : null}
          {one.result ? (
            <ResultWords
              work={work}
              one={one}
              at={shown?.key ?? null}
              panel={askPanel}
              onAsk={(waiting) => change((now) => ({ ...now, panel: null, asked: isEarlier ? { ...waiting, caseId: one.id } : askedAt(now, waiting) ?? now.asked }))}
              onFill={(key, words) => change((now) => ({
                ...now,
                cases: now.cases.map((other) => {
                  if (other.id !== one.id) return other;
                  const { [key]: _before, ...filled } = other.filled;
                  return { ...other, filled: words ? { ...filled, [key]: words } : filled };
                }),
              }))}
            />
          ) : one.held === null ? (
            isWriting ? <p className={cn(TERTIARY, 'motion-swap-in leading-body')} data-testid="teach-writing">{t('results.writing')}</p> : null
          ) : (
            <p className="flex min-w-0 flex-wrap items-center gap-3 text-body leading-body text-[color:var(--color-text-secondary)]">
              <span className="min-w-0">{t(`held.${HELD[one.held]}`)}</span>
              {one.redoing || isQueued(work, one) ? <span className={TERTIARY}>{t(one.redoing ? 'results.rewriting' : 'results.waiting')}</span>
                : <Button size="xs" variant="outline" onClick={() => onRedo(one.id, null)}>{t('tryAgain')}</Button>}
            </p>
          )}
          <RowDisclosure open={isWrong} id={`teach-wrong-${one.id}`} className="pt-3">
            <AnswerPanel
              subject={`wrong:${one.id}`}
              title={t('wrong.question')}
              placeholder={t('wrong.placeholder')}
              words={work.drafts[draftKey(wrong)] ?? ''}
              onWords={(words) => setDraft(draftKey(wrong), words)}
              {...sign(draftKey(wrong))}
              onKeep={(words, decidedBy) => keep(work.id, { kind: 'wrong', caseId: one.id, about: t('wrong.about'), words }, decidedBy)}
              onCancel={closeWrong}
              more={<Button size="sm" variant="outline" onClick={() => {
                onRedo(one.id, work.drafts[draftKey(wrong)] ?? null);
                focus.focus(`wrong:${one.id}`);
              }}>{t('wrong.onlyThis')}</Button>}
              mayScroll={mayScroll}
            />
          </RowDisclosure>
        </div>
        {one.result ? (
          <div className="-my-1 flex h-7 flex-none items-center gap-1">
            <span className="grid items-center justify-items-end">
              {/* As wide as the longest of what can stand here, so the text and a panel in it keep their width. */}
              {[t('wrong.press'), t('results.redo'), t('results.rewriting'), t('results.waiting')].map((label) => (
                <span key={label} aria-hidden className={cn('invisible col-start-1 row-start-1 h-0 border-x border-transparent pl-3 text-body font-[var(--font-weight-signature)]', !work.madeUp && 'pr-3')}>{label}</span>
              ))}
              {one.redoing || isQueued(work, one) ? <span className={cn(TERTIARY, 'col-start-1 row-start-1', !work.madeUp && 'px-3')}>{t(one.redoing ? 'results.rewriting' : 'results.waiting')}</span> : waitsForRedo(work, one) ? (
                <Button size="xs" variant="ghost" onClick={() => onRedoWaiting(one.id)} className={cn(ASKING_PRESS, 'col-start-1 row-start-1', work.madeUp && '-mr-3')} data-testid="teach-redo">
                  {t('results.redo')}
                </Button>
              ) : (
                <Button
                  ref={focus.target(`wrong:${one.id}`)}
                  size="xs"
                  variant="ghost"
                  aria-expanded={isWrong}
                  onClick={() => (isWrong ? closeWrong() : change((now) => ({ ...now, panel: wrong })))}
                  className={cn(ROW_PRESS, 'col-start-1 row-start-1', work.madeUp && '-mr-3')}
                >
                  {t('wrong.press')}
                </Button>
              )}
            </span>
            {work.madeUp ? null : (
              <span className="grid min-w-26 items-center justify-items-end">
                {/* Every row's slot is as wide as the longest label, so the press beside it stands in one line. */}
                <span aria-hidden className="invisible col-start-1 row-start-1 flex h-0 items-center gap-1.5 pl-3 text-body">
                  <Copy size={ICON_SIZE.sm} />
                  {t('results.copyWithBlanks')}
                </span>
                <Button
                  size="xs"
                  variant={waits ? 'ghost' : 'outline'}
                  disabled={one.redoing}
                  onClick={() => void copy(copiedText(one.result!.text, (key) => wordsInBlank(work, one, key)))}
                  className={cn('col-start-1 row-start-1 gap-1.5', waits && ASKING_PRESS)}
                  data-testid="teach-copy"
                >
                  <Copy size={ICON_SIZE.sm} aria-hidden />
                  <span aria-live="polite">{t(copied === 'copied' ? 'results.copied' : waits ? 'results.copyWithBlanks' : 'results.copy')}</span>
                </Button>
              </span>
            )}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function CopyQuestion({ question }: { question: string }) {
  const t = useTranslations('teachAi');
  const { state, copy } = useCopyFeedback(COPIED_MS);
  return (
    <Button size="xs" variant="ghost" className="-my-1 -mr-3 flex-none gap-1.5" onClick={() => void copy(question)}>
      <Copy size={ICON_SIZE.sm} aria-hidden />
      <span aria-live="polite">{t(state === 'copied' ? 'results.copied' : 'ask.copy')}</span>
    </Button>
  );
}
