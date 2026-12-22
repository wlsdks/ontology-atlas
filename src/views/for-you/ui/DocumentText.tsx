import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { authoredParts } from '@/shared/lib/concept-display/authored-text';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

import { MONO, PRIMARY, SECONDARY, TERTIARY } from './stage-parts';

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
        <span className={cn('ml-2 font-normal tabular-nums', TERTIARY)}>{lines.length}</span>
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

/** Whether the document says anything at all, so a row about an empty one draws no divider over nothing. */
export function documentSays(document: RowDocument | null): document is RowDocument {
  return document !== null && Boolean(document.definition || document.excludes.length || document.unverified.length || document.includes.length || document.path);
}

/**
 * What a row's document says, whole and in the order that helps a decision: the definition, what it
 * leaves out, what it could not verify, what it covers, the code. A part the document lacks draws
 * nothing. `spread` sets the parts beside each other as the sheet allows; else they stack in a card.
 * `added` marks what an answer wrote, where these parts hold it.
 */
export function DocumentSections({ document, name = null, spread = false, added = null }: { document: RowDocument; name?: string | null; spread?: boolean; added?: AddedWords | null }) {
  const t = useTranslations('forYou.document');
  const definition = document.definition ? (
    <section key="definition" data-testid="for-you-definition">
      {name ? <h3 className={cn('mb-2 text-title leading-title font-[var(--font-weight-emphasis)]', PRIMARY)}>{name}</h3> : null}
      <p className={cn('max-w-[var(--measure-prose)] break-words text-reading leading-prose', SECONDARY)}>
        <DocumentLine text={document.definition} codeClassName="text-body-lg" added={added} />
      </p>
    </section>
  ) : null;
  const edges = [
    document.excludes.length ? <Lines key="excludes" id="excludes" label={t('excludes')} lines={document.excludes} added={added} /> : null,
    document.unverified.length ? <Lines key="unverified" id="unverified" label={t('unverified')} lines={document.unverified.map((line) => line.statement)} added={added} /> : null,
  ].filter((part) => part !== null);
  const includes = document.includes.length ? <Lines key="includes" id="includes" label={t('includes')} lines={document.includes} added={added} /> : null;
  const code = document.path ? (
    <p key="code" data-testid="for-you-code" className={cn('text-label leading-label', TERTIARY)}>
      {t('code')}
      <span className={cn(MONO, 'ml-3 [overflow-wrap:anywhere]')}>{document.path}</span>
    </p>
  ) : null;

  if (!spread) return <div className="flex flex-col gap-7">{[definition, ...edges, includes, code]}</div>;

  const bounds = edges.length || code ? <div className="flex flex-col gap-7">{[...edges, code]}</div> : null;
  if (!definition || !bounds || !includes) {
    const columns = [definition, bounds, includes].filter((part) => part !== null);
    return (
      <div className={cn('grid gap-7', columns.length > 1 && '@min-[1101px]/for-you:grid-cols-2 @min-[1101px]/for-you:gap-x-10 @min-[1421px]/for-you:gap-x-14')}>
        {columns.map((part, index) => (
          <div key={index}>{part}</div>
        ))}
      </div>
    );
  }
  // Two columns hold the definition with its bounds beside what it covers; from 2000px each has its own.
  return (
    <div
      data-testid="for-you-document"
      className="grid gap-7 @min-[1101px]/for-you:grid-cols-2 @min-[1101px]/for-you:gap-x-10 @min-[1421px]/for-you:gap-x-14 @min-[2000px]/for-you:grid-cols-[33rem_minmax(0,1fr)_minmax(0,1fr)]"
    >
      <div className="flex flex-col gap-7 @min-[2000px]/for-you:contents">
        {definition}
        <div className="@min-[2000px]/for-you:pt-1">{bounds}</div>
      </div>
      <div className="@min-[1101px]/for-you:pt-1">{includes}</div>
    </div>
  );
}
