import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { fieldClass } from '@/shared/ui/control-class';
import { EXIT_TRANSITION, MOTION, useExitLockout } from "@/shared/motion";
import { Link } from '@/shared/ui/routing/link';
import { useFormatter, useLocale, useTranslations } from 'use-intl';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  ExternalLink,
  FileText,
  Hash,
  Pin,
  Search,
  Terminal,
} from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { docsVaultAddress, type VaultDoc } from '@/entities/docs-vault';
import { Chip, CloseButton, LiveAnnouncer, controlClass } from '@/shared/ui';
import { SEARCH_WAIT_NAMED_AFTER_MS } from '@/shared/lib/open-vault/use-held-answer';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import type { DocumentMatch } from '../lib/document-rows';
import { useDocumentRows } from '../lib/use-document-rows';
import { useVaultTextSearch } from '../lib/use-vault-text-search';
import type { VaultIndexStatus } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { githubBlobUrl } from '../lib/resolve-doc-link';
import type { VaultCommand } from '../model/command';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

// Canonical document shortcuts offered on zero results; they live in the repo, so they open as
// GitHub blob links (resolve-doc-link.githubBlobUrl).
const CANONICAL_DOC_LINKS: Array<{ labelKey: string; repoPath: string }> = [
  { labelKey: 'canonicalMcp', repoPath: 'mcp/README.md' },
  { labelKey: 'canonicalReadme', repoPath: 'README.md' },
];

interface Props {
  onClose: () => void;
  docs: VaultDoc[];
  recentSlugs: string[];
  pinnedSlugs: string[];
  commands: VaultCommand[];
  tagCounts: Array<{ tag: string; count: number }>;
  onDocSelect: (slug: string, query?: string) => void;
  onTagSelect: (tag: string) => void;
  initialQuery?: string;
  getDocAddress?: (slug: string) => AppAddress;
  /** Whether the open folder's file text can be searched; Rust reads the files. */
  searchesFileText?: boolean;
}

// One id rule for the listbox option and the input's aria-activedescendant (WAI-ARIA combobox).
const PALETTE_LISTBOX_ID = 'docs-vault-palette-listbox';
const paletteOptionId = (index: number) => `docs-vault-palette-option-${index}`;

type ResultKind = 'doc' | 'command' | 'tag';

function commandMatches(command: Pick<VaultCommand, 'label' | 'keywords'>, query: string): boolean {
  if (command.label.toLowerCase().includes(query)) return true;
  return command.keywords !== undefined && command.keywords.toLowerCase().includes(query);
}

interface PaletteRow {
  kind: ResultKind;
  key: string;
  label: React.ReactNode;
  hint?: string;
  meta?: string;
  sub?: React.ReactNode;
  icon: React.ReactNode;
  /** The query the row shows in this palette, instead of running and closing it. */
  opens?: string;
  onRun: () => void;
}

function Highlight({
  text,
  hit,
}: {
  text: string;
  hit: { start: number; end: number } | null;
}) {
  if (!hit) return <>{text}</>;
  return (
    <>
      {text.slice(0, hit.start)}
      <mark className="rounded-micro bg-[color:var(--color-indigo-line-a22)] px-0.5 text-[color:var(--color-search-mark-text)]">
        {text.slice(hit.start, hit.end)}
      </mark>
      {text.slice(hit.end)}
    </>
  );
}

function IndexStatusLine({ status }: { status: VaultIndexStatus }) {
  const t = useTranslations('vaultWidgets.palette.indexStatus');
  const formatNumber = useFormatter().number;
  const building = status.state === 'building' || status.state === 'absent';
  const share = status.total > 0 ? Math.min(1, status.indexed / status.total) : 0;
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0, transition: EXIT_TRANSITION }}
      transition={MOTION.base}
      className="overflow-hidden border-b border-[color:var(--color-overlay-2)]"
      data-testid="docs-palette-index-status"
      data-state={status.state}
    >
      <p className="px-3 py-1.5 text-caption tabular-nums text-[color:var(--color-text-tertiary)]" aria-live="polite">
        {building
          ? status.total > 0
            ? t.rich('building', {
                indexed: status.indexed,
                total: status.total,
                // Sized by a hidden copy of the total, so the sentence holds still as the count grows.
                count: (chunks) => (
                  <span className="inline-grid justify-items-end">
                    <span className="[grid-area:1/1]">{chunks}</span>
                    <span aria-hidden className="invisible [grid-area:1/1]">
                      {formatNumber(status.total)}
                    </span>
                  </span>
                ),
              })
            : t('preparing')
          : status.state === 'partial'
            ? t('partial', { indexed: status.indexed })
            : t(status.state)}
      </p>
      {building ? (
        <div aria-hidden className="h-px w-full bg-[color:var(--color-overlay-2)]">
          <div
            className="h-full w-full origin-left bg-[color:var(--color-indigo-accent)] transition-transform duration-[var(--motion-slow)] ease-[var(--motion-ease)] motion-reduce:transition-none"
            style={{ transform: `scaleX(${share})` }}
          />
        </div>
      ) : null}
    </motion.div>
  );
}

