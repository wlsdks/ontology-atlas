import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { proposedLines, spelledOut } from '@/features/acp-session';
import type { Field, TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { ChangedLines } from '@/shared/ui/changed-lines/changed-lines';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';

import { commandSteps } from '../../../model/work/command-steps';

const CODE = 'font-terminal text-terminal leading-code [font-variant-ligatures:none] [tab-size:2]';
const TEXT = `${CODE} whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-primary)]`;
/** Letters a row of the card holds; only the height of parts not drawn yet reads it. */
const COLUMNS = 90;
const NO_COMPONENTS = {};

/** What is asked, whole: nothing the agent sent is left out. A choice is drawn by `Questions`. */
export function AskedThing({ what }: { what: Exclude<TaskAsk['what'], { kind: 'choice' }> }) {
  switch (what.kind) {
    case 'command': return <><Lines text={what.command} steps /><Fields fields={what.others} below /></>;
    case 'write': return <><Lines text={what.text} /><Fields fields={what.others} below /></>;
    case 'edit': return <><Edit before={what.before} after={what.after} /><Fields fields={what.others} below /></>;
    case 'tool': return <><p className={TEXT}>{spelledOut(what.name)}</p><Fields fields={what.fields} below /></>;
    case 'plan': return <div className={cn(CHAT_MARKDOWN, 'max-w-(--measure-prose)')}><ChatMarkdown text={spelledOut(what.plan)} components={NO_COMPONENTS} /></div>;
  }
}

/** Several lines with their numbers; one alone as it is, or a step of it on each row. */
function Lines({ text, steps = false }: { text: string; steps?: boolean }) {
  const lines = text.replace(/\n$/, '').split('\n');
  if (lines.length === 1) {
    const rows = steps ? commandSteps(text) : [text];
    return <div className={TEXT}>{rows.map((row, at) => <span key={at} className="block min-h-4.5 pl-[2ch] -indent-[2ch]">{spelledOut(row)}</span>)}</div>;
  }
  return (
    <div className={TEXT}>
      {lines.map((line, at) => (
        <div key={at} className="grid min-h-4.5 gap-x-[2ch]" style={{ gridTemplateColumns: `${String(lines.length).length}ch minmax(0,1fr)` }}>
          <span aria-hidden className="select-none text-right text-[color:var(--color-text-tertiary)]">{at + 1}</span>
          <span>{spelledOut(line)}</span>
        </div>
      ))}
    </div>
  );
}

function Edit({ before, after }: { before: string; after: string }) {
  const t = useTranslations('workStatus.startWork.file');
  const lines = useMemo(() => proposedLines({ before, after }), [before, after]);
  const labels = useMemo(() => ({ added: t('added'), removed: t('removed') }), [t]);
  return <div className="-mx-4.5 [--git-code-gutter:2.25rem]"><ChangedLines lines={lines} labels={labels} columns={COLUMNS} /></div>;
}

function Fields({ fields, below = false }: { fields: readonly Field[]; below?: boolean }) {
  if (fields.length === 0) return null;
  return (
    <dl data-testid="work-ask-fields" className={cn(CODE, 'grid grid-cols-[fit-content(14rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5', below && 'mt-2.5')}>
      {fields.map(({ name, value }) => (
        <div key={name} className="contents">
          <dt className="wrap-anywhere text-[color:var(--color-text-tertiary)]">{spelledOut(name)}</dt>
          <dd className="whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-primary)]">{spelledOut(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';
const SAID = 'wrap-anywhere text-body leading-body text-[color:var(--color-text-secondary)]';
const MINUTE_MS = 60_000;

/** Under what is asked: the agent's own words for it, where it starts, and what a press would do beyond it. */
export function AboutAsked({ ask }: { ask: TaskAsk }) {
  const t = useTranslations('workStatus.answerHere');
  const { what, elsewhere } = ask;
  if (what.kind === 'plan') return <p className={SAID}>{t('planAsks')}</p>;
  if (what.kind === 'write') return <p className={SAID}>{t(what.text === '' ? 'emptiesFile' : 'wholeFile')}</p>;
  if (what.kind === 'edit') return what.everywhere ? <p className={SAID}>{t('everywhere')}</p> : null;
  if (what.kind !== 'command') return null;
  const limit = what.limitMs === null ? null : what.limitMs >= MINUTE_MS ? t('limitMinutes', { count: Math.round(what.limitMs / MINUTE_MS) }) : t('limitSeconds', { count: Math.ceil(what.limitMs / 1000) });
  return (
    <div className="grid gap-0.5">
      {what.description !== null || elsewhere === null ? (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {what.description === null ? null : <p className={SAID}>“{spelledOut(what.description)}”</p>}
          {elsewhere === null ? <p className={QUIET}>{t('startsHere')}</p> : null}
        </div>
      ) : null}
      {elsewhere === null ? null : (
        <p data-testid="work-ask-folder" className="text-body leading-body text-[color:var(--color-status-warning)]">
          {t('startsOutside')} <span className={TEXT}>{spelledOut(elsewhere)}</span>
        </p>
      )}
      {what.inBackground || limit ? <p className={cn(QUIET, 'flex flex-wrap gap-x-3')}>{what.inBackground ? <span>{t('background')}</span> : null}{limit ? <span>{limit}</span> : null}</p> : null}
    </div>
  );
}
