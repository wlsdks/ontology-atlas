import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { JobEntry, NotRead as UnreadEntry } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent, type FocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, controlClass, RowDisclosure } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { draftKey, withDecider, type JobWork } from '../model/job-work';
import { blankLabel } from '../model/result-text';
import { RULES_HEADING_ID, type KeepRules } from '../model/use-keep-rules';
import { AnswerPanel, type Signing } from './AnswerPanel';
import type { ChangeWork } from './change-work';
import { FIELD_GROUND, FOCUS_RING, KeepFailure, SECTION_WORD, TERTIARY, useOpenFile, Warning } from './teach-parts';
import { useSignedLine } from './use-rule-words';

const LINK = controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' });
const PART = 'border-b border-[color:var(--color-divider)] py-3.25 last:border-b-0';

const ADD = { kind: 'add' } as const;
const ADD_KEY = draftKey(ADD);

/** The rules that stand; until the job's file is read, the sentence is the one rule, signed by nobody. */
export const standingRules = (work: JobWork): readonly JobEntry[] => work.rules === null && work.sentence
  ? [{ number: 1, about: work.name, question: null, words: work.sentence, decidedBy: '', typedBy: '', day: '', isJobSentence: true, replaces: null }]
  : work.rules?.rules ?? [];

/** The heading, which says how many were settled beside the first description. */
export function useRulesHeading(work: JobWork): string {
  const t = useTranslations('teachAi');
  const count = standingRules(work).filter((rule) => !rule.isJobSentence).length;
  return count > 0 ? t('rules.count', { count }) : t('rules.heading');
}

/** What was settled, in the person's words, the newest first; each is pressed to correct it in its place. */
export function RulesColumn({ work, signing, change, rules, isAlone, focus }: {
  work: JobWork;
  signing: Signing;
  change: ChangeWork;
  rules: Pick<KeepRules, 'keep' | 'writeAgain' | 'undo' | 'last'>;
  /** No case is open beside them. */
  isAlone: boolean;
  focus: FocusIntent;
}) {
  const t = useTranslations('teachAi');
  const heading = useRulesHeading(work);
  const openFile = useOpenFile();
  const [failure, setFailure] = useState<string | null>(null);
  const isKept = work.jobPath !== null;
  // A file that cannot be read takes no rule.
  const canAdd = !(isKept && work.file === 'unreadable');
  const isAdding = work.panel?.kind === 'add';
  const last = rules.last?.workId === work.id ? rules.last : null;
  const sorted = [...standingRules(work)].sort((a, b) => Number(a.isJobSentence) - Number(b.isJobSentence) || b.number - a.number);
  const undoLast = () => {
    if (!last) return;
    // The press goes with the rule, and the question that comes back is not to catch the focus.
    document.getElementById(RULES_HEADING_ID)?.focus({ preventScroll: true });
    void rules.undo(last);
  };
  // The key presses the Undo that stands on this page, never an act of another screen.
  useTypingShortcuts([{ combo: { key: 'z', meta: true, withoutShift: true }, onFire: undoLast, disabled: last === null }]);
  const notRead = work.rules?.notRead ?? [];
  const told = failure !== null && (!isKept || work.file !== 'there') ? <div className="pt-2"><KeepFailure why={failure} /></div> : null;
  return (
    <section aria-labelledby={RULES_HEADING_ID} data-testid="teach-rules" className="min-w-0">
      <div className="flex items-baseline justify-between gap-4">
        <h3 id={RULES_HEADING_ID} tabIndex={-1} className={cn(SECTION_WORD, 'w-fit tabular-nums', FOCUS_RING)}>{heading}</h3>
        {canAdd ? <button ref={focus.target(ADD_KEY)} type="button" aria-expanded={isAdding} aria-controls="teach-add" onClick={() => change((now) => ({ ...now, panel: isAdding ? null : ADD }))} data-testid="teach-add-rule" className={LINK}>{t('rules.add')}</button> : null}
      </div>
      <RowDisclosure open={canAdd && isAdding} id="teach-add" className={cn('pt-2 pb-3.25', FIELD_GROUND)}>
        <AnswerPanel
          subject={ADD_KEY}
          takesFocus
          leads
          isTitled={false}
          title={t('rules.add')}
          placeholder={t('rules.addPlaceholder')}
          words={work.drafts[ADD_KEY] ?? ''}
          onWords={(words) => change((now) => ({ ...now, drafts: { ...now.drafts, [ADD_KEY]: words } }))}
          named={work.deciders[ADD_KEY] ?? null}
          onNamed={(name) => change((now) => withDecider(now, ADD_KEY, name))}
          signing={signing}
          onKeep={(words, by) => rules.keep(work.id, { kind: 'add', about: t('rules.addedAbout'), words }, by)}
          onCancel={() => {
            change((now) => ({ ...now, panel: null }));
            focus.focus(ADD_KEY);
          }}
        />
      </RowDisclosure>
      {isKept && work.file === 'gone' ? (
        <div className="border-b border-[color:var(--color-divider)] pt-2 pb-3.25">
          <Warning role="status">{t('rules.gone')}</Warning>
          <WriteAgain press={() => rules.writeAgain(work.id)} onFailure={setFailure} />
          {told}
        </div>
      ) : work.jobPath !== null && work.file === 'unreadable' ? (
        <div className="border-b border-[color:var(--color-divider)] pt-2 pb-3.25">
          <Warning role="status">{t('rules.unreadable', { file: work.jobPath })}</Warning>
          <Button size="xs" variant="outline" onClick={() => openFile(work.jobPath!)} className="mt-2" data-testid="teach-open-file">{t('rules.openFile')}</Button>
        </div>
      ) : null}
      <ol>
        {sorted.map((rule) => (
          <Rule
            key={rule.number}
            rule={rule}
            work={work}
            signing={signing}
            change={change}
            keep={rules.keep}
            isAlone={isAlone}
            focus={focus}
            onUndo={rule.number === last?.rule ? undoLast : null}
          />
        ))}
      </ol>
      {isKept ? null : (
        <div className="border-t border-[color:var(--color-divider)] pt-3.25" data-testid="teach-not-saved">
          <p className={TERTIARY}>{t('rules.notSaved')}</p>
          <KeepJob work={work} signing={signing} keep={rules.keep} onFailure={setFailure} />
          {told}
        </div>
      )}
      {notRead.length > 0 ? <UnreadParts parts={notRead} jobPath={work.jobPath!} /> : null}
    </section>
  );
}

