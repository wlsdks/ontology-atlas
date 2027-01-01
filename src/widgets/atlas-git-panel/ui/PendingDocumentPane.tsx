import { GIT_HEAD_LINE } from "@/shared/ui/tokens/git-frame";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "use-intl";
import { cn } from "@/shared/lib/cn";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { StateMark } from "@/shared/ui/marks/state-mark";
import { Link } from "@/shared/ui/routing/link";
import { Disclosure } from "@/shared/ui";
import type { ConceptCodeState } from "../model/use-concept-code-states";
import { ConceptGlyph } from "./ConceptGlyph";
import { LineDelta } from "./LineDelta";
import { gitDocumentDiff, type GitChangeEntry, type GitDocumentDiffResult } from "@/shared/lib/git/tauri-git";
import { parseUnifiedDiff, type AtlasGitDiffFile } from "@/shared/lib/git/atlas-git-record";

type Translator = (key: string, values?: Record<string, string | number>) => string;

export interface ChangedDocument {
  entry: GitChangeEntry;
  label: string;
  kind: string | null;
  /** The concept's node id, when the document carries one the graph knows. */
  id?: string | null;
}

/**
 * One uncommitted document read whole: its name, kind and state, where it lives and how much
 * changed, with the discard door on the header's right; the document follows in the reading
 * face with changed lines marked in place. The timeline's rows choose which document; the caller
 * keys this pane by path, or an armed discard confirm would re-aim at another document.
 */
export function PendingDocumentPane({
  t,
  vaultPath,
  document,
  kindLabel,
  codeState,
  hunks,
  hunksTooLarge,
  stagedOutsideCount,
  discard,
  below = null,
}: {
  t: Translator;
  vaultPath: string | null;
  document: ChangedDocument | null;
  kindLabel: (kind: string) => string;
  codeState: ConceptCodeState | null;
  hunks: readonly AtlasGitDiffFile[];
  hunksTooLarge: boolean;
  stagedOutsideCount: number;
  discard: (document: ChangedDocument) => React.ReactNode;
  /** The document's own history, under the reader. */
  below?: React.ReactNode;
}) {
  const tBoard = useTranslations("topology.hexBoard");
  if (!document) return null;
  const { entry, label, kind } = document;
  const stale = codeState === "stale";
  const hunk = hunks.find((h) => h.path === entry.path) ?? null;
  const isDocument = Boolean(kind);
  const door = discard(document);
  return (
    <div data-testid="atlas-git-pending-pane" className="flex min-h-0 flex-1 flex-col">
      <header
        data-testid="atlas-git-change-groups"
        className={cn(GIT_HEAD_LINE, "git-fade-in grid flex-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-5 pt-3.5 pb-3.5")}
      >
        <h2 className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5 text-display leading-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {kind ? <ConceptGlyph kind={kind} size={20} stale={stale} staleLabel={t("track.reader.stale")} /> : null}
          <span className={cn("min-w-0 truncate", !kind && "font-mono")}>{label}</span>
        </h2>
        {door ? (
          <div className="col-start-2 row-start-1 justify-self-end has-[[data-testid=atlas-git-discard-step]]:col-span-2 has-[[data-testid=atlas-git-discard-step]]:col-start-1 has-[[data-testid=atlas-git-discard-step]]:row-start-3 has-[[data-testid=atlas-git-discard-step]]:justify-self-stretch">
            {door}
          </div>
        ) : null}
        <p className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          {kind ? <span className="text-[color:var(--color-text-secondary)]">{kindLabel(kind)}</span> : null}
          <span className={cn(TAG, "border-transparent bg-[color:var(--color-overlay-2)]")}>
            <StateMark shape="hollow" size={11} />
            {t(documentStatusKey(entry.status, isDocument))} · {t("track.editedState")}
          </span>
          <span className="min-w-0 font-mono break-words">{entry.path}</span>
          {entry.renamedFrom ? (
            <span className="min-w-0 break-words">{t("docReaderRenamedFrom", { path: entry.renamedFrom })}</span>
          ) : null}
          <LineDelta delta={hunk} />
          {stale ? (
            <span
              data-testid="atlas-git-stale-tag"
              className={cn(TAG, "border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a08)] text-[color:var(--color-amber-source-text-a95)]")}
            >
              {t("track.reader.stale")}
            </span>
          ) : codeState === "untold" ? (
            <Link
              to="/$locale/changes/"
              data-testid="atlas-git-untold-tag"
              className={cn(TAG, "transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]")}
            >
              {tBoard("trustUnchecked")}
            </Link>
          ) : null}
          {stagedOutsideCount > 0 ? (
            <span>
              {t("stagedOutsideNotice", { count: stagedOutsideCount })}
            </span>
          ) : null}
        </p>
      </header>
      <DocumentChangeReader
        t={t}
        vaultPath={vaultPath}
        document={document}
        fallback={hunk}
        fallbackTooLarge={hunksTooLarge}
        bare
      />
      {below}
    </div>
  );
}

