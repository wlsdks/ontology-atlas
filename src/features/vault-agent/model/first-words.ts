import {
  resolveNodeAgentTarget,
  resolveNodeDocument,
  type ConceptGaps,
  type KnowledgeGraphNode,
} from '@/entities/knowledge-graph';
import type { HOME_ASK_INTENTS } from '@/shared/lib/navigation/screen-searches';
import { compareText } from '@/shared/lib/locale-text/text-order';

/**
 * Opening lines drawn from the folder's real state. Pure and model-free: a chip is built before
 * consent, so a call would be an unconsented transfer (`tests/contract/agent-chat/agent-first-words-local.contract.test.ts`).
 * A chip is a prefill, and one generator feeds every entrance.
 */

type FirstWordsSlot = 'screen' | 'queue' | 'standing';

/** What the sentence means, kept apart from the locale; only this travels through a URL. */
export type FirstWordsIntent =
  | { kind: 'missing-definition'; ref: string; title: string }
  | { kind: 'missing-domain'; ref: string; title: string }
  | { kind: 'missing-relations'; ref: string; title: string }
  | { kind: 'impact'; ref: string; title: string }
  | { kind: 'code-changed' | 'code-gone'; ref: string; title: string; path: string }
  | { kind: 'map-review' }
  | { kind: 'documents-only'; count: number }
  | { kind: 'code-only' }
  | { kind: 'empty-vault' };

/** Intent names that can travel through a URL (the map's `?ask=`) — only those naming a single node. */
export type FirstWordsNodeIntentKind = Exclude<(typeof HOME_ASK_INTENTS)[number], 'business-flow'>;

export interface FirstWordsChip {
  id: string;
  slot: FirstWordsSlot;
  intent: FirstWordsIntent;
  text: string;
}

export interface FirstWordsLabels {
  missingDefinition: (title: string) => string;
  missingDomain: (title: string) => string;
  missingRelations: (title: string) => string;
  impact: (title: string) => string;
  codeChanged: (title: string, path: string) => string;
  codeGone: (title: string, path: string) => string;
  mapReview: string;
  documentsOnly: (count: number) => string;
  codeOnly: string;
  emptyVault: string;
}

export function sentenceForIntent(
  intent: FirstWordsIntent,
  labels: FirstWordsLabels,
): string {
  switch (intent.kind) {
    case 'missing-definition':
      return labels.missingDefinition(intent.title);
    case 'missing-domain':
      return labels.missingDomain(intent.title);
    case 'missing-relations':
      return labels.missingRelations(intent.title);
    case 'impact':
      return labels.impact(intent.title);
    case 'code-changed':
      return labels.codeChanged(intent.title, intent.path);
    case 'code-gone':
      return labels.codeGone(intent.title, intent.path);
    case 'documents-only':
      return labels.documentsOnly(intent.count);
    case 'code-only':
      return labels.codeOnly;
    case 'empty-vault':
      return labels.emptyVault;
    case 'map-review':
    default:
      return labels.mapReview;
  }
}

export type FirstWordsNode = Pick<
  KnowledgeGraphNode,
  'id' | 'kind' | 'title' | 'evidenceIds' | 'hasOwnDocument' | 'agentSlug' | 'ref'
> & { display?: string | null };

/** A file a concept's document cites that changed, or left its path, after the document was written. */
export interface MovedEvidence {
  path: string;
  gone: boolean;
}

/** Meaning first, then membership, since membership depends on meaning. */
function gapsOf(slug: string, gaps: ConceptGaps): Array<'missing-definition' | 'missing-domain'> {
  return [
    ...(gaps.definition.has(slug) ? ['missing-definition' as const] : []),
    ...(gaps.domain.has(slug) ? ['missing-domain' as const] : []),
  ];
}

/**
 * The screen slot's sentence, shared with node detail's "ask the agent"; null for a derived concept
 * without a document. `moved` is what the screen already says about the concept's code, so the
 * question is about that file; a concept with no definition yet has no claim to recheck.
 */
export function screenIntentFor(
  node: FirstWordsNode | null | undefined,
  conceptGaps: ConceptGaps,
  moved: MovedEvidence | null = null,
): FirstWordsIntent | null {
  if (!node) return null;
  const { ownSlug } = resolveNodeDocument(node);
  if (!ownSlug) return null;
  if (!conceptGaps.documents.has(ownSlug)) return null;
  const ref = resolveNodeAgentTarget(node).ref ?? ownSlug;
  const gaps = gapsOf(ownSlug, conceptGaps);
  const title = node.display ?? node.title;
  if (moved && gaps[0] !== 'missing-definition') {
    return { kind: moved.gone ? 'code-gone' : 'code-changed', ref, title, path: moved.path };
  }
  return { kind: gaps[0] ?? 'missing-relations', ref, title };
}