/**
 * Unified palette: empty query shows pinned, recent and suggested commands; `>` matches commands,
 * a `#` prefix tags, and plain text searches documents plus matching commands.
 */
export function DocsVaultUnifiedPalette({
  onClose,
  docs,
  recentSlugs,
  pinnedSlugs,
  commands,
  tagCounts,
  onDocSelect,
  onTagSelect,
  initialQuery = '',
  getDocAddress = (slug) => docsVaultAddress({ slug }),
  searchesFileText = false,
}: Props) {
  const t = useTranslations('vaultWidgets.palette');
  const locale = useLocale();
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { ref: scrimLockoutRef, onAnimationStart: scrimLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const { ref: panelLockoutRef, onAnimationStart: panelLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const listRef = useRef<HTMLUListElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const intent = useFocusIntent();

  const trimmedQuery = query.trim();
  const docQuery = trimmedQuery.startsWith('>') || trimmedQuery.startsWith('#') ? '' : trimmedQuery;
  const tReach = useTranslations('searchWidgets.reach');
  const textSearch = useVaultTextSearch({ query: docQuery, enabled: searchesFileText });
  const { hits: textHits, status: indexStatus } = textSearch;
  const { matches: documentMatches, isBehind, searched, askAgain } = useDocumentRows({ query: docQuery, listed: docs, textHits, text: textSearch.text });

  const bySlug = useMemo(() => {
    const m = new Map<string, VaultDoc>();
    for (const d of docs) m.set(d.slug, d);
    return m;
  }, [docs]);

  // Focus the input, in the DOM from the palette's first commit, with the caret after the prefix,
  // and restore focus to the trigger on unmount like the other modals.
  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(initialQuery.length, initialQuery.length);
    return () => {
      previousFocusRef.current?.focus?.();
    };
  }, [initialQuery]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const htmlElement = list.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    htmlElement?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const { rows, sections } = useMemo(() => {
    const trimmed = query.trim();
    const mode: 'commands' | 'tags' | 'mixed' | 'empty' =
      trimmed.startsWith('>')
        ? 'commands'
        : trimmed.startsWith('#')
          ? 'tags'
          : trimmed === ''
            ? 'empty'
            : 'mixed';

    const out: PaletteRow[] = [];
    const sections: Array<{ title: string; icon: React.ReactNode; size: number }> = [];

    if (mode === 'empty') {
      const pinnedRows: PaletteRow[] = [];
      for (const slug of pinnedSlugs) {
        const d = bySlug.get(slug);
        if (!d) continue;
        pinnedRows.push({
          kind: 'doc',
          key: `pin:${slug}`,
          label: d.title,
          icon: (
            <Pin
              size={ICON_SIZE.sm}
              className="text-[color:var(--color-amber-docs-a85)]"
              aria-hidden
              fill="currentColor"
            />
          ),
          meta: slug,
          onRun: () => onDocSelect(slug),
        });
      }
      if (pinnedRows.length > 0) {
        sections.push({ title: t('secPinned'), icon: <Pin size={ICON_SIZE.sm} aria-hidden />, size: pinnedRows.length });
        out.push(...pinnedRows);
      }
      const recentRows: PaletteRow[] = [];
      for (const slug of recentSlugs) {
        if (pinnedSlugs.includes(slug)) continue;
        const d = bySlug.get(slug);
        if (!d) continue;
        recentRows.push({
          kind: 'doc',
          key: `rec:${slug}`,
          label: d.title,
          icon: (
            <Clock
              size={ICON_SIZE.sm}
              className="text-[color:var(--color-text-quaternary)]"
              aria-hidden
            />
          ),
          meta: slug,
          onRun: () => onDocSelect(slug),
        });
      }
      if (recentRows.length > 0) {
        sections.push({ title: t('secRecent'), icon: <Clock size={ICON_SIZE.sm} aria-hidden />, size: recentRows.length });
        out.push(...recentRows);
      }
      const cmdRows: PaletteRow[] = commands
        .filter((c) => c.visible !== false)
        .slice(0, 5)
        .map((c) => ({
          kind: 'command' as const,
          key: `cmd:${c.id}`,
          label: c.label,
          icon: (
            <span
              aria-hidden
              className="flex h-4 w-4 items-center justify-center"
            >
              {c.icon}
            </span>
          ),
          meta: c.shortcut,
          opens: c.opens,
          onRun: () => void c.onRun?.(),
        }));
      if (cmdRows.length > 0) {
        sections.push({
          title: t('secCommonCommands'),
          icon: <Terminal size={ICON_SIZE.sm} aria-hidden />,
          size: cmdRows.length,
        });
        out.push(...cmdRows);
      }
      return { rows: out, sections };
    }

    if (mode === 'commands') {
      const q = trimmed.slice(1).trim().toLowerCase();
      const cmdRows: PaletteRow[] = commands
        .filter((c) => c.visible !== false)
        .filter((c) => !q || commandMatches(c, q))
        .slice(0, 30)
        .map((c) => {
          const index = q ? c.label.toLowerCase().indexOf(q) : -1;
          const hit = index >= 0 ? { start: index, end: index + q.length } : null;
          return {
            kind: 'command' as const,
            key: `cmd:${c.id}`,
            label: <Highlight text={c.label} hit={hit} />,
            icon: (
              <span
                aria-hidden
                className="flex h-4 w-4 items-center justify-center"
              >
                {c.icon}
              </span>
            ),
            meta: c.shortcut,
            opens: c.opens,
          onRun: () => void c.onRun?.(),
          };
        });
      if (cmdRows.length > 0) {
        sections.push({
          title: t('secCommands'),
          icon: <Terminal size={ICON_SIZE.sm} aria-hidden />,
          size: cmdRows.length,
        });
        out.push(...cmdRows);
      }
      return { rows: out, sections };
    }

    if (mode === 'tags') {
      const q = trimmed.slice(1).trim().toLowerCase();
      const tagRows: PaletteRow[] = tagCounts
        .filter((tagItem) => !q || tagItem.tag.toLowerCase().includes(q))
        .slice(0, 20)
        .map((tagItem) => {
          const index = q ? tagItem.tag.toLowerCase().indexOf(q) : -1;
          const hit = index >= 0 ? { start: index, end: index + q.length } : null;
          return {
            kind: 'tag' as const,
            key: `tag:${tagItem.tag}`,
            label: <Highlight text={`#${tagItem.tag}`} hit={hit ? { start: hit.start + 1, end: hit.end + 1 } : null} />,
            icon: (
              <Hash
                size={ICON_SIZE.sm}
                className="text-[color:var(--color-text-quaternary)]"
                aria-hidden
              />
            ),
            meta: t('tagMeta', { count: tagItem.count }),
            onRun: () => onTagSelect(tagItem.tag),
          };
        });
      if (tagRows.length > 0) {
        sections.push({
          title: t('secTags'),
          icon: <Hash size={ICON_SIZE.sm} aria-hidden />,
          size: tagRows.length,
        });
        out.push(...tagRows);
      }
      return { rows: out, sections };
    }

    // Mixed mode: documents first, commands as support; Rust keeps the body tier below any title
    // hit (`name_match::document_rank`).
    const docMatches: DocumentMatch[] = documentMatches;
    const docRows: PaletteRow[] = docMatches.map((m) => {
      // Draw the screen-language name like the map popover; when it differs from the canonical
      // title, the offsets are wrong, so that row drops the emphasis.
      const displayTitle = resolveLocaleDisplayName(m.doc.frontmatter, locale, m.doc.title);
      const sameAsTitle = displayTitle === m.doc.title;
      return {
      kind: 'doc' as const,
      key: `doc:${m.doc.slug}`,
      label: sameAsTitle ? <Highlight text={m.doc.title} hit={m.titleHit} /> : displayTitle,
      sub:
        m.bodyHit && !m.titleHit ? (
          <Highlight text={m.bodyHit.text} hit={m.bodyHit.hit} />
        ) : undefined,
      icon: (
        <FileText
          size={ICON_SIZE.sm}
          className="text-[color:var(--color-text-quaternary)]"
          aria-hidden
        />
      ),
      meta: m.doc.slug,
      onRun: () => onDocSelect(m.doc.slug, trimmed),
      };
    });
    if (docRows.length > 0) {
      sections.push({
        title: t('secDocs'),
        icon: <FileText size={ICON_SIZE.sm} aria-hidden />,
        size: docRows.length,
      });
      out.push(...docRows);
    }
    const qLc = trimmed.toLowerCase();
    const cmdMatches = commands
      .filter((c) => c.visible !== false)
      .filter((c) => commandMatches(c, qLc))
      .slice(0, 5);
    if (cmdMatches.length > 0) {
      sections.push({
        title: t('secCommands'),
        icon: <Terminal size={ICON_SIZE.sm} aria-hidden />,
        size: cmdMatches.length,
      });
      out.push(
        ...cmdMatches.map((c) => {
          const index = c.label.toLowerCase().indexOf(qLc);
          const hit = index >= 0 ? { start: index, end: index + qLc.length } : null;
          return {
            kind: 'command' as const,
            key: `cmd:${c.id}`,
            label: <Highlight text={c.label} hit={hit} />,
            icon: (
              <span
                aria-hidden
                className="flex h-4 w-4 items-center justify-center"
              >
                {c.icon}
              </span>
            ),
            meta: c.shortcut,
            opens: c.opens,
          onRun: () => void c.onRun?.(),
          };
        }),
      );
    }
    return { rows: out, sections };
  }, [
    query,
    commands,
    documentMatches,
    bySlug,
    pinnedSlugs,
    recentSlugs,
    tagCounts,
    onDocSelect,
    onTagSelect,
    locale,
    t,
  ]);

  const sectionOffsets = useMemo(() => {
    const offsets = new Map<number, { title: string; icon: React.ReactNode }>();
    let offset = 0;
    for (const s of sections) {
      offsets.set(offset, { title: s.title, icon: s.icon });
      offset += s.size;
    }
    return offsets;
  }, [sections]);


  // The extended notice (search reach and canonical shortcuts) appears only on zero results in
  // document mode.
  const isDocSearchZero =
    trimmedQuery !== '' &&
    !trimmedQuery.startsWith('>') &&
    !trimmedQuery.startsWith('#') &&
    rows.length === 0;
  // What an empty list says, by what was searched; `null` outside document mode and until it is answered.
  const emptyNoteOf = (): { title: string; hint?: string; again?: boolean } | null => {
    if (!isDocSearchZero || searched.kind === 'asking') return null;
    if (searched.kind === 'refused') return { title: tReach('failed'), again: true };
    if (searched.text.kind === 'refused') return { title: t('noMatches'), hint: tReach('refused'), again: true };
    const index = searched.text.kind === 'answered' ? searched.text.index : null;
    if (index === 'ready') return { title: t('noBodySearchTitle'), hint: t('noBodySearchHint') };
    if (index === 'building') return { title: t('noMatches'), hint: t('noIndexingSearchHint') };
    return { title: t('noMatches'), hint: t(index === 'partial' ? 'noPartialSearchHint' : 'noTitleSearchHint') };
  };
  const emptyNote = emptyNoteOf();
  const waitNamed = useDelayedVisible(isDocSearchZero && emptyNote === null, SEARCH_WAIT_NAMED_AFTER_MS);
  const searchAgain = () => {
    askAgain();
    textSearch.askAgain();
    inputRef.current?.focus({ preventScroll: true });
  };

  // A polite live region announces the count, or the note an empty list shows, only while a query is present; the empty default view
  // stays silent on first open.
  const resultAnnouncement =
    query.trim() === ''
      ? ''
      : rows.length > 0
        ? t('resultsAnnounce', { count: rows.length })
        : emptyNote !== null
          ? [emptyNote.title, emptyNote.hint].filter(Boolean).join('. ')
          : isDocSearchZero
            ? waitNamed ? tReach('searching') : ''
            : t('noMatches');

  /** Enter came before the rows of this query did. */
  const isEntered = useRef(false);
  const handleQueryChange = (next: string) => {
    setQuery(next);
    isEntered.current = false;
    setActiveIndex(0);
  };

  const showQuery = (next: string) => {
    handleQueryChange(next);
    intent.step(() => {
      const input = inputRef.current;
      if (!input) return false;
      input.focus();
      input.setSelectionRange(next.length, next.length);
      return true;
    });
  };
  const runRow = (row: PaletteRow) => {
    if (row.opens !== undefined) {
      showQuery(row.opens);
      return;
    }
    row.onRun();
    onClose();
  };

  const runEntered = useEffectEvent(() => {
    if (!isEntered.current) return;
    isEntered.current = false;
    const row = rows[activeIndex];
    // One that only changes the query waits for a press of its own.
    if (!row || row.opens !== undefined) return;
    row.onRun();
    onClose();
  });
  useEffect(() => {
    if (!isBehind) runEntered();
  }, [isBehind]);

  const handleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (rows.length === 0) return;
      setActiveIndex((i) => (i + 1) % rows.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length === 0) return;
      setActiveIndex((i) => (i - 1 + rows.length) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // A row the person moved to is theirs; the first one would be that of an earlier query.
      if (isBehind && activeIndex === 0) return void (isEntered.current = true);
      const row = rows[activeIndex];
      if (row) runRow(row);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const t = query.trim();
      showQuery(t.startsWith('>') ? '#' : t.startsWith('#') ? '' : '> ');
    }
  };

  return (
    <motion.div
      key="unified-backdrop"
      ref={scrimLockoutRef}
      onAnimationStart={scrimLockoutOnAnimationStart}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: EXIT_TRANSITION }}
      transition={MOTION.fast}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[color:var(--color-scrim-a50)] p-4 pt-[12vh]"
      onClick={onClose}
    >
      <motion.div
        key="unified-palette"
        ref={panelLockoutRef}
        onAnimationStart={panelLockoutOnAnimationStart}
        initial={{ opacity: 0, y: -8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98, transition: EXIT_TRANSITION }}
        transition={MOTION.base}
        onClick={(e) => e.stopPropagation()}
        // eslint-disable-next-line no-restricted-syntax -- a command palette; Dialog has no palette variant yet
        role="dialog"
        aria-modal="true"
        aria-label={t('dialogAriaLabel')}
        className="w-full max-w-[var(--dialog-w-md)] overflow-hidden rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-surface-deep-a98)] shadow-[var(--shadow-elevation-2)]"
      >
        <div className="flex items-center gap-2 border-b border-[color:var(--color-overlay-2)] px-3 py-2">
          <Search
            size={ICON_SIZE.md}
            className="text-[color:var(--color-text-quaternary)]"
            aria-hidden
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={handleKey}
            placeholder={t('inputPlaceholder')}
            aria-label={t('inputAriaLabel')}
            role="combobox"
            aria-expanded
            aria-controls={PALETTE_LISTBOX_ID}
            aria-autocomplete="list"
            aria-activedescendant={
              rows.length > 0 ? paletteOptionId(activeIndex) : undefined
            }
            className={fieldClass({ frame: "bare", className: "min-w-0 flex-1" })}
          />
          <CloseButton label={t('closeAriaLabel')} onClick={onClose} />
        </div>
        <AnimatePresence initial={false}>
          {indexStatus !== null && indexStatus.state !== 'ready' ? (
            <IndexStatusLine key="index-status" status={indexStatus} />
          ) : null}
        </AnimatePresence>
        <ul
          ref={listRef}
          id={PALETTE_LISTBOX_ID}
          className="max-h-[56vh] overflow-auto py-1"
          role="listbox"
        >
          {rows.length === 0 ? (
            isDocSearchZero && emptyNote === null ? (
              // The line keeps its height and says nothing until the wait is worth naming.
              <li data-testid="docs-palette-pending" className="px-3 py-6 text-body text-[color:var(--color-text-tertiary)]">
                {waitNamed ? tReach('searching') : '\u00a0'}
              </li>
            ) : emptyNote !== null ? (
              <li className="px-3 py-6">
                <p className="text-body text-[color:var(--color-text-secondary)]">{emptyNote.title}</p>
                {emptyNote.hint ? (
                  <p className="mt-1 text-caption text-[color:var(--color-text-tertiary)]">{emptyNote.hint}</p>
                ) : null}
                {emptyNote.again ? (
                  <Chip data-testid="docs-palette-search-again" onClick={searchAgain} tone="muted" className="mt-2">
                    {tReach('again')}
                  </Chip>
                ) : null}
                <p className="mt-4 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
                  {t('canonicalDocsLabel')}
                </p>
                <ul className="mt-1.5 flex flex-col gap-0.5">
                  {CANONICAL_DOC_LINKS.map((link) => (
                    <li key={link.repoPath}>
                      <a
                        href={githubBlobUrl(link.repoPath)}
                        target="_blank"
                        rel="noreferrer noopener"
                        className={controlClass({ shape: "link", className: "gap-1.5 rounded-micro py-1 text-[color:var(--color-indigo-line-a90)] underline underline-offset-2 decoration-[color:var(--color-indigo-line-a32)] hover:decoration-[color:var(--color-indigo-accent)]" })}
                      >
                        <FileText size={ICON_SIZE.sm} aria-hidden />
                        {t(link.labelKey)}
                        <ExternalLink size={ICON_SIZE.sm} className="opacity-60" aria-hidden />
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ) : (
              <li className="px-3 py-8 text-center text-body text-[color:var(--color-text-tertiary)]">
                {t('noMatches')}
              </li>
            )
          ) : (
            rows.map((row, index) => {
              const active = index === activeIndex;
              const sectionHeader = sectionOffsets.get(index);
              return (
                <Fragment key={row.key}>
                  {sectionHeader ? (
                    <li
                      key={`h-${sectionHeader.title}`}
                      className="mb-0.5 mt-1.5 flex items-center gap-1.5 px-3 pb-0.5 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]"
                    >
                      {sectionHeader.icon}
                      {sectionHeader.title}
                    </li>
                  ) : null}
                  <li
                    key={row.key}
                    id={paletteOptionId(index)}
                    data-idx={index}
                    role="option"
                    aria-selected={active}
                  >
                    <ResultRow
                      row={row}
                      active={active}
                      onHover={() => setActiveIndex(index)}
                      onRun={() => runRow(row)}
                      getDocAddress={getDocAddress}
                    />
                  </li>
                </Fragment>
              );
            })
          )}
        </ul>
        <LiveAnnouncer message={resultAnnouncement} />
        <div className="flex items-center gap-3 border-t border-[color:var(--color-overlay-2)] px-3 py-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]">
          <span>
            <kbd className="rounded-micro border border-[color:var(--color-divider)] px-1">
              ↑↓
            </kbd>{' '}
            {t('footerMove')}
          </span>
          <span>
            <kbd className="rounded-micro border border-[color:var(--color-divider)] px-1">
              ↵
            </kbd>{' '}
            {t('footerRun')}
          </span>
          <span>
            <kbd className="rounded-micro border border-[color:var(--color-divider)] px-1">
              Tab
            </kbd>{' '}
            {t('footerSwitch')}
          </span>
          <span>
            <kbd className="rounded-micro border border-[color:var(--color-divider)] px-1">
              Esc
            </kbd>{' '}
            {t('footerClose')}
          </span>
          <span className="ml-auto opacity-80">{t('footerLegend')}</span>
        </div>
      </motion.div>
    </motion.div>
  );
}

function ResultRow({
  row,
  active,
  onHover,
  onRun,
  getDocAddress,
}: {
  row: PaletteRow;
  active: boolean;
  onHover: () => void;
  onRun: () => void;
  getDocAddress: (slug: string) => AppAddress;
}) {
  // Links and buttons share one value layer so row heights stay equal.
  const base = controlClass({
    shape: 'row',
    active,
    hoverSurface: 'lift',
    className: 'group',
  });
  const inner = (
    <>
      <span className="flex h-5 w-5 flex-none items-center justify-center text-[color:var(--color-text-quaternary)]">
        {row.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body text-[color:var(--color-text-primary)]">
          {row.label}
        </span>
        {row.sub ? (
          <span className="block truncate text-caption text-[color:var(--color-text-tertiary)]">
            {row.sub}
          </span>
        ) : null}
      </span>
      {row.meta ? (
        <span className="truncate font-mono text-caption text-[color:var(--color-text-quaternary)]">
          {row.meta}
        </span>
      ) : null}
    </>
  );
  if (row.kind === 'doc' && typeof row.meta === 'string') {
    return (
      <Link
        {...getDocAddress(row.meta)}
        className={base}
        onMouseEnter={onHover}
        onClick={(e) => {
  // Modifier clicks keep Link's default (new tab); only a plain click runs the handler and closes
  // the palette.
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          onRun();
        }}
      >
        {inner}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onMouseEnter={onHover}
      onClick={onRun}
      className={base}
    >
      {inner}
    </button>
  );
}