function Rule({ rule, work, signing, change, keep, isAlone, focus, onUndo }: {
  rule: JobEntry;
  work: JobWork;
  signing: Signing;
  change: ChangeWork;
  keep: KeepRules['keep'];
  isAlone: boolean;
  focus: FocusIntent;
  /** For the rule kept last, while it can be taken back. */
  onUndo: (() => void) | null;
}) {
  const t = useTranslations('teachAi');
  const signed = useSignedLine();
  const panel = { kind: 'correct', rule: rule.number } as const;
  const key = draftKey(panel);
  const isOpen = work.panel?.kind === 'correct' && work.panel.rule === rule.number;
  const about = rule.isJobSentence ? t('rules.first') : blankLabel(rule.about);
  const close = () => {
    change((now) => ({ ...now, panel: null }));
    focus.focus(key);
  };
  return (
    <li data-testid="teach-rule" className={cn(PART, 'relative')}>
      {isOpen ? (
        <p className={cn(TERTIARY, 'flex items-baseline justify-between gap-2.5')}>
          <span className="min-w-0 break-words">{about}</span>
          {rule.day ? <span className="flex-none tabular-nums">{signed(rule).line}</span> : null}
        </p>
      ) : (
        <button
          ref={focus.target(key)}
          type="button"
          aria-label={t('rules.correctOne', { words: rule.words })}
          aria-expanded={false}
          onClick={() => change((now) => ({ ...now, panel }))}
          className={cn('group block w-full rounded-micro text-left', FOCUS_RING)}
        >
          <span className={cn(TERTIARY, 'flex items-baseline gap-2.5')}>
            <span className="min-w-0 flex-1 break-words">{about}</span>
            <span aria-hidden className="flex-none text-[color:var(--color-text-secondary)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100">{t('rules.correct')}</span>
            {/* Room for the press that stands over it. */}
            {onUndo ? <span aria-hidden className="invisible flex-none">{t('undo.press')}</span> : null}
          </span>
          <span className={cn('mt-0.75 block whitespace-pre-line text-pretty text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]', isAlone ? 'text-body-lg leading-body-lg' : 'text-body leading-body')}>{rule.words}</span>
        </button>
      )}
      {onUndo && !isOpen ? <button type="button" onClick={onUndo} data-testid="teach-undo" className={cn(LINK, 'absolute top-2.25 right-0')}>{t('undo.press')}</button> : null}
      <RowDisclosure open={isOpen} id={`teach-correct-${rule.number}`} className={cn('pt-1', FIELD_GROUND)}>
        <AnswerPanel
          subject={key}
          takesFocus
          leads
          isTitled={false}
          title={rule.question ?? t('wrong.question')}
          placeholder={t('ask.placeholder')}
          words={work.drafts[key] ?? rule.words}
          onWords={(words) => change((now) => ({ ...now, drafts: { ...now.drafts, [key]: words } }))}
          standing={{ words: rule.words, decidedBy: rule.decidedBy }}
          named={work.deciders[key] ?? null}
          onNamed={(name) => change((now) => withDecider(now, key, name))}
          signing={signing}
          onKeep={(words, by) => keep(work.id, { kind: 'correct', rule, words, settled: { words }, typed: words }, by)}
          onDiffers={rule.question === null ? undefined : (words, by, typed) => keep(work.id, { kind: 'correct', rule, words, settled: 'differs', typed }, by)}
          onCancel={close}
        />
      </RowDisclosure>
    </li>
  );
}