export interface BuildFirstWordsInput {
  nodes: readonly FirstWordsNode[];
  /** What `useVaultConceptGaps` reads of the open folder. */
  conceptGaps: ConceptGaps;
  /** The handoff name from `resolveNodeAgentTarget`, the same one screen-context injection uses. */
  focusedRef: string | null;
  /** The documents of a folder of plain notes (`plainDocumentCount`); 0 for any other folder. */
  documentCount: number;
  /** The folder is a project's code, or the map of one (`mapsCode`). */
  hasCode: boolean;
}

const FIRST_WORDS_MAX_CHIPS = 3;

/** Candidates in fixed slot priority; a slot that cannot be filled is not created. */
export function buildFirstWords(
  input: BuildFirstWordsInput,
  labels: FirstWordsLabels,
): FirstWordsChip[] {
  const concepts = collectConcepts(input.nodes, input.conceptGaps);

  // Beside code, a README or two is not what the map is made from.
  if (concepts.length === 0 && input.hasCode) return [chipFor('standing', { kind: 'code-only' }, labels)];

  // Notes without a concept are something to read, so the line never calls that folder empty.
  if (concepts.length === 0 && input.documentCount > 0) {
    return [chipFor('standing', { kind: 'documents-only', count: input.documentCount }, labels)];
  }

  // An empty folder gets one chip that names no concept.
  if (concepts.length === 0) {
    return [
      {
        id: 'first-words:empty-vault',
        slot: 'standing',
        intent: { kind: 'empty-vault' },
        text: labels.emptyVault,
      },
    ];
  }

  const chips: FirstWordsChip[] = [];

  const focused = input.focusedRef
    ? concepts.find((concept) => concept.ref === input.focusedRef)
    : undefined;
  // With a concept on screen every question but the standing one is about it, its blank first.
  if (focused) {
    const impact: FirstWordsIntent = { kind: 'impact', ref: focused.ref, title: focused.title };
    const own = intentFor(focused);
    const asked = focused.gaps.length > 0 ? [own, impact] : [impact, own];
    chips.push(...asked.map((intent) => chipFor('screen', intent, labels)));
  }

  const queued = focused ? undefined : concepts.find((concept) => concept.gaps.length > 0);
  if (queued) {
    chips.push(chipFor('queue', intentFor(queued), labels));
  }

  // ③ The standing slot — the floor that gives even a defect-free folder an opening line.
  chips.push({
    id: 'first-words:map-review',
    slot: 'standing',
    intent: { kind: 'map-review' },
    text: labels.mapReview,
  });

  return chips.slice(0, FIRST_WORDS_MAX_CHIPS);
}

export function nodeIntent(
  node: FirstWordsNode | null | undefined,
  kind: FirstWordsNodeIntentKind,
): FirstWordsIntent | null {
  if (!node) return null;
  const ref = resolveNodeAgentTarget(node).ref;
  if (!ref) return null;
  return { kind, ref, title: node.display ?? node.title };
}

interface ConceptFact {
  ref: string;
  title: string;
  gaps: ReturnType<typeof gapsOf>;
}

function collectConcepts(
  nodes: readonly FirstWordsNode[],
  conceptGaps: ConceptGaps,
): ConceptFact[] {
  const concepts: ConceptFact[] = [];
  for (const node of nodes) {
    const { ownSlug } = resolveNodeDocument(node);
    if (!ownSlug) continue;
    if (!conceptGaps.documents.has(ownSlug)) continue;
    const ref = resolveNodeAgentTarget(node).ref ?? ownSlug;
    concepts.push({
      ref,
      title: node.display ?? node.title,
      gaps: gapsOf(ownSlug, conceptGaps),
    });
  }
  // By name, so the same folder always gives the same chip order.
  concepts.sort((a, b) => compareText(a.title, b.title));
  return concepts;
}

/** Names a blank if there is one; otherwise a question, which is never false. */
function intentFor(concept: ConceptFact): FirstWordsIntent {
  const kind = concept.gaps[0] ?? 'missing-relations';
  return { kind, ref: concept.ref, title: concept.title };
}

function chipFor(
  slot: FirstWordsSlot,
  intent: FirstWordsIntent,
  labels: FirstWordsLabels,
): FirstWordsChip {
  const target = 'ref' in intent ? intent.ref : intent.kind;
  return {
    id: `first-words:${slot}:${intent.kind}:${target}`,
    slot,
    intent,
    text: sentenceForIntent(intent, labels),
  };
}