const TAG =
  "inline-flex h-5 items-center gap-1.5 rounded-[var(--radius-micro)] border border-[color:var(--color-border-strong)] px-1.5 whitespace-nowrap text-[color:var(--color-text-secondary)]";

/**
 * One document, whole, in the reading face: each source line is one block, added lines on
 * the success tint and removed lines struck through on the danger tint, still readable.
 * The document comes from `git_document_diff`; when that read is unavailable the hunk diff
 * already on screen is drawn, so the pane never goes blank.
 */
export function DocumentChangeReader({
  t,
  vaultPath,
  document,
  fallback,
  fallbackTooLarge = false,
  source,
  action = null,
  bare = false,
}: {
  t: Translator;
  vaultPath: string | null;
  document: ChangedDocument;
  fallback: AtlasGitDiffFile | null;
  fallbackTooLarge?: boolean;
  source?: string;
  action?: React.ReactNode;
  /** The caller draws the header; only the document is drawn here. */
  bare?: boolean;
}) {
  const { entry, label, kind } = document;
  const codeReader = useTranslations("codeReader");
  // `undefined` = not read yet, `null` = unavailable (no folder, no bridge, a refused read).
  const [whole, setWhole] = useState<AtlasGitDiffFile | null | undefined>(undefined);
  const [tooLarge, setTooLarge] = useState(false);
  const [withheld, setWithheld] = useState<GitDocumentDiffResult["withheld"]>(null);
  // A commit's text never changes. The folder's does: the list tells by its own lines, or by the
  // file's time where those are too long to send.
  const textStamp = useMemo(
    () => (source ? null : JSON.stringify([entry.status, entry.readAt, fallback?.lines])),
    [source, entry.status, entry.readAt, fallback],
  );
  useEffect(() => {
    if (!vaultPath) return;
    let cancelled = false;
    void gitDocumentDiff(vaultPath, entry.path, source, entry.renamedFrom)
      .then((result) => {
        if (cancelled) return;
        setTooLarge(result?.tooLarge ?? false);
        setWithheld(result?.withheld ?? null);
        const parsed = result && !result.tooLarge ? parseUnifiedDiff(result.diff)[0] ?? null : null;
        setWhole(parsed);
      })
      .catch(() => {
        if (!cancelled) {
          setTooLarge(false);
          setWithheld(null);
          setWhole(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [vaultPath, entry.path, entry.renamedFrom, source, textStamp]);

  const scroll = useKeptScroll<HTMLElement>(vaultPath && `${vaultPath}:git:${source ?? "pending"}:${entry.path}`);

  const file = whole ?? fallback;
  // Both draw hunks, but the header says which: too long for one pane, or unreadable whole.
  const longDocument = tooLarge && fallback !== null;
  const partial = !longDocument && (whole === null || !vaultPath) && fallback !== null;
  // Only a concept document is prose; an ignore file's `#` line is not a title and its `---`
  // is not front matter. A step's file entry may carry kind `""`, which is no kind.
  const isDocument = Boolean(kind);
  const { frontmatter, body, lines, frontmatterChanged, firstHeadingIndex } = useMemo(() => {
    const all = file?.lines ?? [];
    const split = isDocument ? splitFrontmatter(all) : { frontmatter: [] as Line[], body: [...all] };
    // The body's first heading repeats the header's name, so it is not drawn.
    const firstHeading = split.body.findIndex((line) => /^#{1,3}\s+/.test(line.text));
    return {
      ...split,
      lines: all,
      frontmatterChanged: split.frontmatter.some((line) => line.kind !== "context"),
      firstHeadingIndex: firstHeading,
    };
  }, [file, isDocument]);

  return (
    <article
      ref={scroll}
      data-testid="atlas-git-diff-pre"
      // Focusable so a long document scrolls by keyboard, and Tab reaches it before the
      // destructive door.
      tabIndex={0}
      aria-label={label}
      className="git-fade-in flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
    >
      {/*
        One reading measure for header, door, box and body, left-anchored at every width, so
        the door's right edge is the text's right edge.
      */}
      <div className="flex w-full max-w-[var(--measure-doc-column)] flex-col gap-4">
      {bare ? null : <header className="flex flex-none flex-col gap-1">
        <h2
          className="flex items-center gap-2 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
        >
          {kind ? <OntologyMapKindGlyph kind={kind} size={source ? 14 : 16} /> : null}
          <span className="min-w-0 truncate">{label}</span>
        </h2>
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
          {/* The path, unless the name above or the step's file chooser already prints it. */}
          {entry.path === label || source ? null : <span className="min-w-0 break-words font-mono">{entry.path}</span>}
          <span>{t(documentStatusKey(entry.status, isDocument))}</span>
          {/* A renamed document carries the name it had: "renamed" without it is half the fact. */}
          {entry.renamedFrom ? (
            <span className="min-w-0 break-words">{t("docReaderRenamedFrom", { path: entry.renamedFrom })}</span>
          ) : null}
          <LineDelta delta={file} />

        </p>
        {action ? <div className="mt-1 flex w-full flex-none flex-col">{action}</div> : null}
      </header>}

      {lines.length === 0 && (whole !== undefined || !vaultPath) ? (
        <p className="text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {withheld === "notAFile"
            ? codeReader("state.notText", { path: entry.path })
            : t(withheld ? "diffWithheld" : fallbackTooLarge ? "diffTooLarge" : "diffEmpty")}
        </p>
      ) : null}

      {/* A fragment changes the meaning of every line below, so it is said above the body. */}
      {longDocument || partial ? (
        <p
          data-testid="atlas-git-doc-fragment"
          className="flex items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]"
        >
          <span aria-hidden className="w-4 border-t border-dashed border-[color:var(--color-border-strong)]" />
          <span className="min-w-0">{longDocument ? t("docReaderLong") : t("docReaderPartial")}</span>
          <span aria-hidden className="min-w-4 flex-1 border-t border-dashed border-[color:var(--color-border-strong)]" />
        </p>
      ) : null}
      {frontmatter.length > 0 ? (
        frontmatterChanged ? (
          <section
            data-testid="atlas-git-doc-frontmatter"
            className="flex flex-none flex-col rounded-[var(--radius-card)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] -mx-2 px-2 py-2 text-label leading-label"
          >
            <p className="pb-1 text-[color:var(--color-text-tertiary)]">{t("docReaderInfoBox")}</p>
            {frontmatter.map((line, index) => (
              <p key={index} className={cn("whitespace-pre-wrap break-words -mx-1 px-1 font-mono text-[color:var(--color-text-tertiary)]", markClass(line.kind))}>
                <MarkLabel t={t} kind={line.kind} />
                {line.text}
              </p>
            ))}
          </section>
        ) : (
          /* Unchanged front matter: one quiet line opened on demand, so it never outweighs the change. */
          <Disclosure
            summary={t("docReaderInfoBoxUnchanged")}
            className="flex-none"
            data-testid="atlas-git-doc-frontmatter"
          >
            <div className="mt-1 flex flex-col font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">
              {frontmatter.map((line, index) => (
                <p key={index} className="whitespace-pre-wrap break-words px-1">{line.text}</p>
              ))}
            </div>
          </Disclosure>
        )
      ) : null}

      <div className="flex flex-col">
        {body.map((line, index) =>
          isDocument ? (
            <ProseLine key={index} t={t} line={line} hideHeadingText={index === firstHeadingIndex ? label : null} />
          ) : (
            <FileLine key={index} t={t} line={line} />
          ),
        )}
      </div>
      </div>
    </article>
  );
}

type Line = { kind: "added" | "removed" | "context" | "skip"; text: string };

/** The copy key naming what happened to a document or file: new, changed, deleted or renamed. */
export function documentStatusKey(status: string, isDocument: boolean): string {
  const noun = isDocument ? "" : "File";
  if (status === "added") return `docReader${noun}New`;
  if (status === "deleted") return `docReader${noun}Deleted`;
  if (status === "renamed") return `docReader${noun}Renamed`;
  return `docReader${noun}Changed`;
}

function splitFrontmatter(lines: readonly Line[]): { frontmatter: Line[]; body: Line[] } {
  if (lines.length === 0 || lines[0].text.trim() !== "---") return { frontmatter: [], body: [...lines] };
  const close = lines.findIndex((line, index) => index > 0 && line.text.trim() === "---");
  if (close === -1) return { frontmatter: [], body: [...lines] };
  return { frontmatter: lines.slice(1, close), body: lines.slice(close + 1) };
}

function markClass(kind: Line["kind"]): string {
  if (kind === "added") return "rounded-[var(--radius-micro)] bg-[color:var(--color-success-a12)]";
  if (kind === "removed")
    return "rounded-[var(--radius-micro)] bg-[color:var(--color-danger-a10)] line-through decoration-[color:var(--color-danger-text)]";
  return "";
}

function MarkLabel({ t, kind }: { t: Translator; kind: Line["kind"] }) {
  if (kind === "added") return <span className="sr-only">{t("docReaderAddedLine")} </span>;
  if (kind === "removed") return <span className="sr-only">{t("docReaderRemovedLine")} </span>;
  return null;
}

/**
 * The inline marks a vault document uses (strong, code, a link's text), drawn rather than
 * shown raw; anything else stays as written, since a guessing reader is worse.
 */
function inlineMarkdown(text: string): React.ReactNode {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]*\))/g;
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const piece = match[0];
    const key = `${at}`;
    if (piece.startsWith("**")) {
      out.push(
        <b key={key} className="font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {piece.slice(2, -2)}
        </b>,
      );
    } else if (piece.startsWith("`")) {
      out.push(
        <code key={key} className="rounded-[var(--radius-micro)] bg-[color:var(--color-overlay-1)] px-1 font-mono text-label">
          {piece.slice(1, -1)}
        </code>,
      );
    } else if (piece.startsWith("[[")) {
      // A wikilink's target belongs to the map; this reader draws its name.
      out.push(
        <span key={key} className="text-[color:var(--color-text-primary)]">
          {(piece.slice(2, -2).split("|").pop() ?? "").trim()}
        </span>,
      );
    } else {
      const label = /^\[([^\]]+)\]/.exec(piece);
      out.push(
        <span key={key} className="text-[color:var(--color-text-primary)]">
          {label ? label[1] : piece}
        </span>,
      );
    }
    last = at + piece.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length > 0 ? out : text;
}

/** A stretch the diff left out, drawn rather than left as blank space: hiding the cut
 *  would make the reading a lie. */
function SkipRule({ t }: { t: Translator }) {
  return (
    <p className="my-1 flex items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="flex-1 border-t border-dashed border-[color:var(--color-border-strong)]" />
      <span aria-hidden>⋯</span>
      <span aria-hidden className="flex-1 border-t border-dashed border-[color:var(--color-border-strong)]" />
      <span className="sr-only">{t("diffSkippedHint")}</span>
    </p>
  );
}

function FileLine({ t, line }: { t: Translator; line: Line }) {
  if (line.kind === "skip") return <SkipRule t={t} />;
  return (
    <p
      className={cn(
        "-mx-2 px-2 font-mono text-label leading-label break-words whitespace-pre-wrap text-[color:var(--color-text-tertiary)]",
        markClass(line.kind),
      )}
    >
      <MarkLabel t={t} kind={line.kind} />
      {line.text === "" ? " " : line.text}
    </p>
  );
}

function ProseLine({
  t,
  line,
  hideHeadingText = null,
}: {
  t: Translator;
  line: Line;
  hideHeadingText?: string | null;
}) {
  const mark = markClass(line.kind);
  if (line.kind === "skip") return <SkipRule t={t} />;
  const text = line.text;
  if (text.trim() === "") {
    // A blank line is rhythm; an added or removed blank line is still a change and keeps its tint.
    return <div className={cn("h-3", mark && "my-0.5 h-2")} aria-hidden={mark === ""} />;
  }
  const heading = /^(#{1,3})\s+(.*)$/.exec(text);
  if (heading) {
    if (hideHeadingText !== null && heading[2].trim() === hideHeadingText.trim() && line.kind === "context") return null;
    const level = heading[1].length;
    const Tag = level === 1 ? "h3" : "h4";
    return (
      <Tag
        className={cn(
          "-mx-2 mt-4 mb-1 px-2 font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] first:mt-0",
          level === 1 ? "text-title" : level === 2 ? "text-body-lg" : "text-body",
          mark,
        )}
      >
        <MarkLabel t={t} kind={line.kind} />
        {inlineMarkdown(heading[2])}
      </Tag>
    );
  }
  // A list item keeps the document's own number; only the marker moves into its own column.
  const item = /^\s*([-*]|\d+[.)])\s+(.*)$/.exec(text);
  if (item) {
    const bullet = item[1] === "-" || item[1] === "*" ? "•" : item[1];
    return (
      <p className={cn("-mx-2 flex gap-2 px-2 pl-5 text-reading leading-prose text-[color:var(--color-text-secondary)]", mark)}>
        <span aria-hidden className="shrink-0 tabular-nums text-[color:var(--color-text-tertiary)]">{bullet}</span>
        <MarkLabel t={t} kind={line.kind} />
        <span className="min-w-0 break-words">{inlineMarkdown(item[2])}</span>
      </p>
    );
  }
  return (
    <p className={cn("-mx-2 break-words px-2 text-reading leading-prose text-[color:var(--color-text-secondary)]", mark)}>
      <MarkLabel t={t} kind={line.kind} />
      {inlineMarkdown(text)}
    </p>
  );
}
