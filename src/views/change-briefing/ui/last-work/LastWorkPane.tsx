import { useLocale, useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { resolveNodeDocument, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { topologyFocusAddress } from '@/entities/project';
import { useLocalVaultState } from '@/entities/vault-session';
import { pathName } from '@/shared/lib/path-name';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import type { ConceptMark } from '../../model/concept-mark';
import type { WorkFile } from '../../model/last-work';
import { rowKey } from '../../model/recheck-triage';
import { domainTitles } from '../../model/use-change-digest';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { useMarkReason } from '../mark-reason';
import { listedRows, usePlaceOf } from '../recheck/listed-rows';
import { RecheckDetailPane } from '../recheck/RecheckDetailPane';
import { DoneLine } from '../recheck/TriageTiers';

/** Concepts of one file the pane tells of; the rest are counted. */
const CONCEPTS_TOLD = 3;
const OPENS = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'justify-center border-[color:var(--color-border-soft)] text-[color:var(--color-text-primary)]' });

/** What the map says of the chosen file: each concept it touches and why, that none does, or that it was not looked for. */
export function LastWorkPane({ file, notLookedAt, nameOf, nodes, board }: { notLookedAt: boolean; nameOf: (concept: string) => string; file: WorkFile; nodes: ReadonlyMap<string, KnowledgeGraphNode>; board: RecheckBoard }) {
  const t = useTranslations('changeBriefing.lastWork');
  const { name } = pathName(file.path);
  const listed = new Intl.ListFormat(useLocale(), { type: 'conjunction' });
  const told = file.concepts.slice(0, CONCEPTS_TOLD);
  return <aside aria-label={t('paneLabel', { file: name })} data-testid="last-work-pane"
    className="sticky top-[calc(var(--app-title-bar-height)+var(--page-toolbar-height)+1rem)] divide-y divide-[color:var(--color-border-soft)] rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)]">
    {told.length === 0 ? <div className="p-[var(--card-pad)]">
      <h3 className="font-mono text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{name}</h3>
      <p className="mt-1 font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{file.path}</p>
      <p className="mt-4 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{file.namedBy.length > 0 ? t('namedInText', { count: file.namedBy.length, names: listed.format(file.namedBy.map(nameOf)) }) : t(notLookedAt ? 'notLookedAtNote' : 'noConcept')}</p>
    </div> : told.map((mark) => <ConceptPart key={mark.id} mark={mark} node={nodes.get(mark.id)} board={board} />)}
    {file.concepts.length > told.length ? <p className="p-[var(--card-pad)] text-label text-[color:var(--color-text-tertiary)]">{t('moreConcepts', { count: file.concepts.length - told.length })}</p> : null}
  </aside>;
}

function ConceptPart({ mark: { id, reason }, node, board }: { mark: ConceptMark; node: KnowledgeGraphNode | undefined; board: RecheckBoard }) {
  const placeOf = usePlaceOf();
  const why = useMarkReason().sentence(reason);
  const listed = listedRows(board.triage).find((entry) => entry.key === id);
  const presses = Object.entries(board.presses).filter(([, press]) => press.listed.some((row) => rowKey(row) === id));
  return <div>
    {why ? <p data-testid="mark-reason" className="px-[var(--card-pad)] pt-[var(--card-pad)] text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere] [word-break:keep-all]">{why}</p> : null}
    {listed ? <RecheckDetailPane row={listed.row} place={placeOf(listed)} board={board} isBesideWork /> : node ? <ConceptOnMap node={node} /> : <p className="p-[var(--card-pad)] font-mono text-label">{id}</p>}
    {presses.map(([press, made]) => <DoneLine key={press} id={press} press={made} board={board} title={made.names.length > 1 ? made.names.join(', ') : ''} meta="" />)}
  </div>;
}

/** A concept the list below does not hold: nothing to settle, so its words and its places. */
function ConceptOnMap({ node }: { node: KnowledgeGraphNode }) {
  const recheck = useTranslations('changeBriefing.recheck');
  const reach = useTranslations('changeDigest.reach');
  const locale = useLocale();
  const { manifest } = useLocalVaultState('manifest');
  const concept = node.display ?? node.title;
  const slug = resolveNodeDocument(node).ownSlug;
  const area = slug === null ? undefined : domainTitles(new Map([[slug, concept]]), manifest?.docs ?? [], locale).get(slug);
  return <div data-testid="last-work-concept" className="p-[var(--card-pad)]">
    {area ? <p className="text-label text-[color:var(--color-text-tertiary)]">{area}</p> : null}
    <h3 className="mt-0.5 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{concept}</h3>
    {node.summary ? <>
      <p className="mt-4 mb-1.5 text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">{recheck('documentSays')}</p>
      <p className="line-clamp-5 text-label leading-body text-[color:var(--color-text-secondary)]">{node.summary}</p>
    </> : null}
    <div className="mt-4 grid grid-cols-2 gap-2">
      {slug !== null ? <Link {...docsVaultAddress({ slug, via: OPENED_FROM_REVIEW })} aria-label={reach('openDocumentLabel', { concept })} className={OPENS}>{reach('openDocument')}</Link> : null}
      <Link {...topologyFocusAddress(node.id)} aria-label={reach('showOnMapLabel', { concept })} className={OPENS}>{reach('showOnMap')}</Link>
    </div>
  </div>;
}
