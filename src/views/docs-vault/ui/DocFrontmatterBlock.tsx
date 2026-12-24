import { useMemo, useState } from "react";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { useLocale, useTranslations } from "use-intl";
import type { VaultDoc } from "@/entities/docs-vault";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import { VaultConflictError, type AgentActivityStatus } from "@/entities/vault-session";
import { useDocumentProblems } from "@/features/vault-ontology";
import { computeEditAge } from "@/shared/lib/edit-provenance/edit-age";
import { useWordsOverFile } from "@/shared/lib/edit-provenance/words-over-file";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { useFailureSentence, type FailureCopy } from "@/shared/lib/failures/use-failure-sentence";
import { useHeldAnswer } from "@/shared/lib/open-vault/use-held-answer";
import { useDebounced } from "@/shared/lib/scheduling/use-debounced";
import type { DocumentDraft, DocumentProblems } from "@/shared/lib/open-vault/validation-protocol";
import { previewNodeFile } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { CloseButton, Dialog, LastEditSubjectRow, MtimeConflictBadge } from "@/shared/ui";
import { OutsideChangeChoice } from "@/shared/ui/fields/outside-change-choice";
import { reclassifyMoveTarget } from "../lib/doc-actions/kind-folder-move";
import { hasDocMtimeConflict, resolveDocLastEditSubject } from "../lib/doc-actions/resolve-doc-edit-subject";
import { collectCodeLocations, graphFieldKeys, REFERENCE_KEYS, toRefTokens, formatValue } from "../lib/doc-frontmatter/fields";
import { buildFrontmatterPatch, isEditableKind, nameLocalesFor } from "../lib/doc-frontmatter/quick-patch";
import type { DocFrontmatterPatch } from "../model/use-doc-write-actions";
import { CodeLocationsList } from "./doc-frontmatter/CodeLocationsList";
import { DocumentFacts } from "./doc-frontmatter/DocumentFacts";
import { FrontmatterExample } from "./doc-frontmatter/FrontmatterExample";
import { FrontmatterFieldRows } from "./doc-frontmatter/FrontmatterFieldRows";
import { QuickPatchSection, type KindChangeReferrerRow } from "./doc-frontmatter/QuickPatchSection";
import { ValidationIssueRows } from "./doc-frontmatter/ValidationIssueRows";

const EMPTY_SELF_EDIT_TIMESTAMPS: ReadonlyMap<string, number> = new Map();
/** Before Rust answers: nothing is reported yet, which is not a clean document. */
const NO_PROBLEMS: DocumentProblems = { issues: [], dangling: [], misfiled: [], unreadLine: null };
/** A draft is checked once the person stops changing it for this long, not at every pick. */
const DRAFT_SETTLE_MS = 400;

export interface DocFrontmatterBlockProps {
  doc: VaultDoc;
  open: boolean;
  onClose: () => void;
  canEdit?: boolean;
  domainOptions?: Array<{ slug: string; title: string }>;
  onPatch?: (patch: DocFrontmatterPatch) => Promise<void>;
  /** What a kind change would do to the notes that name this one, asked of Rust. */
  kindChangeReferrers?: (newKind: string, newSlug: string) => Promise<KindChangeReferrerRow[]>;
  onNavigate?: (slug: string) => void;
  /** Null means the reference is not in the vault and is not a link. */
  resolveRef?: (token: string) => string | null;
  agentActivityStatus?: AgentActivityStatus | null;
  selfEditTimestamps?: ReadonlyMap<string, number>;
  /** Whether the app itself was writing this document then (`wroteInApp`): a Git act, an undo. */
  wroteInAppAt?: (slug: string, atMs: number) => boolean;
  /** The page asked for the form that gives a document its kind: the sheet opens on it. */
  choosingKind?: boolean;
}

/** One array for every render: a new one would ask Rust for the example again without end. */
const NO_DOMAINS: Array<{ slug: string; title: string }> = [];

/** How many properties the sheet lists for `doc`. */
export function propertyCountOf(doc: VaultDoc): number {
  return graphFieldKeys(doc.frontmatter).filter((key) => formatValue(doc.frontmatter?.[key], key) !== null).length;
}

type HeaderWords = { kind: string; domain: string; title: string } & Record<`name:${string}`, string>;

const namedWords = (names: Record<string, string>) =>
  Object.fromEntries(Object.entries(names).map(([code, name]) => [`name:${code}`, name]));

