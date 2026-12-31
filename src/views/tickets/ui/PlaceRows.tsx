import { useId, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { topologyFocusAddress } from '@/entities/project';
import type { TicketFile } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { changedMs, fileName, folderOf, lastChanged, sizeOf, type PlaceChanged } from '../model/place-size';
import { useSince } from './use-since';

/** How long a file that changed stays lit: long enough to be seen by somebody who looks up. */
const LIT_MS = 30_000;
const FILES_AT_FIRST = 8;
const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const NUMBER = 'whitespace-nowrap text-right text-body leading-body-lg tabular-nums';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** Whether a moment lies less than `LIT_MS` back, until it does not. */
function useIsLit(atMs: number): boolean {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const darkAtMs = atMs + LIT_MS;
  const isLit = darkAtMs > nowMs;
  useTimeout(() => setNowMs(Date.now()), isLit ? { at: darkAtMs } : null);
  return isLit;
}

const Ago = ({ atMs }: { atMs: number }) => <>{useTranslations('tickets')('ago', { time: useSince(atMs) })}</>;

/** Added and removed, in two columns of their own; nothing is said where there is nothing. */
function Lines({ added, removed }: { added: number; removed: number }) {
  return (
    <>
      <span className={NUMBER}>{added > 0 ? `+${added.toLocaleString('en')}` : null}</span>
      <span className={cn(NUMBER, TERTIARY)}>{removed > 0 ? `−${removed.toLocaleString('en')}` : null}</span>
    </>
  );
}

const LitDot = () => <span aria-hidden data-lit className="motion-swap-in size-1.75 flex-none rounded-full bg-[color:var(--terminal-blue)]" />;

function Named({ file, isLit, folder = null }: { file: TicketFile; isLit: boolean; folder?: string | null }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={cn('min-w-0 truncate font-mono text-code leading-body-lg transition-colors', isLit || folder !== null ? 'text-[color:var(--color-text-primary)]' : TERTIARY)}>{fileName(file.path)}</span>
      {isLit ? <LitDot /> : null}
      {folder ? <span className={cn('min-w-0 shrink-[3] truncate text-body', TERTIARY)}>{folder}</span> : null}
    </span>
  );
}

function FileRow({ file, isLive }: { file: TicketFile; isLive: boolean }) {
  const t = useTranslations('tickets');
  const atMs = isLive ? changedMs(file) : -Infinity;
  const isLit = useIsLit(atMs);
  return (
    <li title={file.path} data-glide={file.path} className="ticket-file motion-swap-in min-h-7.5">
      <Named file={file} isLit={isLit} folder={folderOf(file.path)} />
      <span className={cn(NUMBER, isLit ? null : TERTIARY)}>{Number.isFinite(atMs) ? <Ago key={atMs} atMs={atMs} /> : null}</span>
      {file.lines ? <Lines {...file.lines} /> : <span className={cn(NUMBER, TERTIARY, 'col-span-2')}>{t('linesNotCounted')}</span>}
    </li>
  );
}

function Files({ files, isLive, concept }: { files: readonly TicketFile[]; isLive: boolean; concept?: string }) {
  const t = useTranslations('tickets');
  const [isWhole, setWhole] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const sorted = isLive ? files.toSorted((one, other) => changedMs(other) - changedMs(one) || 0) : files;
  const shown = isWhole ? sorted : sorted.slice(0, FILES_AT_FIRST);
  useRowGlide(list, shown.map(({ path }) => path).join('\n'));
  return (
    <div className="pb-2.5 pl-4">
      <ul ref={list}>{shown.map((file) => <FileRow key={file.path} file={file} isLive={isLive} />)}</ul>
      {files.length > FILES_AT_FIRST || concept ? (
        <div className="flex items-center gap-4">
          {files.length > FILES_AT_FIRST ? <TextPress aria-expanded={isWhole} onClick={() => setWhole(!isWhole)}>{isWhole ? t('whyLess') : t('whyMore', { count: files.length - FILES_AT_FIRST })}</TextPress> : null}
          {concept ? <Link {...topologyFocusAddress(concept)} data-testid="ticket-place-map" className={textPressClass()}>{t('place.map')}</Link> : null}
        </div>
      ) : null}
    </div>
  );
}

