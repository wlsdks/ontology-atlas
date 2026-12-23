import { type KeyboardEvent, type Ref, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";
import { useOntologyInsight, useOpenVaultRevisionState } from "@/features/vault-ontology";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { commandKey } from "@/shared/lib/keyboard/command-key";
import { mergeRefs } from "@/shared/lib/merge-refs";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import { askOnSnapshot } from "@/shared/lib/open-vault/ask-on-snapshot";
import { replyIsCurrent } from "@/shared/lib/open-vault/reply-is-current";
import { nextRequestNumber } from "@/shared/lib/open-vault/request-number";
import { findSimilarOpenVaultTitle } from "@/shared/lib/open-vault/tauri-open-vault";
import { useHeldAnswer } from "@/shared/lib/open-vault/use-held-answer";
import { Button, CloseButton, RowButton, SimilarNodeWarning } from "@/shared/ui";
import { fieldLabel } from "@/shared/ui/control-class";
import { Input } from "@/shared/ui/fields/input";
import { SegmentedControl } from "@/shared/ui/fields/segmented-control";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { KINDS_WITH_PARENT } from "../../model/authoring/create-defaults";

export type CreateNodeKind = "project" | "domain" | "capability" | "element";

export interface CreateNodeInput {
  title: string;
  kind: CreateNodeKind;
  domain?: string;
  localeLabels?: Record<string, string>;
  description?: string;
}

/** A document a new concept can go in; `domain` is the domain a capability belongs to. */
export interface CreatePlace {
  value: string;
  label: string;
  kind: "domain" | "capability";
  domain?: string;
}

const KINDS: readonly CreateNodeKind[] = ["project", "domain", "capability", "element"];
const KIND_LABEL_KEY: Record<CreateNodeKind, string> = {
  project: "kindProject",
  domain: "kindDomain",
  capability: "kindCapability",
  element: "kindElement",
};
const KIND_MEANING_KEY: Record<CreateNodeKind, string> = {
  project: "kindMeaningProject",
  domain: "kindMeaningDomain",
  capability: "kindMeaningCapability",
  element: "kindMeaningElement",
};
/** Enough matches to pick from without the card growing past the map's panel height. */
const PARENT_MATCHES_SHOWN = 5;

/**
 * The concept of `kind` Rust finds equal or close to the title being typed
 * (`open_vault_similar_title`). The last answer stays while the next is asked; the hint is advisory,
 * so a failure or a refused snapshot shows nothing.
 */
function useSimilarConcept(title: string, kind: CreateNodeKind): KnowledgeGraphNode | null {
  const { insight } = useOntologyInsight();
  const revisionState = useOpenVaultRevisionState(insight);
  const folderScope = useVaultSessionIdentityScope();
  const trimmed = title.trim();
  const revision = revisionState.status === "acknowledged" ? revisionState.revision : null;
  const ask = useMemo(
    () =>
      revision === null || trimmed === ""
        ? null
        : async (): Promise<KnowledgeGraphNode | null> => {
            const reply = await askOnSnapshot(revision, async (identity) => {
              const request = nextRequestNumber("similar-title");
              const answered = await findSimilarOpenVaultTitle({ stamp: { ...identity, request }, list: "concepts", title: trimmed, kind });
              if (!replyIsCurrent(identity, request, answered.stamp)) throw codedFailure("cancelled");
              return answered;
            });
            return reply.found ? (revision.nodes[reply.found.position] ?? null) : null;
          },
    [revision, trimmed, kind],
  );
  const { held } = useHeldAnswer({ input: trimmed === "" ? null : `${kind}:${trimmed}`, scope: folderScope, ask });
  return held?.status === "answered" ? held.value : null;
}

/** What was typed in the card and not created, kept per folder for the app's run. */
interface CreateNodeDraft {
  title: string;
  description: string;
  secondaryName: string;
  kind: CreateNodeKind;
  parent: string;
  /** Where the card stood when it opened: opened elsewhere, only the words return. */
  openedOn: string;
}

export function CreateNodeForm({
  folder,
  defaultKind,
  defaultParent,
  places,
  primaryLocale,
  secondaryLocale,
  onCreate,
  onOpenExisting,
  onClose,
  rootRef,
}: {
  /** The open folder's path. */
  folder: string | null;
  defaultKind: CreateNodeKind;
  defaultParent: string;
  places: readonly CreatePlace[];
  primaryLocale: string;
  secondaryLocale: string;
  onCreate: (input: CreateNodeInput, options: { keepOpen: boolean }) => Promise<boolean>;
  onOpenExisting: (id: string) => void;
  onClose: () => void;
  rootRef?: Ref<HTMLElement>;
}) {
  const t = useTranslations("topology.createNode");
  const tBusy = useTranslations("docsVault.emptyFolder");
  const headingId = useId();
  const kindId = useId();
  const titleRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLElement | null>(null);
  const draftKey = `create-concept:${folder ?? ""}`;
  const openedOn = `${defaultKind}:${defaultParent}`;
  const [kept] = useState(() => readArrivalMemory<CreateNodeDraft | null>(draftKey) ?? null);
  const keptHere = kept?.openedOn === openedOn ? kept : null;
  const [title, setTitle] = useState(kept?.title ?? "");
  const [kind, setKind] = useState<CreateNodeKind>(keptHere?.kind ?? defaultKind);
  const [chosenParent, setParent] = useState(keptHere?.parent ?? defaultParent);
  const [parentQuery, setParentQuery] = useState<string | null>(null);
  const [description, setDescription] = useState(kept?.description ?? "");
  const [secondaryName, setSecondaryName] = useState(kept?.secondaryName ?? "");
  const [creating, setCreating] = useState(false);
  // Escape, another screen and another folder all take the card away, so its words wait for its return.
  useEffect(() => {
    const typed = [title, description, secondaryName].some((text) => text.trim() !== "");
    writeArrivalMemory<CreateNodeDraft | null>(draftKey, typed ? { title, description, secondaryName, kind, parent: chosenParent, openedOn } : null, typed);
  }, [draftKey, title, description, secondaryName, kind, chosenParent, openedOn]);
  // What had the keyboard before the name field took it. A menu's row is gone by then, and the map takes focus.
  const [opener] = useState(() => document.activeElement);
  const close = () => {
    if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    onClose();
  };

  const primaryEmpty = title.trim().length === 0;
  const secondaryOnly = primaryEmpty && secondaryName.trim().length > 0;
  const canCreate = !primaryEmpty && !creating;
  const hasParent = KINDS_WITH_PARENT.has(kind);
  // Only an element goes in a capability; another kind goes in that capability's domain.
  const parentOptions = useMemo(
    () => (kind === "element" ? places : places.filter((place) => place.kind === "domain")),
    [kind, places],
  );
  const chosenPlace = places.find((place) => place.value === chosenParent);
  const parent = chosenPlace && !parentOptions.includes(chosenPlace) ? (chosenPlace.domain ?? "") : chosenParent;
  const parentLabel = parentOptions.find((option) => option.value === parent)?.label ?? parent;
  const similarNow = useSimilarConcept(title, kind);
  // The new concept is on disk before the card leaves, and would be warned about as its own twin.
  const [similarAtCreate, setSimilarAtCreate] = useState<KnowledgeGraphNode | null>(null);
  const similar = creating ? similarAtCreate : similarNow;
  const parentMatches = useMemo(() => {
    if (parentQuery === null) return [];
    const needle = parentQuery.trim().toLowerCase();
    return parentOptions.filter((option) => !needle || option.label.toLowerCase().includes(needle));
  }, [parentOptions, parentQuery]);

  const submit = async (keepOpen: boolean) => {
    if (!canCreate) return;
    setCreating(true);
    setSimilarAtCreate(similarNow);
    try {
      const created = await onCreate(
        {
          title: title.trim(),
          kind,
          domain: hasParent && parent ? parent : undefined,
          localeLabels: {
            [primaryLocale]: title.trim(),
            ...(secondaryName.trim() ? { [secondaryLocale]: secondaryName.trim() } : {}),
          },
          description: description.trim() || undefined,
        },
        { keepOpen },
      );
      if (created) writeArrivalMemory(draftKey, null);
      if (created && keepOpen) {
        setTitle("");
        setDescription("");
        setSecondaryName("");
        titleRef.current?.focus();
      }
    } finally {
      setCreating(false);
    }
  };

  const openParentList = () => {
    setParentQuery((current) => current ?? "");
  };
  const chooseParent = (value: string) => {
    setParent(value);
    setParentQuery(null);
  };

  useEscapeLayer({
    open: true,
    onEscape: () => {
      if (parentQuery !== null) setParentQuery(null);
      else close();
    },
    within: [formRef],
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || isImeComposing(event)) return;
    const target = event.target as HTMLElement;
    if (target.tagName !== "INPUT") return;
    event.preventDefault();
    // The list also stands open with nothing typed, where Enter still creates.
    if (parentQuery?.trim() && target.dataset.testid === "create-node-parent") {
      chooseParent(parentMatches[0]?.value ?? parent);
      return;
    }
    void submit(event.metaKey || event.ctrlKey);
  };

  return (
    <section
      ref={mergeRefs(formRef, rootRef)}
      aria-labelledby={headingId}
      data-testid="create-node-form"
      data-surface-role="beside-map-composer"
      data-create-kind={kind}
      onKeyDown={handleKeyDown}
      className="flex max-h-[var(--map-panel-max-height)] w-full flex-col overflow-hidden rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] shadow-[var(--map-panel-shadow)]"
    >
      <header className="flex shrink-0 items-center gap-2 px-[var(--map-panel-pad)] pb-2 pt-3">
        <h2
          id={headingId}
          className="min-w-0 flex-1 text-title font-[var(--font-weight-strong)] leading-title text-[color:var(--map-panel-text-primary)]"
        >
          {t("heading")}
        </h2>
        <CloseButton label={t("cancel")} onClick={close} data-testid="create-node-cancel" />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-[var(--map-panel-pad)] pb-4">
        <div className="flex flex-col gap-1.5">
          <Input
            ref={titleRef}
            label={t("primaryNamePlaceholder")}
            className="w-full"
            value={title}
            autoFocus
            autoComplete="off"
            disabled={creating}
            onChange={(event) => setTitle(event.target.value)}
            error={secondaryOnly ? t("primaryLocaleRequired") : undefined}
            data-testid="create-node-title"
          />
          {similar ? (
            <SimilarNodeWarning
              message={t("similarExists", { name: similar.display ?? similar.title })}
              openLabel={t("openSimilar")}
              createAnywayLabel={t("createAnyway")}
              onOpen={() => onOpenExisting(similar.id)}
              onCreateAnyway={() => void submit(false)}
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <span id={kindId} className={fieldLabel()}>
            {t("kind")}
          </span>
          <SegmentedControl
            labelledBy={kindId}
            variant="chips"
            size="md"
            fill
            value={kind}
            onChange={setKind}
            testId="create-node-kind"
            className="grid grid-cols-2 [&>button]:justify-start"
            options={KINDS.map((value) => ({
              value,
              testId: `create-node-kind-${value}`,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <OntologyMapKindGlyph kind={value} size={11} />
                  {t(KIND_LABEL_KEY[value])}
                </span>
              ),
            }))}
          />
          <p data-testid="create-node-kind-meaning" className="min-h-[2lh] text-label leading-prose text-[color:var(--map-panel-text-tertiary)]">
            {t(KIND_MEANING_KEY[kind])}
          </p>
        </div>
        {hasParent && parentOptions.length > 0 ? (
          <div
            className="flex flex-col gap-1"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setParentQuery(null);
            }}
          >
            <Input
              label={t("parentLabel")}
              className="w-full"
              value={parentQuery ?? parentLabel}
              placeholder={parentLabel || t(kind === "element" ? "placeChoose" : "domainChoose", { count: parentOptions.length })}
              autoComplete="off"
              role="combobox"
              aria-expanded={parentQuery !== null}
              aria-autocomplete="list"
              disabled={creating}
              onFocus={openParentList}
              // A choice leaves the field focused, so the next press opens the list again.
              onClick={openParentList}
              onChange={(event) => setParentQuery(event.target.value)}
              data-testid="create-node-parent"
            />
            {parentQuery !== null ? (
              // WebKit does not focus a pressed button, so the field's blur would close this list before the click lands.
              <ul role="listbox" aria-label={t("parentLabel")} data-testid="create-node-parent-matches" className="flex flex-col gap-px" onMouseDown={(event) => event.preventDefault()}>
                <li role="presentation">
                  <RowButton role="option" aria-selected={parent === ""} size="sm" onClick={() => chooseParent("")}>
                    <span className="text-[color:var(--map-panel-text-tertiary)]">{t("domainNone")}</span>
                  </RowButton>
                </li>
                {parentMatches.slice(0, PARENT_MATCHES_SHOWN).map((option) => (
                  <li key={option.value} role="presentation">
                    <RowButton
                      role="option"
                      aria-selected={parent === option.value}
                      size="sm"
                      onClick={() => chooseParent(option.value)}
                      data-testid="create-node-parent-option"
                    >
                      <OntologyMapKindGlyph kind={option.kind} size={11} />
                      <span className="min-w-0 truncate">{option.label}</span>
                    </RowButton>
                  </li>
                ))}
                {parentMatches.length === 0 ? (
                  <li className="px-2 py-1 text-label text-[color:var(--map-panel-text-quaternary)]">{t(kind === "element" ? "placeNoMatch" : "parentNoMatch")}</li>
                ) : null}
                {parentMatches.length > PARENT_MATCHES_SHOWN ? (
                  <li data-testid="create-node-parent-more" className="px-2 py-1 text-label text-[color:var(--map-panel-text-tertiary)]">
                    {t("placeMore", { count: parentMatches.length - PARENT_MATCHES_SHOWN })}
                  </li>
                ) : null}
              </ul>
            ) : null}
          </div>
        ) : null}
        <Input
          label={t("descriptionLabel")}
          className="w-full"
          value={description}
          autoComplete="off"
          disabled={creating}
          onChange={(event) => setDescription(event.target.value)}
          data-testid="create-node-description"
        />
        <Input
          label={t("secondaryNamePlaceholder")}
          className="w-full"
          value={secondaryName}
          autoComplete="off"
          disabled={creating}
          onChange={(event) => setSecondaryName(event.target.value)}
          data-testid="create-node-title-secondary"
        />
      </div>
      <footer className="flex shrink-0 items-center gap-3 border-t border-[color:var(--map-panel-divider)] px-[var(--map-panel-pad)] py-3">
        <p className="min-w-0 flex-1 text-label leading-label text-[color:var(--map-panel-text-quaternary)]">{t("keysHint", { key: commandKey() })}</p>
        <Button variant="primary" busy={creating} busyLabel={tBusy("starterBusy")} disabled={primaryEmpty} onClick={() => void submit(false)} data-testid="create-node-submit">
          {t("create")}
        </Button>
      </footer>
    </section>
  );
}