/** A document's properties: every field the map reads, the facts about the file, and the form that changes them. */
export function DocFrontmatterBlock({
  doc,
  open,
  onClose,
  canEdit = false,
  domainOptions = NO_DOMAINS,
  onPatch,
  kindChangeReferrers,
  onNavigate,
  resolveRef,
  agentActivityStatus = null,
  selfEditTimestamps,
  wroteInAppAt,
  choosingKind = false,
}: DocFrontmatterBlockProps) {
  const t = useTranslations("docsVault.frontmatterBlock");
  const tProvenance = useTranslations("editProvenance");
  const locale = useLocale();
  const kindLabel = useOntologyKindLabel();
  const failureSentence = useFailureSentence();
  const [patching, setPatching] = useState(false);
  const [saving, setSaving] = useState(false);
  // `sentence` is the reader's language and the only half on the page; `detail` is the
  // machine's English for `data-failure-detail` (`use-failure-sentence.ts`).
  const [error, setError] = useState<FailureCopy | null>(null);
  // Lazy initial state keeps `Date.now()` out of render; the per-document key resets both.
  const [openedMtime] = useState(() => doc.mtime);
  const [viewOpenedAtMs] = useState(() => Date.now());
  const resolvedSelfEditTimestamps = selfEditTimestamps ?? EMPTY_SELF_EDIT_TIMESTAMPS;
  const lastEditSubjectFact = useMemo(
    () =>
      resolveDocLastEditSubject({
        doc: { slug: doc.slug, path: doc.path },
        agentActivityStatus,
        selfEditTimestamps: resolvedSelfEditTimestamps,
      }),
    [doc.slug, doc.path, agentActivityStatus, resolvedSelfEditTimestamps],
  );
  const lastEditSubjectRow = (() => {
    if (!lastEditSubjectFact) return null;
    const age = computeEditAge(lastEditSubjectFact.atMs, viewOpenedAtMs);
    return {
      kind: lastEditSubjectFact.kind,
      prefixLabel: tProvenance("prefix"),
      subjectLabel: tProvenance(
        lastEditSubjectFact.kind === "agent" ? "subjectAgent" : "subjectHuman",
      ),
      ageLabel: tProvenance(`age.${age.key}`, { count: age.count }),
    };
  })();
  const mtimeConflict = hasDocMtimeConflict({
    doc: { slug: doc.slug, mtime: doc.mtime },
    baselineMtime: openedMtime,
    selfEditTimestamps: resolvedSelfEditTimestamps,
    wroteInAppAt,
  });
  const currentKind = formatValue(doc.frontmatter?.kind);
  const editing = patching || (choosingKind && !currentKind);
  const currentDomain = formatValue(doc.frontmatter?.domain) ?? "";
  const currentTitle = formatValue(doc.frontmatter?.title) ?? doc.title;
  const nameLocales = nameLocalesFor(locale, doc.frontmatter);
  const currentNames = Object.fromEntries(
    nameLocales.map((code) => [code, formatValue(doc.frontmatter?.[`display_${code}`]) ?? ""]),
  );
  const words = useWordsOverFile<HeaderWords>({ ...namedWords(currentNames), kind: currentKind ?? "", domain: currentDomain, title: currentTitle }, saving);
  const { kind: draftKind, domain: draftDomain, title: draftTitle } = words.values;
  const draftNames = Object.fromEntries(nameLocales.map((code) => [code, words.values[`name:${code}`] ?? ""]));
  const moveTarget = editing ? reclassifyMoveTarget(doc.slug, currentKind, draftKind) : null;
  const kindChangeTarget = moveTarget ?? doc.slug;
  const asksKindChange = Boolean(editing && currentKind && draftKind && draftKind !== currentKind && kindChangeReferrers);
  const askKindChange = useMemo(
    () => (asksKindChange && kindChangeReferrers ? () => kindChangeReferrers(draftKind, kindChangeTarget) : null),
    [asksKindChange, kindChangeReferrers, draftKind, kindChangeTarget],
  );
  const kindChangeInput = asksKindChange ? `${draftKind}\n${kindChangeTarget}` : null;
  const kindChange = useHeldAnswer({ input: kindChangeInput, scope: doc.slug, ask: askKindChange });
  const kindChangeRows =
    kindChange.held?.status === "answered" && kindChange.held.input === kindChangeInput ? kindChange.held.value : [];

  const activeKind = editing ? draftKind : currentKind ?? "";
  const activeDomain = editing ? draftDomain : currentDomain;
  const isDrafting = activeKind !== (currentKind ?? "") || activeDomain !== currentDomain;
  const draft = useMemo<DocumentDraft | null>(
    () => (isDrafting ? { kind: activeKind, domain: activeDomain, movesTo: moveTarget } : null),
    [isDrafting, activeKind, activeDomain, moveTarget],
  );
  const settledDraft = useDebounced(draft, DRAFT_SETTLE_MS);

  const problems = useDocumentProblems(doc.slug, settledDraft) ?? NO_PROBLEMS;

  const [exampleOpen, setExampleOpen] = useState(false);
  const { state: exampleCopyState, copy: copyExample } = useCopyFeedback();
  const exampleNode = useMemo(() => {
    if (!currentKind || !open) return null;
    const needsDomain = currentKind === "capability" || currentKind === "element";
    return {
      kind: currentKind,
      title: t("exampleTitleFor", { kind: kindLabel(currentKind) }),
      displayNames: [],
      ...(needsDomain ? { domain: domainOptions[0]?.slug ?? "example-domain" } : {}),
    };
  }, [currentKind, open, domainOptions, kindLabel, t]);
  const askExample = useMemo(
    () => (exampleNode ? () => previewNodeFile(exampleNode).then((made) => made.text) : null),
    [exampleNode],
  );
  const exampleInput = exampleNode ? JSON.stringify(exampleNode) : null;
  const example = useHeldAnswer({ input: exampleInput, scope: doc.slug, ask: askExample });
  const exampleDoc =
    example.held?.status === "answered" && example.held.input === exampleInput ? example.held.value : null;

  const fields = graphFieldKeys(doc.frontmatter).map((key) => {
    const raw = doc.frontmatter?.[key];
    const ref = REFERENCE_KEYS.has(key) ? toRefTokens(raw) : null;
    return {
      key: key as string,
      value: formatValue(raw, key),
      refTokens: ref?.tokens ?? null,
      refIsArray: ref?.isArray ?? false,
    };
  }).filter(
    (f): f is {
      key: string;
      value: string;
      refTokens: string[] | null;
      refIsArray: boolean;
    } => f.value !== null,
  );

  const hasReferenceField = fields.some((f) => REFERENCE_KEYS.has(f.key));
  const codeLocations = collectCodeLocations(doc.frontmatter?.elements);
  const definitionLede = formatValue(doc.frontmatter?.definition);

  const kindValue = currentKind;
  const danglingSet = new Set(problems.dangling);
  const canQuickPatch =
    canEdit && Boolean(onPatch) && (kindValue == null || isEditableKind(kindValue));

  function resetDraft() {
    words.reset();
    setError(null);
  }

  function closeForm() {
    setPatching(false);
    resetDraft();
    if (choosingKind) onClose();
  }

  function startEditing() {
    resetDraft();
    setPatching(true);
  }

  async function handleSave() {
    if (!onPatch) return;
    setSaving(true);
    setError(null);
    try {
      const patch = buildFrontmatterPatch(
        { kind: draftKind, domain: draftDomain, title: draftTitle, names: draftNames },
        { kind: currentKind, domain: currentDomain, title: currentTitle, names: currentNames },
        nameLocales,
      );
      if (Object.keys(patch).length > 0) {
        await onPatch(patch);
      }
      if (words.isAside) words.saved(words.values);
      else closeForm();
    } catch (caughtError) {
      setError(
        caughtError instanceof VaultConflictError
          ? { sentence: t("saveConflict"), detail: caughtError.message }
          : failureSentence(caughtError, t("saveFailed")),
      );
    } finally {
      setSaving(false);
    }
  }

  const quickPatchSection = canQuickPatch ? (
    <QuickPatchSection
      docSlug={doc.slug}
      editing={editing}
      saving={saving}
      error={error}
      draftKind={draftKind}
      onDraftKind={(kind) => words.set({ kind })}
      draftDomain={draftDomain}
      onDraftDomain={(domain) => words.set({ domain })}
      draftTitle={draftTitle}
      onDraftTitle={(title) => words.set({ title })}
      draftNames={draftNames}
      onDraftName={(code, name) => words.set({ [`name:${code}`]: name })}
      hasClash={words.clashes.length > 0}
      outsideChange={<OutsideChangeChoice hasClash={words.clashes.length > 0} isAside={words.isAside} onShowFile={words.showFile} onBackToMine={words.backToMine} />}
      nameLocales={nameLocales}
      domainOptions={domainOptions}
      moveTarget={moveTarget}
      kindChangeRows={kindChangeRows}
      onStartEditing={startEditing}
      onSave={() => void handleSave()}
      onCancel={closeForm}
    />
  ) : null;

  return (
      <Dialog
        open={open}
        onClose={onClose}
        size="md"
        labelledBy="doc-frontmatter-dialog-title"
        testId="doc-frontmatter-dialog"
        className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col"
      >
        <div className="flex items-start gap-3">
        <h2 id="doc-frontmatter-dialog-title" className="flex min-w-0 flex-1 items-center gap-2 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {kindValue ? <OntologyMapKindGlyph kind={kindValue} size={14} className="flex-none" /> : null}
          <span className="truncate">{kindValue ? kindLabel(kindValue) : t("ariaLabel")}</span>
          <span className="ml-auto flex-none text-label font-normal leading-label text-[color:var(--color-text-tertiary)]">
            {t("collapsedSummary", { count: fields.length })}
          </span>
        </h2>
          <CloseButton label={t("close")} onClick={onClose} className="-mt-1 -mr-1 flex-none" />
        </div>
        <div className="-mx-4 mt-3 min-h-0 overflow-y-auto px-4 font-mono text-body leading-prose text-[color:var(--color-text-tertiary)]">
        <DocumentFacts doc={doc} />
        {lastEditSubjectRow ? (
          <div className="mt-2 font-sans">
            <LastEditSubjectRow
              kind={lastEditSubjectRow.kind}
              prefixLabel={lastEditSubjectRow.prefixLabel}
              subjectLabel={lastEditSubjectRow.subjectLabel}
              ageLabel={lastEditSubjectRow.ageLabel}
            />
          </div>
        ) : null}
        {mtimeConflict ? (
          <div className="mt-2 font-sans">
            <MtimeConflictBadge message={tProvenance("conflictMessage")} />
          </div>
        ) : null}
        {definitionLede ? (
          <div data-testid="doc-frontmatter-definition" className="mt-3 font-sans">
            <div className="text-label text-[color:var(--color-text-quaternary)]">{t("definitionLabel")}</div>
            <p className="mt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{definitionLede}</p>
          </div>
        ) : null}
        {fields.length > 0 ? <div className="mt-3 border-t border-[color:var(--color-divider)] pt-2">
          <div className="text-[color:var(--color-text-quaternary)]" aria-hidden>
            ---
          </div>
          <FrontmatterFieldRows
            fields={fields}
            onNavigate={onNavigate}
            resolveRef={resolveRef}
            danglingSet={danglingSet}
          />
          <div className="text-[color:var(--color-text-quaternary)]" aria-hidden>
            ---
          </div>
          {/* One consumer reads all relation keys: the compiler, which reports, never refuses, an
             unresolved entry (`tests/contract/controls/field-help-consumers.contract.test.ts`). */}
          {hasReferenceField ? (
            <div className="mt-2 border-t border-[color:var(--color-divider)] pt-2">
              <p
                data-testid="doc-frontmatter-relations-help"
                className="max-w-[var(--measure-prose)] font-sans text-body leading-body text-[color:var(--color-text-tertiary)]"
              >
                {t("relationsConsumerHelp")}
              </p>
            </div>
          ) : null}
        </div> : null}
        {codeLocations.length > 0 ? <CodeLocationsList codeLocations={codeLocations} /> : null}
        {quickPatchSection}
        {editing && isDrafting ? <ValidationIssueRows problems={problems} kindFolderTarget={null} editing /> : null}
        <p
          data-testid="doc-frontmatter-note" className="mt-2 flex items-center gap-1.5 font-sans text-label text-[color:var(--color-text-quaternary)]">
          <svg width="16" height="6" viewBox="0 0 16 6" aria-hidden="true" className="shrink-0">
            <line
              x1="1"
              y1="3"
              x2="15"
              y2="3"
              stroke="var(--map-edge-contains-mark, var(--color-border-strong))"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          {t("note")}
        </p>
        {exampleDoc ? (
          <FrontmatterExample
            exampleDoc={exampleDoc}
            open={exampleOpen}
            onToggle={() => setExampleOpen((v) => !v)}
            copied={exampleCopyState === "copied"}
            onCopy={() => void copyExample(exampleDoc)}
          />
        ) : null}
        </div>
      </Dialog>
  );
}
