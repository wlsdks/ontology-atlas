import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

/** The column every part of a document stands in: the text's own width and gutters. */
export const DOCUMENT_COLUMN = 'mx-auto max-w-[var(--measure-doc-column)] px-[var(--measure-doc-gutter)]';

interface Props {
  /** The document's file, from the folder. */
  path: string;
  title: string;
  /** The id of the text's own first heading, which `title` stands for. */
  titleAnchor?: string;
  /** What leads the file's line: a way back the document itself has. */
  before?: ReactNode;
  /** What the person may do with the file, at the right end of its line. */
  actions?: ReactNode;
  /** Whether the facts may take a second line; else the one fact that may be cut is. */
  isFactsWrapping?: boolean;
  /** The few facts a reader weighs the document by. */
  children: ReactNode;
  className?: string;
  testIds: { head: string; path: string; title: string; facts?: string };
}

/** A document's file, its name, and a line of facts: the head of every document read in the app. */
export function DocumentHead({ path, title, titleAnchor, before, actions, isFactsWrapping = false, children, className, testIds }: Props) {
  return (
    <header data-testid={testIds.head} className={cn(DOCUMENT_COLUMN, 'pt-7', className)}>
      <div className="flex min-h-8 items-center gap-4">
        {before}
        <p data-testid={testIds.path} title={path} className="min-w-0 flex-1 truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">
          {path}
        </p>
        {actions}
      </div>
      <h1
        id={titleAnchor}
        data-testid={testIds.title}
        className="mt-1.5 text-balance text-display leading-[1.875rem] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]"
      >
        {title}
      </h1>
      <div
        data-testid={testIds.facts}
        className={cn(
          'mt-2 flex min-w-0 items-center gap-4 text-body leading-body text-[color:var(--color-text-tertiary)]',
          isFactsWrapping ? 'flex-wrap gap-y-1' : 'whitespace-nowrap',
        )}
      >
        {children}
      </div>
    </header>
  );
}

/** What a person may do with the open file: say that words wait, the file's own buttons, then Edit. */
export function DocumentActions({ isTextWaiting, onEdit, children, testIds }: {
  /** An unsaved draft of the document waits. */
  isTextWaiting: boolean;
  onEdit: () => void;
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
      <Button size="sm" variant="outline" data-testid={testIds.edit} onClick={onEdit} className="ml-2">
        {t('edit')}
      </Button>
    </div>
  );
}
