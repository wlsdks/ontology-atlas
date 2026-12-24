import type { RefObject } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import type { JobEntry, NotRead } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Button, RowDisclosure } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { draftKey, slugOfJob, whoKey, type JobWork } from '../model/job-work';
import type { KeepRules } from '../model/use-keep-rules';
import { AnswerPanel } from './AnswerPanel';
import { ASKING_PRESS, BODY, ROW_PRESS, TERTIARY, TWO_PARTS } from './teach-parts';
import type { ChangeWork } from './change-work';
import { useSignedLine } from './use-rule-words';

/** The rules that stand, in the person's words, each with who settled it and a press to correct it. */
export function RulesList({ work, signs, change, keep, last, onUndo, mayScroll }: {
  work: JobWork;
  signs: string | null;
  change: ChangeWork;
  keep: KeepRules['keep'];
  /** The number of the rule kept last, while it can be taken back. */
  last: number | null;
  onUndo: () => void;
  mayScroll: RefObject<boolean>;
}) {
  const t = useTranslations('teachAi');
  const signed = useSignedLine();
  const focus = useFocusIntent();
  // Until something is kept, the sentence is the one rule, signed by nobody.
  const unkept = work.jobPath === null;
  const rules: readonly JobEntry[] = unkept
    ? [{ number: 1, about: work.name, question: null, words: work.sentence, decidedBy: '', typedBy: '', day: '', isJobSentence: true, replaces: null }]
    : work.rules?.rules ?? [];
  const correct = (rule: JobEntry) => change((now) => ({ ...now, panel: { kind: 'correct', rule: rule.number }, drafts: { ...now.drafts, [draftKey({ kind: 'correct', rule: rule.number })]: now.drafts[draftKey({ kind: 'correct', rule: rule.number })] ?? rule.words } }));
  return (
    <ol className="@container flex min-w-0 flex-col" data-testid="teach-rules">
      {rules.map((rule) => {
        const panel = { kind: 'correct', rule: rule.number } as const;
        const isOpen = work.panel?.kind === 'correct' && work.panel.rule === rule.number;
        const by = unkept ? null : signed(rule);
        const close = () => {
          change((now) => ({ ...now, panel: null }));
          focus.focus(`correct:${rule.number}`);
        };
        return (
          <li key={rule.number} className="border-b border-[color:var(--color-divider)] last:border-b-0">
            <div className={cn(TWO_PARTS, 'group/row px-2 py-2')}>
              <p className="break-words text-body leading-body text-[color:var(--color-text-tertiary)]">
                {rule.isJobSentence ? t('rules.first') : rule.question ?? t('wrong.press')}
              </p>
              <div className="flex min-w-0 items-baseline justify-between gap-6">
                <span className={cn(BODY, 'min-w-0 whitespace-pre-line break-words')}>{rule.words}</span>
                <span className="flex flex-none items-baseline gap-1">
                  {by ? <span className={cn(TERTIARY, 'tabular-nums')}>{by.line}</span> : null}
                  {rule.number === last ? <Button size="xs" variant="ghost" onClick={onUndo} className={cn(ASKING_PRESS, '-my-1 -mr-2')} data-testid="teach-undo">{t('undo.press')}</Button> : null}
                  <Button
                    ref={focus.target(`correct:${rule.number}`)}
                    size="xs"
                    variant="ghost"
                    aria-label={t('rules.correctOne', { words: rule.words })}
                    aria-expanded={isOpen}
                    onClick={() => (isOpen ? close() : correct(rule))}
                    className={cn(ROW_PRESS, '-my-1 -mr-2')}
                  >
                    {t('rules.correct')}
                  </Button>
                </span>
              </div>
            </div>
            <RowDisclosure open={isOpen} id={`teach-correct-${rule.number}`} className="px-2 pb-3">
              <AnswerPanel
                subject={`correct:${rule.number}`}
                title={rule.question ?? t('wrong.question')}
                placeholder={t('ask.placeholder')}
                words={work.drafts[draftKey(panel)] ?? rule.words}
                onWords={(words) => change((now) => ({ ...now, drafts: { ...now.drafts, [draftKey(panel)]: words } }))}
                standing={{ words: rule.words, decidedBy: rule.decidedBy }}
                signs={signs}
                who={work.drafts[whoKey(draftKey(panel))] ?? ''}
                onWho={(who) => change((now) => ({ ...now, drafts: { ...now.drafts, [whoKey(draftKey(panel))]: who } }))}
                onKeep={(words, decidedBy) => keep(work.id, { kind: 'correct', rule, words, settled: { words }, typed: words }, decidedBy)}
                onDiffers={rule.question === null ? undefined : (words, decidedBy, typed) => keep(work.id, { kind: 'correct', rule, words, settled: 'differs', typed }, decidedBy)}
                onCancel={close}
                mayScroll={mayScroll}
              />
            </RowDisclosure>
          </li>
        );
      })}
      {(work.rules?.notRead ?? []).map((part) => <UnreadPart key={String(part.line)} part={part} jobPath={work.jobPath} />)}
    </ol>
  );
}

/** What the heading of an unread part is about: `## 7. Delivery fee` without its number. */
const headingOf = (part: NotRead) => (part.text.split('\n', 1)[0] ?? '').replace(/^##\s*(?:\d+\.\s+)?/u, '').trim();

/** A part of the file that counts as no rule: what it is about, why, and the way to the file. */
function UnreadPart({ part, jobPath }: { part: NotRead; jobPath: string | null }) {
  const t = useTranslations('teachAi');
  const navigate = useNavigate({ from: '/$locale' });
  return (
    <li className={cn(TWO_PARTS, 'border-b border-[color:var(--color-divider)] px-2 py-2 last:border-b-0')} data-testid="teach-unread-part">
      <p className="break-words text-body leading-body text-[color:var(--color-text-tertiary)]">
        {(part.reason === 'outside-section' ? '' : headingOf(part)) || t('rules.aboveFirst')}
      </p>
      <div className="flex min-w-0 items-start justify-between gap-6">
        <p className="flex min-w-0 items-start gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
          <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="mt-1 flex-none text-[color:var(--color-status-warning)]" />
          <span className="min-w-0 break-words">{t(`rules.notReadWhy.${part.reason}`)}</span>
        </p>
        {jobPath ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => void navigate(docsVaultAddress({ slug: slugOfJob(jobPath) }))}
            className={cn(ASKING_PRESS, '-my-1 -mr-2 flex-none')}
          >
            {t('rules.openFile')}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
