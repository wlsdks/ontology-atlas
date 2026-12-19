import {
  topologyMeaningCreateAddress,
  topologyMeaningEditorNodeAddress,
  ONTOLOGY_DEEPLINK_ASK_KEY,
  translateOntologyDeeplinkToTopologyParam,
} from '@/entities/knowledge-graph';
import { addressSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

/** A query as the router reads it; the retired addresses take whatever keys old links carried. */
export type RetiredAddressSearch = Record<string, unknown>;

/** The first text of a key, a repeated key included. */
function text(search: RetiredAddressSearch, key: string): string | undefined {
  const value = search[key];
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : undefined;
}

/** Every pair of the query in arrival order, a repeated key once per value. */
function pairsOf(search: RetiredAddressSearch): [string, string][] {
  return Object.entries(search).flatMap(([key, value]): [string, string][] =>
    typeof value === 'string'
      ? [[key, value]]
      : Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string').map((item): [string, string] => [key, item])
        : [],
  );
}

/** A query built in arrival order, a repeated key as a list, as the router's own parser reads one. */
function queryOf(pairs: Iterable<[string, string]>): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of pairs) {
    const earlier = query[key];
    query[key] = earlier === undefined ? value : [...(Array.isArray(earlier) ? earlier : [earlier]), value];
  }
  return query;
}

/**
 * Keeps every `/ontology/?node=X` link (`ontologyNodeAddress`) resolving by translating it to the
 * /topology form. An unknown node is diagnosed only by the map, the one "not found" surface.
 */
export function ontologyTarget(search: RetiredAddressSearch): AppAddress {
  const query: Record<string, string> = { index: 'expanded' };
  const node = text(search, 'node');
  if (node) query.p = translateOntologyDeeplinkToTopologyParam(node);
  // Only the request kind, never a message sent on the person's behalf; the map validates it.
  const ask = text(search, ONTOLOGY_DEEPLINK_ASK_KEY);
  if (ask) query[ONTOLOGY_DEEPLINK_ASK_KEY] = ask;
  return { to: '/$locale/topology/', search: query };
}

export function ontologyEditTarget(search: RetiredAddressSearch): AppAddress {
  if (text(search, 'mode') === 'create' || text(search, 'workbench') === 'create') {
    return topologyMeaningCreateAddress();
  }
  const node = text(search, 'node') ?? text(search, 'p');
  if (!node) return { to: '/$locale/topology/' };
  const base = topologyMeaningEditorNodeAddress(node);
  const edit = text(search, 'edit');
  return edit ? { ...base, search: { ...addressSearch(base), edit } } : base;
}

const ANALYSIS_REVIEW_PREFIX = 'analysis:';

function namedConcept(search: RetiredAddressSearch): string | null {
  const review = text(search, 'review');
  const raw = review?.startsWith(ANALYSIS_REVIEW_PREFIX) ? review.slice(ANALYSIS_REVIEW_PREFIX.length) : text(search, 'node');
  const canonical = raw ? translateOntologyDeeplinkToTopologyParam(raw) : '';
  return canonical || null;
}

export function insightsTarget(search: RetiredAddressSearch): AppAddress {
  const tab = text(search, 'tab');
  if (tab === 'harness') {
    const query = queryOf(pairsOf(search).filter(([key]) => key !== 'tab' && key !== 'view'));
    return { to: '/$locale/architecture/', search: { ...query, view: 'overview' } };
  }
  if (tab === 'library') return { to: '/$locale/library/', search: { tab: 'wiki' } };
  const concept = namedConcept(search);
  if (concept) return { to: '/$locale/topology/', search: { p: concept } };
  return { to: '/$locale/topology/' };
}

/**
 * Other parameters travel unchanged, or the app's public deep link (`ontology-atlas://mcp?install=…`)
 * no longer reaches the connectors dialog.
 */
export function mcpTarget(search: RetiredAddressSearch): AppAddress {
  const section = text(search, 'tab');
  const query = queryOf([
    ['tab', 'mcp'],
    ...(section && section !== 'share' ? [['mcp', section] as [string, string]] : []),
    ...pairsOf(search).filter(([key]) => key !== 'tab' && key !== 'mcp'),
  ]);
  return { to: '/$locale/agents/', search: query };
}

/** Unknowns became Review's Unverified tab; every other parameter of an old link travels with it. */
export function unknownsTarget(search: RetiredAddressSearch): AppAddress {
  const query = queryOf([...pairsOf(search).filter(([key]) => key !== 'view'), ['view', 'unverified']]);
  return { to: '/$locale/changes/', search: query };
}
