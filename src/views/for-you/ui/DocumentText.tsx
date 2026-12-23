import { Fragment } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { authoredParts } from '@/shared/lib/concept-display/authored-text';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

import { MONO, PRIMARY, SECONDARY, STAGE_HALVES, TERTIARY } from './stage-parts';

/** A path to a file: folders, then a name with an extension, with the lines it cites when it names them. */
const SOURCE_PATH = /^[^\s/]+(?:\/[^\s/]+)*\/([^\s/]+\.[A-Za-z0-9]+(?::[^\s/]+)?)$/;

interface LinePart {
  text: string;
  code: boolean;
  /** The whole path where `text` is only its file name. */
  path: string | null;
}

/**
 * A document's sentence in the parts it is drawn in: backtick code apart from prose, and a source
 * path in parentheses, which only cites the sentence, as its file name. Any other path is part of
 * the sentence and stays whole. O(n) in its characters.
 */
export function documentLineParts(text: string): LinePart[] {
  let depth = 0;
  return authoredParts(text).map((part) => {
    if (!part.code) {
      for (const character of part.text) depth = character === '(' ? depth + 1 : character === ')' ? Math.max(0, depth - 1) : depth;
      return { ...part, path: null };
    }
    const file = depth > 0 ? SOURCE_PATH.exec(part.text)?.[1] : undefined;
    return file ? { code: true, text: file, path: part.text } : { ...part, path: null };
  });
}

/** The words an answer added to the document, and the dated mark after them. */
export interface AddedWords {
  text: string;
  stamp: string;
}

/** A dated mark: it never breaks inside, so it reads as one thing. */
export const STAMP = cn(MONO, TERTIARY, 'whitespace-nowrap');

/** A document's text, with the words an answer added marked where they stand in it. */
function DocumentLine({ text, codeClassName, added = null }: { text: string; codeClassName: string; added?: AddedWords | null }) {
  const at = added ? text.indexOf(added.text) : -1;
  if (!added || at < 0) return <WrittenLine text={text} codeClassName={codeClassName} />;
  const rest = text.slice(at + added.text.length);
  const stamped = rest.trimStart().startsWith(added.stamp);
  return (
    <>
      <WrittenLine text={text.slice(0, at)} codeClassName={codeClassName} />
      <mark data-testid="for-you-added" className={cn('-mx-1 rounded-micro bg-[color:var(--color-overlay-3)] box-decoration-clone px-1 py-0.5', PRIMARY)}>
        <WrittenLine text={added.text} codeClassName={codeClassName} />
      </mark>
      {stamped ? <> <span className={STAMP}>{added.stamp}</span></> : null}
      <WrittenLine text={stamped ? rest.trimStart().slice(added.stamp.length) : rest} codeClassName={codeClassName} />
    </>
  );
}

/** `codeClassName` sets code one type step below the words around it, where the two faces read as one size. */
export function WrittenLine({ text, codeClassName }: { text: string; codeClassName: string }) {
  return documentLineParts(text).map((part, index) =>
    part.code ? (
      <code key={index} title={part.path ?? undefined} className={cn('font-mono', codeClassName)}>
        {part.text}
      </code>
    ) : (
      part.text
    ),
  );
}

function Lines({ id, label, lines, added }: { id: string; label: string; lines: readonly string[]; added: AddedWords | null }) {
  if (lines.length === 0) return null;
  return (
    <section data-testid={`for-you-document-${id}`}>
      <h3 className={cn('mb-2 text-label leading-label font-[var(--font-weight-emphasis)]', SECONDARY)}>
        {label}
      </h3>
      <ul className="flex max-w-[40rem] flex-col gap-2">
        {lines.map((line, index) => (
          <li key={index} className={cn('break-words text-body leading-body', TERTIARY)}>
            <DocumentLine text={line} codeClassName="text-label" added={added} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whether the document says anything at all, so an empty one draws no divider over nothing. */
export function documentSays(document: RowDocument | null): document is RowDocument {
  return document !== null && Boolean(document.definition || document.excludes.length || document.unverified.length || document.includes.length || document.path);
}

/** A path that breaks after a folder, never inside a name. */
const Path = ({ path }: { path: string }) => path.split(/(?<=\/)/).map((part, index) => <Fragment key={index}>{index > 0 ? <wbr /> : null}{part}</Fragment>);

/**
 * What a row's document says, whole: the definition and its code beside what it covers, leaves out
 * and could not verify, or over them in a narrow pane. A part the document lacks draws nothing.
 * `added` marks what an answer wrote, where these parts hold it.
 */
export function DocumentSections({ document, added = null }: { document: RowDocument; added?: AddedWords | null }) {
  const t = useTranslations('forYou.document');
  const about = document.definition || document.path ? (
    <div className="flex min-w-0 flex-col gap-7">
      {document.definition ? (
        <p data-testid="for-you-definition" className={cn('max-w-[var(--measure-prose)] break-words text-reading leading-prose', SECONDARY)}>
          <DocumentLine text={document.definition} codeClassName="text-body-lg" added={added} />
        </p>
      ) : null}
      {document.path ? (
        <p data-testid="for-you-code" className={cn('flex items-baseline gap-3 text-label leading-label', TERTIARY)}>
          <span className="flex-none">{t('code')}</span>
          <span className={cn(MONO, 'min-w-0 break-words')}><Path path={document.path} /></span>
        </p>
      ) : null}
    </div>
  ) : null;
  const lists = document.includes.length || document.excludes.length || document.unverified.length ? (
    <div className="flex min-w-0 flex-col gap-7">
      <Lines id="includes" label={t('includes')} lines={document.includes} added={added} />
      <Lines id="excludes" label={t('excludes')} lines={document.excludes} added={added} />
      <Lines id="unverified" label={t('unverified')} lines={document.unverified.map((line) => line.statement)} added={added} />
    </div>
  ) : null;
  return <div data-testid="for-you-document" className={cn('grid gap-7', about && lists && STAGE_HALVES)}>{about}{lists}</div>;
}