/** What the heading of an unread part is about: `## 7. Delivery fee` without its number. */
const headingOf = (part: UnreadEntry) => (part.text.split('\n', 1)[0] ?? '').replace(/^##\s*(?:\d+\.\s+)?/u, '').trim();

/** The parts of the file that count as no rule: what each is about, why, and the way to the file. */
function UnreadParts({ parts, jobPath }: { parts: readonly UnreadEntry[]; jobPath: string }) {
  const t = useTranslations('teachAi');
  const openFile = useOpenFile();
  const [isOpen, setIsOpen] = useState(false);
  const Fold = isOpen ? ChevronDown : ChevronRight;
  return (
    <div className="border-t border-[color:var(--color-divider)] pt-1.5">
      <button type="button" aria-expanded={isOpen} aria-controls="teach-unread" onClick={() => setIsOpen(!isOpen)} data-testid="teach-unread" className={cn('flex min-h-8 w-full items-center gap-2 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_RING)}>
        <Fold size={ICON_SIZE.md} aria-hidden className="flex-none" />
        <span className="min-w-0 flex-1 tabular-nums">{t('rules.notRead', { count: parts.length })}</span>
        <TriangleAlert size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-status-warning)]" />
      </button>
      <RowDisclosure open={isOpen} id="teach-unread" className="pt-1">
        {parts.map((part) => (
          <div key={String(part.line)} className="pb-3" data-testid="teach-unread-part">
            <p className="text-body leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{(part.reason === 'outside-section' ? '' : headingOf(part)) || t('rules.aboveFirst')}</p>
            <p className={cn(TERTIARY, 'pt-1')}>{t(`rules.notReadWhy.${part.reason}`)}</p>
          </div>
        ))}
        <Button size="xs" variant="outline" onClick={() => openFile(jobPath)}>{t('rules.openFile')}</Button>
      </RowDisclosure>
    </div>
  );
}

interface Saying {
  /** Says why nothing was kept; `null` takes it away. */
  onFailure: (why: string | null) => void;
}

function WriteAgain({ press, onFailure }: Saying & { press: () => Promise<string | null> }): ReactNode {
  const t = useTranslations('teachAi');
  const [isWriting, setIsWriting] = useState(false);
  const write = async () => {
    setIsWriting(true);
    onFailure(null);
    onFailure(await press());
    setIsWriting(false);
  };
  return <Button size="xs" variant="outline" busy={isWriting} onClick={() => void write()} className="mt-2" data-testid="teach-write-again">{t('rules.saveAgain')}</Button>;
}

/** Keeps a job as it stands, questions left or not. The first keep of a folder asks for a name first. */
function KeepJob({ work, signing, keep, onFailure }: Saying & { work: JobWork; signing: Signing; keep: KeepRules['keep'] }) {
  const t = useTranslations('teachAi');
  const focus = useFocusIntent();
  const [asksName, setAsksName] = useState(false);
  const [isKeeping, setIsKeeping] = useState(false);
  const { signs, who, onWho } = signing;
  const name = (signs ?? who).trim();
  const press = async () => {
    if (isKeeping) return;
    // A name typed elsewhere, or put back by an Undo, is seen before it signs.
    if (!name || (signs === null && !asksName)) {
      setAsksName(true);
      return;
    }
    setIsKeeping(true);
    onFailure(null);
    onFailure(await keep(work.id, { kind: 'sentence' }, { decidedBy: name, typedBy: name }));
    setIsKeeping(false);
  };
  return (
    <div className={cn('flex flex-wrap items-center gap-2 pt-2', FIELD_GROUND)}>
      {asksName && signs === null ? (
        <>
          <span aria-hidden className={cn(TERTIARY, 'motion-swap-in w-full')}>{t('ask.sign')}</span>
          <Input
            autoFocus
            size="sm"
            aria-label={t('ask.sign')}
            placeholder={t('ask.signExample')}
            value={who}
            onChange={(event) => onWho(event.target.value)}
            onKeyDown={(event) => {
              if (isImeComposing(event)) return;
              if (event.key === 'Enter' && name) void press();
              else if (event.key === 'Escape') {
                setAsksName(false);
                focus.focus('press');
              } else return;
              event.preventDefault();
              event.stopPropagation();
            }}
            className="motion-swap-in w-48"
          />
        </>
      ) : null}
      <Button ref={focus.target('press')} size="xs" variant="outline" busy={isKeeping} disabled={asksName && !name} onClick={() => void press()} data-testid="teach-keep-job">{t('made.keep')}</Button>
    </div>
  );
}