/** A path whole, or its last name alone where the folders before it do not fit: they wrap off the one line. That of a folder ends in a slash. */
function PathName({ path }: { path: string }) {
  const end = path.lastIndexOf('/', path.length - 2) + 1;
  return (
    <span className="flex h-(--leading-body-lg) min-w-0 flex-wrap-reverse content-end overflow-hidden">
      {end > 0 ? <span className="whitespace-nowrap text-[color:var(--color-text-tertiary)]">{path.slice(0, end)}</span> : null}
      <span className="max-w-full truncate">{path.slice(end)}</span>
    </span>
  );
}

export interface PlaceRowShown extends PlaceChanged {
  /** Told once the row is open. */
  note?: ReactNode;
  isOutside?: boolean;
  /** The slug of the concept it is, where the map has that. */
  concept?: string;
}

function PlaceRow({ place: { name, isPath, files, note, isOutside, concept }, isLive }: { place: PlaceRowShown; isLive: boolean }) {
  const t = useTranslations('tickets');
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const { added, removed } = sizeOf(files);
  const last = isLive ? lastChanged(files) : null;
  const atMs = last ? changedMs(last) : -Infinity;
  const isLit = useIsLit(atMs);
  /** The place is one file, whose name stands already. */
  const isFile = files.length === 1 && files[0]!.path === name;
  return (
    <>
      <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)} className={cn('ticket-place min-h-10 w-full text-left text-body-lg leading-body-lg', FOCUS)}>
        <span className="flex min-w-0 items-center gap-2.5">
          <ChevronRight aria-hidden size={ICON_SIZE.md} className={cn('ticket-place-aside absolute -left-5 text-[color:var(--color-text-tertiary)] transition-[opacity,transform]', isOpen && 'rotate-90')} />
          <span title={name} className={cn('ticket-place-name min-w-0', isPath ? 'flex items-center' : 'truncate')}>{isPath ? <PathName path={name} /> : name}</span>
          {isLit ? <LitDot /> : null}
          {isOutside ? <span className="flex-none text-body text-[color:var(--color-status-warning)]">{t('notInPlan')}</span> : null}
          <span className={cn('ticket-place-aside ticket-place-file flex min-w-0 flex-1 items-baseline gap-2 text-body transition-opacity', TERTIARY)}>
            {isFile ? null : <span className="min-w-0 truncate font-mono text-code leading-body-lg">{fileName((last ?? files[0]!).path)}</span>}
            {last ? <span className="flex-none tabular-nums"><Ago key={atMs} atMs={atMs} /></span> : null}
          </span>
        </span>
        <span className={cn(NUMBER, TERTIARY)}>{t('files', { count: files.length })}</span>
        <Lines added={added} removed={removed} />
      </button>
      <RowDisclosure open={isOpen} id={id}>
        {note ? <p className={cn('pb-1 pl-4 text-body leading-body', TERTIARY)}>{note}</p> : null}
        <Files files={files} isLive={isLive} concept={concept} />
      </RowDisclosure>
    </>
  );
}

/** The places that changed, each with how much. A press shows the files; the pointer or the focus on a row names one of them: the one that changed last while work goes on (`isLive`), else the one that changed most. */
export function PlaceRows({ label, places, isLive = false }: { label: string; places: readonly PlaceRowShown[]; isLive?: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  useRowGlide(list, places.map(({ key }) => key).join('\n'));
  return (
    <ul ref={list} aria-label={label} className="ticket-places">
      {places.map((place) => (
        <li key={place.key} data-glide={place.key} data-place={place.name} className="motion-swap-in border-t border-[color:var(--color-border-soft)]">
          <PlaceRow place={place} isLive={isLive} />
        </li>
      ))}
    </ul>
  );
}
