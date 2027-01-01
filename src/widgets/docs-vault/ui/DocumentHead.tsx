import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { DocumentPath, DocumentPlaceMarks, type DocumentPlace } from './DocumentPlace';

/** The column every part of a document stands in: the text's own width and gutters. */
export const DOCUMENT_COLUMN = 'mx-auto max-w-[var(--measure-doc-column)] px-[var(--measure-doc-gutter)]';

const FACTS_ROW = 'flex min-w-0 items-center gap-4 whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)]';

interface Props {
  /** What stands over the title: the document's file, null while it is on no disk, which `unsaved` says... */
  path?: string | null;
  unsaved?: string;
  /** ...or, for a document of the map, what it belongs to; its file then stands with the facts. */
  place?: DocumentPlace;
  /** The name of what holds it, as the reader may press it. */
  holder?: ReactNode;
  title: string;
  /** The id of the text's own first heading, which `title` stands for. */
  titleAnchor?: string;
  /** What leads the file's line: a way back the document itself has. */
  before?: ReactNode;
  /** What the person may do with the file, at the right end of its line. */
  actions?: ReactNode;
  /** The few facts a reader weighs the document by. */
  children: ReactNode;
  /** Where the document came from, on a row of its own right under the facts. */
  origin?: ReactNode;
  className?: string;
  testIds: { head: string; path?: string; title: string; facts?: string };
}

/** A document's file, its name, and its facts: the head of every document read in the app. */
export function DocumentHead({ path = null, unsaved, place, holder, title, titleAnchor, before, actions, children, origin, className, testIds }: Props) {
  return (
    <header data-testid={testIds.head} className={cn(DOCUMENT_COLUMN, 'pt-7', className)}>
      <div className="relative">
        {place?.kind ? <DocumentPlaceMarks kind={place.kind} holder={place.holder?.kind ?? null} /> : null}
        <div className="flex min-h-8 items-center gap-4">
          {before}
          <div className="min-w-0 flex-1 text-body leading-body text-[color:var(--color-text-tertiary)]">
            {place ? (
              holder
            ) : path !== null ? (
              <DocumentPath path={path} testId={testIds.path ?? 'document-path'} />
            ) : (
              <p data-testid={testIds.path} className="truncate">{unsaved}</p>
            )}
          </div>
          {actions}
        </div>
        <h1
          id={titleAnchor}
          data-testid={testIds.title}
          className="mt-1.5 text-balance text-display leading-[1.875rem] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]"
        >
          {title}
        </h1>
      </div>
      <div
        data-testid={testIds.facts}
        className={cn('mt-2', FACTS_ROW)}
      >
        {children}
      </div>
      {origin ? <div className={FACTS_ROW}>{origin}</div> : null}
    </header>
  );
}

/** What a person may do with the open file: say that words wait, the file's own buttons, then Edit. */
export function DocumentActions({ isTextWaiting, onEdit, children, testIds }: {
  /** An unsaved draft of the document waits. */
  isTextWaiting: boolean;
  /** Null where the file takes no words. */
  onEdit: (() => void) | null;
  children?: ReactNode;
  testIds: { row: string; unsaved: string; edit: string };
}) {
  const t = useTranslations('vaultWidgets.documentHead');
  return (
    <div data-testid={testIds.row} className="flex flex-none items-center">
      {isTextWaiting ? (
        <span data-testid={testIds.unsaved} className="mr-3 text-label leading-label text-[color:var(--color-amber-docs-a95)]">
          {t('unsaved')}
        </span>
      ) : null}
      {children}
      {onEdit ? (
        <Button size="sm" variant="outline" data-testid={testIds.edit} onClick={onEdit} className="ml-2">
          {t('edit')}
        </Button>
      ) : null}
    </div>
  );
}
