import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { Button, controlClass, OntologyMapKindGlyph, Textarea } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { domainTitle, labelOf, type ConceptLabel } from '../model/concept-labels';

/** The selected unknown in full: its concept, the files it names, and for a question the one field that answers it. */
export function UnknownDetail({
  row,
  labels,
  answerBlockedReason,
  onAnswer,
}: {
  row: RecordedUnknown;
  labels: ReadonlyMap<string, ConceptLabel>;
  /** Why an answer cannot start now, or `null` when it can. */
  answerBlockedReason: string | null;
  onAnswer: (answer: string) => void;
}) {
  const t = useTranslations('unknowns');
  const tKinds = useTranslations('kinds');
  const tMap = useTranslations('branchReview.map');
  const tDetail = useTranslations('fullDetail.handoff');
  const concept = labelOf(labels, row.slug);
  const raised = row.state === 'raised';
  const linkClass = cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'atlas-touch-floor');

  return (
    <section aria-live="polite" data-testid="unknowns-detail" data-unknown-state={row.state} className="flex min-w-0 max-w-[var(--measure-prose)] flex-col gap-4">
      {raised ? (
        <p className="text-body-lg text-[color:var(--color-text-primary)]">{t('raised')}</p>
      ) : null}
      {row.statement.trim() ? (
        <p data-testid="unknowns-detail-statement" className={cn('whitespace-pre-wrap break-words', raised ? 'text-body text-[color:var(--color-text-secondary)]' : 'text-body-lg text-[color:var(--color-text-primary)]')}>
          {row.statement}
        </p>
      ) : null}
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex min-w-0 items-center gap-2 text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {concept.kind ? <OntologyMapKindGlyph kind={concept.kind} size={14} className="flex-none" /> : null}
          <span className="min-w-0 break-words">{concept.title}</span>
        </p>
        <p className="text-label text-[color:var(--color-text-tertiary)]">
          {[
            concept.kind ? tKinds(concept.kind === 'domain' || concept.kind === 'capability' || concept.kind === 'element' ? concept.kind : 'unknown') : null,
            concept.domain ? domainTitle(labels, concept.domain) : null,
          ].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {raised ? null : (
          <Link {...topologyReturnAddress(row.slug)} data-testid="unknowns-show-on-map" className={linkClass}>{tMap('show')}</Link>
        )}
        <Link {...docsVaultAddress({ slug: row.slug })} data-testid="unknowns-open-document" className={linkClass}>{tDetail('openDocument')}</Link>
      </div>
      {row.paths.length > 0 && !raised ? (
        <ul data-testid="unknowns-detail-paths" className="flex min-w-0 flex-col gap-1">
          {row.paths.map((path) => (
            <li key={path} className="break-all font-mono text-label text-[color:var(--color-text-secondary)]">{path}</li>
          ))}
        </ul>
      ) : null}
      {row.state === 'question' ? (
        <AnswerField key={`${row.slug}:${row.line}`} blockedReason={answerBlockedReason} onAnswer={onAnswer} />
      ) : null}
    </section>
  );
}

function AnswerField({ blockedReason, onAnswer }: { blockedReason: string | null; onAnswer: (answer: string) => void }) {
  const t = useTranslations('unknowns');
  const [answer, setAnswer] = useState('');
  const ready = answer.trim() !== '' && blockedReason === null;
  const submit = () => {
    if (!ready) return;
    onAnswer(answer);
    setAnswer('');
  };
  return (
    <form
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        label={t('answerLabel')}
        data-testid="unknowns-answer"
        value={answer}
        autoGrow
        maxRows={8}
        onChange={(event) => setAnswer(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
          event.preventDefault();
          submit();
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          size="sm"
          data-testid="unknowns-record-answer"
          disabled={!ready}
          aria-describedby={blockedReason ? 'unknowns-answer-blocked' : undefined}
          className="atlas-touch-floor"
        >
          {t('answerAction')}
        </Button>
        {blockedReason ? (
          <p id="unknowns-answer-blocked" className="text-label text-[color:var(--color-text-tertiary)]">{blockedReason}</p>
        ) : null}
      </div>
    </form>
  );
}
