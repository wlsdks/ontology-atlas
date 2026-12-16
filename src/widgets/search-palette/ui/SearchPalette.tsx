import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { badgeClass } from "@/shared/ui/badge-class";
import { Link } from '@/shared/ui/routing/link';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { BookOpen, Search } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { cn } from '@/shared/lib/cn';
import { CloseButton, controlClass } from '@/shared/ui';
import {
  EXIT_TRANSITION,
  OVERLAY_RISE,
  OVERLAY_SETTLED,
  OVERLAY_SPRING,
  OVERLAY_SPRING_REDUCED,
  SCRIM_FADE,
  SCRIM_FADE_REDUCED,
  useExitLockout,
} from '@/shared/motion';
import { mergeRefs } from "@/shared/lib/merge-refs";
import { splitHighlightSegments } from '@/shared/lib/search-match/highlight-match';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useBodyScrollLock } from '@/shared/lib/overlays/use-body-scroll-lock';
import { projectDisplayName, type Project } from '@/entities/project';
import { useTaxonomy } from '@/features/taxonomy';
import { docsVaultAddress, type VaultDoc } from '@/entities/docs-vault';
import { useOntologyInsight, useOpenVaultRevisionState } from '@/features/vault-ontology';
import { useOpenFolderManifest, useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { ProjectSource } from '@/shared/lib/open-vault/open-vault-protocol';
import { askOnSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import { nextRequestNumber } from '@/shared/lib/open-vault/request-number';
import { rankOpenVaultProjects } from '@/shared/lib/open-vault/tauri-open-vault';
import { useHeldAnswer } from '@/shared/lib/open-vault/use-held-answer';
import { fieldClass } from '@/shared/ui/control-class';
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";

// Vault documents are a supporting section: the top 3 plain includes matches, unsorted.
function matchVaultDocs(query: string, docs: VaultDoc[]): VaultDoc[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: VaultDoc[] = [];
  for (const d of docs) {
    if (
      d.title.toLowerCase().includes(q) ||
      d.slug.toLowerCase().includes(q) ||
      (d.description || d.definitionPreview || '').toLowerCase().includes(q) ||
      d.tags.some((t) => t.toLowerCase().includes(q))
    ) {
      out.push(d);
      if (out.length >= 3) break;
    }
  }
  return out;
}

interface Props {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  onSelect: (slug: string) => void;
  containerLabel?: string | null;
}

const MATCH_FIELD_KEYS = {
  name: 'matchFieldName',
  nameEn: 'matchFieldNameEn',
  slug: 'matchFieldSlug',
  tags: 'matchFieldTags',
  stack: 'matchFieldStack',
  description: 'matchFieldDescription',
  category: 'matchFieldCategory',
} as const satisfies Record<ProjectSource, string>;

const RECENT_SEARCH_KEY = 'demo:recent-search-slugs:v1';
const RECENT_MAX = 5;

function readRecentSlugs(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function pushRecentSlug(slug: string) {
  if (typeof window === 'undefined') return;
  try {
    const current = readRecentSlugs().filter((s) => s !== slug);
    const next = [slug, ...current].slice(0, RECENT_MAX);
    window.localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
  } catch {
    /* private mode — skip */
  }
}

function highlightMatch(text: string, query: string): React.ReactNode {
  return splitHighlightSegments(text, query).map((segment, i) =>
    segment.match ? (
      <mark
        key={i}
        className="rounded-micro bg-[color:var(--color-indigo-line-a22)] px-0.5 text-[color:var(--color-text-primary)]"
      >
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  );
}

/** Mounts the dialog only while open, so query and activeIndex reset on every open. */
export function SearchPalette({
  open,
  onClose,
  projects,
  onSelect,
  containerLabel,
}: Props) {
  return (
    <AnimatePresence>
      {open && (
        <SearchPaletteDialog
          projects={projects}
          onClose={onClose}
          onSelect={onSelect}
          containerLabel={containerLabel}
        />
      )}
    </AnimatePresence>
  );
}

interface DialogProps {
  projects: Project[];
  onClose: () => void;
  onSelect: (slug: string) => void;
  containerLabel?: string | null;
}

type LayerFilter = 'all' | 'hub' | 'node';
type ProjectSearchResult = { project: Project; source?: ProjectSource };

/** The rows of one answered input; the document rows are matched with the same query. */
interface ProjectAnswer {
  query: string;
  results: ProjectSearchResult[];
}

/** How many ranked projects the palette lists. */
const RESULT_LIMIT = 20;
/** How many recently updated projects an empty field lists. */
const RECENT_LIMIT = 10;
type PaletteRow =
  | { kind: 'doc'; doc: VaultDoc }
  | { kind: 'project'; result: ProjectSearchResult };

const LAYER_FILTERS: { value: LayerFilter; labelKey: 'layerAll' | 'layerHub' | 'layerNode' }[] = [
  { value: 'all', labelKey: 'layerAll' },
  { value: 'hub', labelKey: 'layerHub' },
  { value: 'node', labelKey: 'layerNode' },
];

function matchesLayerFilter(project: Project, filter: LayerFilter): boolean {
  if (filter === 'all') return true;
  // An undefined isHub counts as not a hub (only explicit vault frontmatter makes one).
  const isHub = Boolean(project.isHub);
  if (filter === 'hub') return isHub;
  return !isHub;
}

function SearchPaletteDialog({
  projects,
  onClose,
  onSelect,
  containerLabel,
}: DialogProps) {
  const t = useTranslations('searchWidgets.projectSearch');
  const locale = useLocale();
  const navigate = useNavigate({ from: '/$locale' });
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const { ref: scrimLockoutRef, onAnimationStart: scrimLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const { ref: panelLockoutRef, onAnimationStart: panelLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const { categoryLabel, statusLabel } = useTaxonomy();
  const reducedMotion = useReducedMotion();
  const panelTransition = reducedMotion ? OVERLAY_SPRING_REDUCED : OVERLAY_SPRING;
  const [recentSlugs] = useState<string[]>(() => readRecentSlugs());
  const recentProjects = useMemo(
    () =>
      recentSlugs
        .map((slug) => projects.find((p) => p.slug === slug))
        .filter((p): p is Project => Boolean(p)),
    [recentSlugs, projects],
  );

  useBodyScrollLock(true);

  const filteredProjects = useMemo(
    () => projects.filter((p) => matchesLayerFilter(p, layerFilter)),
    [projects, layerFilter],
  );
  const recentResults = useMemo<ProjectSearchResult[]>(
    () =>
      filteredProjects
        .slice()
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, RECENT_LIMIT)
        .map((project) => ({ project })),
    [filteredProjects],
  );
  // Rust ranks the folder's projects of the chosen layer; an empty field lists the recent ones without asking.
  const input = query.trim() ? JSON.stringify([query, layerFilter]) : null;
  const revisionState = useOpenVaultRevisionState(useOntologyInsight().insight);
  const revision = revisionState.status === 'acknowledged' ? revisionState.revision : null;
  const ask = useMemo(
    () =>
      input === null || revision === null
        ? null
        : async (): Promise<ProjectAnswer> => {
            const reply = await askOnSnapshot(revision, (identity) =>
              rankOpenVaultProjects({
                stamp: { ...identity, request: nextRequestNumber('projects') },
                query,
                ...(layerFilter === 'all' ? {} : { isHub: layerFilter === 'hub' }),
                limit: RESULT_LIMIT,
              }),
            );
            const results = reply.rows.flatMap((row) => {
              const project = revision.projects[row.project];
              return project ? [{ project, source: row.source }] : [];
            });
            return { query, results };
          },
    [input, query, layerFilter, revision],
  );
  const resendSnapshot = revisionState.status === 'refused' ? revisionState.resendSnapshot : undefined;
  const search = useHeldAnswer({
    input,
    scope: useVaultSessionIdentityScope(),
    ask,
    refusal: revisionState.status === 'refused' ? revisionState.code : null,
    beforeAskAgain: resendSnapshot,
  });
  const failure = search.held?.status === 'failed' ? search.held : null;
  const answer = search.held?.status === 'answered' ? search.held.value : null;
  // Before the first answer to a typed input, the recent list it was typed over stays.
  const showsRecent = search.held === null;
  const answeredQuery = answer?.query ?? '';
  const results = useMemo(
    () => (answer ? answer.results : showsRecent ? recentResults : []),
    [answer, showsRecent, recentResults],
  );

  // The open folder's documents, matched with the answered query so they change with the rows.
  const folderDocs = useOpenFolderManifest().docs;
  const docResults = useMemo(() => matchVaultDocs(answeredQuery, folderDocs), [answeredQuery, folderDocs]);
  const rows = useMemo<PaletteRow[]>(
    () => [
      ...docResults.map((doc) => ({ kind: 'doc' as const, doc })),
      ...results.map((result) => ({ kind: 'project' as const, result })),
    ],
    [docResults, results],
  );
  const activeRow = rows[activeIndex] ?? null;
  // A row picked by arrow or pointer since the last keystroke opens on Enter even while behind.
  const [pickedByPerson, setPickedByPerson] = useState(false);
  // Enter pressed while behind, for the input it was pressed on: the answer's first row opens.
  const [enterFor, setEnterFor] = useState<string | null>(null);
  const enterDue = enterFor !== null && !search.behind && search.held?.input === enterFor;
  const waitShown = search.waitNamed || (enterFor !== null && search.behind);
  // Each answer starts on its own first row.
  const [answerShown, setAnswerShown] = useState(search.held);
  if (answerShown !== search.held) {
    setAnswerShown(search.held);
    setActiveIndex(0);
    setPickedByPerson(false);
  }

  const openRow = useCallback(
    (row: PaletteRow) => {
      if (row.kind === 'doc') {
        void navigate(docsVaultAddress({ slug: row.doc.slug }));
        onClose();
        return;
      }
      pushRecentSlug(row.result.project.slug);
      onSelect(row.result.project.slug);
      onClose();
    },
    [navigate, onClose, onSelect],
  );
  // The remembered Enter acts once, on the answer it waited for: a failure or an empty answer forgets it.
  const firstRow = enterDue && !failure ? (rows[0] ?? null) : null;
  if (enterDue && !firstRow) setEnterFor(null);
  useEffect(() => {
    if (firstRow) openRow(firstRow);
  }, [firstRow, openRow]);

  useEffect(() => {
    const id = requestAnimationFrame(() =>
      inputRef.current?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const trapHandler = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((htmlElement) => !htmlElement.hasAttribute('disabled'));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', trapHandler);
    return () => {
      window.removeEventListener('keydown', trapHandler);
      previousFocusRef.current?.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key !== 'Enter') setEnterFor(null);
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setPickedByPerson(true);
        setActiveIndex((i) => Math.min(i + 1, Math.max(rows.length - 1, 0)));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setPickedByPerson(true);
        setActiveIndex((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key !== 'Enter') return;
      // Enter on a control (Search again, a layer tab) belongs to that control.
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (!pickedByPerson && failure && !search.behind) {
        search.askAgain();
        return;
      }
      if (!pickedByPerson && search.behind) {
        setEnterFor(input);
        return;
      }
      if (activeRow) openRow(activeRow);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeRow, rows.length, onClose, openRow, pickedByPerson, failure, search, input]);

  const handleQueryChange = (next: string) => {
    setQuery(next);
    setActiveIndex(0);
    setPickedByPerson(false);
  };

  useEffect(() => {
    if (!listRef.current) return;
    const htmlElement = listRef.current.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    htmlElement?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  return (
    <motion.div
      ref={scrimLockoutRef}
      onAnimationStart={scrimLockoutOnAnimationStart}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: EXIT_TRANSITION }}
      transition={reducedMotion ? SCRIM_FADE_REDUCED : SCRIM_FADE}
      data-interactive-overlay="true"
      data-overlay-spring="true"
      className="fixed inset-0 z-50 flex items-stretch justify-center md:items-start md:px-[max(1rem,env(safe-area-inset-left))] md:pt-[max(4rem,env(safe-area-inset-top))] md:pr-[max(1rem,env(safe-area-inset-right))]"
    >
      <div
        data-testid="search-palette-backdrop"
        className="absolute inset-0 bg-[color:var(--overlay-scrim)]"
        onClick={onClose}
      />

      {/*
       * Full-screen sheet on mobile, floating card from md. The shared critically damped spring
       * (OVERLAY_SPRING) moves opacity and translateY only, tuned apart from the canvas physics
       * (`--overlay-spring-*` in app/globals.css).
       */}
      <motion.div
        ref={mergeRefs(dialogRef, panelLockoutRef)}
        onAnimationStart={panelLockoutOnAnimationStart}
        initial={OVERLAY_RISE}
        animate={OVERLAY_SETTLED}
        exit={{ ...OVERLAY_RISE, transition: EXIT_TRANSITION }}
        transition={panelTransition}
        data-overlay-spring="true"
        data-search-palette-panel="true"
        onClick={(event) => event.stopPropagation()}
        onPointerDownCapture={() => setEnterFor(null)}
        {...transientSurface("sheet")}
        // eslint-disable-next-line no-restricted-syntax -- a command palette; Dialog has no palette variant yet
      role="dialog"
        aria-modal="true"
        aria-labelledby="search-palette-title"
        aria-describedby="search-palette-help"
        className="relative flex h-full w-full flex-col overflow-hidden border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-3)] md:h-auto md:max-w-xl md:rounded-sheet"
      >
        <div className="flex items-center gap-3 border-b border-[color:var(--color-overlay-2)] px-4 py-3">
          <Search size={ICON_SIZE.lg} className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          <label htmlFor="project-search-input" className="sr-only">
            {t('inputLabel')}
          </label>
          <input
            id="project-search-input"
            ref={inputRef}
            type="text"
            name="project-search"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder={t('inputPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="search-palette-title"
            aria-controls="search-palette-results"
            aria-activedescendant={
              activeRow?.kind === 'doc'
                ? `search-result-doc-${activeRow.doc.slug}`
                : activeRow?.kind === 'project'
                  ? `search-result-project-${activeRow.result.project.slug}`
                  : undefined
            }
            // The value layer sets the type; a lookup's input must not outweigh its results.
            className={fieldClass({ frame: "bare", className: "flex-1" })}
          />
          <kbd className="hidden rounded-micro border border-[color:var(--color-divider)] px-1.5 py-0.5 font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)] sm:inline-block">
            ESC
          </kbd>
          <CloseButton label={t('closeAriaLabel')} onClick={onClose} />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-[color:var(--color-overlay-2)] px-4 py-2">
          <div className="flex items-center gap-2">
            <p
              id="search-palette-title"
              className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]"
            >
              {showsRecent ? t('headingRecent') : t('headingResults')}
            </p>
            {containerLabel ? (
              <span className={badgeClass({ shape: "pill", className: "border border-[color:var(--color-indigo-line-a32)] bg-[color:var(--color-indigo-a12)] font-mono uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-indigo-line-a90)]" })}>
                {t('containerBadge', { name: containerLabel })}
              </span>
            ) : null}
          </div>
          <span className="font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] tabular-nums text-[color:var(--color-text-quaternary)]">
            {failure ? null : waitShown && rows.length > 0 ? (
              <span data-testid="project-search-pending">{t('searching')}</span>
            ) : (
              t('rowsCount', { count: rows.length })
            )}
          </span>
        </div>
        <div
          role="tablist"
          aria-label={t('layerFilterAriaLabel')}
          className="flex items-center gap-1.5 border-b border-[color:var(--color-overlay-2)] px-4 py-2"
        >
          {LAYER_FILTERS.map((option) => {
            const active = layerFilter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                // eslint-disable-next-line no-restricted-syntax -- hand-built tabs not yet moved to TabBar
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setLayerFilter(option.value);
                  setActiveIndex(0);
                }}
                className={controlClass({
                  shape: 'pill',
                  size: 'sm',
                  active,
                  className: cn(
                    'font-mono uppercase tracking-[var(--tracking-caps-14)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
                    !active &&
                      'bg-[color:var(--color-overlay-1)] hover:border-[color:var(--color-border-strong)] hover:text-[color:var(--color-text-primary)]',
                  ),
                })}
              >
                {t(option.labelKey)}
              </button>
            );
          })}
        </div>
        {!query.trim() && recentProjects.length > 0 ? (
          <div className="border-b border-[color:var(--color-overlay-2)] px-4 py-2.5">
            <p className="mb-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-12)] text-[color:var(--color-text-quaternary)]">
              {t('recentSection')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {recentProjects.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => {
                    pushRecentSlug(p.slug);
                    onSelect(p.slug);
                    onClose();
                  }}
                  className={controlClass({
                    shape: 'pill',
                    size: 'md',
                    tone: 'accent',
                    className:
                      'border-[color:var(--color-indigo-line-a22)] bg-[color:var(--color-indigo-a08)] hover:bg-[color:var(--color-indigo-a16)]',
                  })}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {!query.trim() && (
          <div className="border-b border-[color:var(--color-overlay-2)] px-4 py-2.5">
            <p
              id="search-palette-help"
              className="text-body leading-title text-[color:var(--color-text-tertiary)]"
            >
              {t('helpRecent')}
            </p>
          </div>
        )}
        {query.trim() && (
          <p id="search-palette-help" className="sr-only">
            {t('helpKeyboard')}
          </p>
        )}

        <div
          id="search-palette-results"
          ref={listRef}
          role="listbox"
          data-testid="project-search-list"
          data-answered-query={search.held ? answeredQuery : undefined}
          aria-busy={search.behind}
          onPointerMove={() => setPickedByPerson(true)}
          className="flex-1 overflow-y-auto overscroll-y-contain md:max-h-[50vh] md:flex-none"
        >
          {docResults.length > 0 ? (
            <div className="border-b border-[color:var(--color-overlay-2)] px-3 py-2">
              <div className="mb-1 flex items-center gap-1.5 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                <BookOpen size={ICON_SIZE.sm} aria-hidden />
                {t('docsSection', { count: docResults.length })}
              </div>
              <ul className="flex flex-col gap-0.5">
                {docResults.map((d, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <li key={d.slug}>
                      <Link
                        id={`search-result-doc-${d.slug}`}
                        role="option"
                        aria-selected={isActive}
                        data-index={index}
                        {...docsVaultAddress({ slug: d.slug })}
                        onClick={onClose}
                        onMouseEnter={() => setActiveIndex(index)}
                        className={controlClass({
                          shape: "row",
                          size: "sm",
                          tone: isActive ? "default" : "muted",
                          className: cn(
                            "gap-2 rounded-micro",
                            isActive
                              ? "bg-[color:var(--color-indigo-a14)]"
                              : "hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]",
                          ),
                        })}
                      >
                        <BookOpen
                          size={ICON_SIZE.sm}
                          aria-hidden
                          className="shrink-0 text-[color:var(--color-indigo-accent)]"
                        />
                        <span className="min-w-0 flex-1 truncate">{d.title}</span>
                        <span className="min-w-0 truncate font-mono text-caption text-[color:var(--color-text-quaternary)]">
                          {d.slug}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {failure ? (
            <div data-testid="project-search-failed" className="flex flex-col items-center gap-3 px-4 py-8 text-center">
              <p className="text-body-lg text-[color:var(--color-text-secondary)]">
                {t('searchFailed', { code: failure.code })}
              </p>
              <button
                type="button"
                data-testid="project-search-again"
                onClick={() => {
                  search.askAgain();
                  inputRef.current?.focus({ preventScroll: true });
                }}
                className={controlClass({ shape: 'pill', size: 'md', tone: 'secondary' })}
              >
                {t('searchAgain')}
              </button>
            </div>
          ) : results.length === 0 ? (
            docResults.length > 0 ? null : waitShown ? (
              <p data-testid="project-search-pending" className="px-4 py-8 text-center text-body-lg text-[color:var(--color-text-tertiary)]">
                {t('searching')}
              </p>
            ) : projects.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <p className="text-body-lg text-[color:var(--color-text-secondary)]">
                  {t('emptyNoProjectsTitle')}
                </p>
                <p className="mt-2 text-body leading-title text-[color:var(--color-text-tertiary)]">
                  {t('emptyNoProjectsBody')}
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className={controlClass({ shape: "pill", tone: "muted", className: "mt-4 border-[color:var(--color-overlay-3)] px-3 hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-panel)]" })}
                >
                  {t('emptyClose')}
                </button>
              </div>
            ) : filteredProjects.length === 0 && layerFilter !== 'all' ? (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <p className="text-body-lg text-[color:var(--color-text-secondary)]">
                  {t('emptyLayerTitle')}
                </p>
                <p className="mt-2 text-body leading-title text-[color:var(--color-text-tertiary)]">
                  {t('emptyLayerBody', {
                    layer: t(
                      LAYER_FILTERS.find((f) => f.value === layerFilter)?.labelKey ?? 'layerAll',
                    ),
                  })}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLayerFilter('all');
                    setActiveIndex(0);
                  }}
                  className={controlClass({ shape: "pill", className: "mt-4 border-[color:var(--color-indigo-a30)] bg-[color:var(--color-indigo-a08)] px-3 text-[color:var(--color-indigo-line-a90)] hover:bg-[color:var(--color-indigo-a18)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-panel)]" })}
                >
                  {t('emptyLayerReset')}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <p className="text-body-lg text-[color:var(--color-text-secondary)]">{t('emptyNoMatchTitle')}</p>
                <p className="mt-2 text-body leading-title text-[color:var(--color-text-tertiary)]">
                  {t('emptyNoMatchBody', { query: answeredQuery.trim() })}
                </p>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className={controlClass({ shape: "pill", className: "mt-4 border-[color:var(--color-indigo-a30)] bg-[color:var(--color-indigo-a08)] px-3 text-[color:var(--color-indigo-line-a90)] hover:bg-[color:var(--color-indigo-a18)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-panel)]" })}
                >
                  {t('emptyNoMatchClear')}
                </button>
              </div>
            )
          ) : (
            <ul>
              {results.map((r, index) => {
                const rowIndex = docResults.length + index;
                const isActive = rowIndex === activeIndex;
                return (
                  <li key={r.project.slug}>
                    <button
                      type="button"
                      id={`search-result-project-${r.project.slug}`}
                      role="option"
                      aria-selected={isActive}
                      data-index={rowIndex}
                      onClick={() => {
                        pushRecentSlug(r.project.slug);
                        onSelect(r.project.slug);
                        onClose();
                      }}
                      onMouseEnter={() => setActiveIndex(rowIndex)}
                      className={controlClass({
                        shape: 'row',
                        stacked: true,
                        className: cn(
                          'relative items-start gap-3 px-4 py-3 sm:py-3',
                          isActive
                            ? 'bg-[color:var(--color-indigo-a14)]'
                            : 'hover:bg-[color:var(--color-overlay-1)]',
                        ),
                      })}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute inset-y-0 left-0 w-px bg-transparent',
                          isActive ? 'bg-[color:var(--color-indigo-brand)]' : '',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'truncate text-body-lg font-[var(--font-weight-signature)]',
                              r.project.isHub
                                ? 'text-[color:var(--color-indigo-accent)]'
                                : 'text-[color:var(--color-text-primary)]',
                            )}
                          >
                            {highlightMatch(projectDisplayName(r.project, locale), answeredQuery)}
                          </span>
                          {r.project.isHub ? (
                            <span className="rounded-full bg-[color:var(--color-indigo-brand)] px-1.5 py-0.5 font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-on-accent)]">
                              {t('hub')}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-body text-[color:var(--color-text-tertiary)]">
                          {r.project.description}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className={badgeClass({ shape: "pill", className: "border border-[color:var(--color-divider)] font-mono uppercase tracking-[var(--tracking-caps-08)] text-[color:var(--color-text-quaternary)]" })}>
                            {categoryLabel(r.project.category)}
                          </span>
                          <span className={badgeClass({ shape: "pill", className: "border border-[color:var(--color-divider)] font-mono uppercase tracking-[var(--tracking-caps-08)] text-[color:var(--color-text-quaternary)]" })}>
                            {statusLabel(r.project.status)}
                          </span>
                          {r.source && (
                            <span className={badgeClass({ shape: "pill", className: "border border-[color:var(--color-indigo-a30)] bg-[color:var(--color-indigo-a08)] font-mono uppercase tracking-[var(--tracking-caps-08)] text-[color:var(--color-indigo-text-soft)]" })}>
                              {t(MATCH_FIELD_KEYS[r.source])}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="hidden shrink-0 self-center text-right sm:block">
                        <div className="font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-quaternary)]">
                          {String(rowIndex + 1).padStart(2, '0')}
                        </div>
                        <div className="mt-1 font-mono text-caption text-[color:var(--color-text-quaternary)]">
                          {r.project.slug}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--color-overlay-2)] bg-[color:var(--color-elevated)] px-4 py-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-quaternary)]">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <kbd>↑↓</kbd> {t('shortcutMove')}
            </span>
            <span>
              <kbd>↵</kbd> {t('shortcutSelect')}
            </span>
            <span>
              <kbd>ESC</kbd> {t('shortcutClose')}
            </span>
          </div>
          <span>{failure ? null : showsRecent ? t('footerRecent') : t('footerResults', { count: rows.length })}</span>
        </div>
        {/* The one live region: the failure, the named wait, then the answered count or sentence. */}
        <p role="status" data-testid="project-search-status" className="sr-only">
          {failure
            ? t('searchFailed', { code: failure.code })
            : waitShown
              ? t('searching')
              : search.behind
                ? ''
                : rows.length > 0 || showsRecent
                  ? t('rowsCount', { count: rows.length })
                  : t('emptyNoMatchBody', { query: answeredQuery.trim() })}
        </p>
      </motion.div>
    </motion.div>
  );
}
