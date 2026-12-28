import { useLocale, useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { resolveNodeDocument, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { topologyFocusAddress } from '@/entities/project';
import { useLocalVaultState } from '@/entities/vault-session';
import { pathName } from '@/shared/lib/path-name';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import type { WorkFile } from '../../model/last-work';
import { domainTitles } from '../../model/use-change-digest';
import { Button } from '@/shared/ui';

/** Concepts of one file the pane tells of; the rest are counted. */
const CONCEPTS_TOLD = 3;
const OPENS = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'justify-center border-[color:var(--color-border-soft)] text-[color:var(--color-text-primary)]' });

/** What the map says of the chosen file: each concept that cites it, that none does and what is only close to it, or that it was not looked for. */
export function LastWorkPane({ file, notLookedAt, nameOf, nodes, asked, onReview }: {
  file: WorkFile;
  notLookedAt: boolean;
  nameOf: (concept: string) => string;
  nodes: ReadonlyMap<string, KnowledgeGraphNode>;
  /** The concepts To review asks about. */
  asked: ReadonlySet<string>;
  onReview: (id: string) => void;
}) {
  const t = useTranslations('changeBriefing.lastWork');
  const { name } = pathName(file.path);
  const listed = new Intl.ListFormat(useLocale(), { type: 'conjunction' });
  const { hint } = file;
  const uncited = hint?.kind === 'text' ? t('namedInText', { count: hint.concepts.length, names: listed.format(hint.concepts.map(nameOf)) })
    : hint ? hint.folder ? t('near', { name: nameOf(hint.concept), folder: hint.folder }) : t('nearTop', { name: nameOf(hint.concept) })
      : t(notLookedAt ? 'notLookedAtNote' : 'noConcept');
  const told = file.concepts.slice(0, CONCEPTS_TOLD);
  return <aside aria-label={t('paneLabel', { file: name })} data-testid="last-work-pane"
    className="sticky top-[calc(var(--app-title-bar-height)+var(--page-header-below,0px)+1rem)] divide-y divide-[color:var(--color-border-soft)] rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)]">
    {told.length === 0 ? <div className="p-[var(--card-pad)]">
      <h3 className="font-mono text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{name}</h3>
      <p className="mt-1 font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{file.path}</p>
      <p className="mt-4 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{uncited}</p>
    </div> : told.map((id) => <ConceptPart key={id} id={id} node={nodes.get(id)} onReview={asked.has(id) ? () => onReview(id) : null} />)}
    {file.concepts.length > told.length ? <p className="p-[var(--card-pad)] text-label text-[color:var(--color-text-tertiary)]">{t('moreConcepts', { count: file.concepts.length - told.length })}</p> : null}
  </aside>;
}

function ConceptPart({ id, node, onReview }: { id: string; node: KnowledgeGraphNode | undefined; onReview: (() => void) | null }) {
  return node ? <ConceptOnMap node={node} onReview={onReview} /> : <p className="p-[var(--card-pad)] font-mono text-label">{id}</p>;
}

/** What the concept says and where it stands; `onReview` leads to the question about it, where one is waiting. */
function ConceptOnMap({ node, onReview }: { node: KnowledgeGraphNode; onReview: (() => void) | null }) {
  const recheck = useTranslations('changeBriefing.recheck');
  const reach = useTranslations('changeDigest.reach');
  const locale = useLocale();
  const t = useTranslations('changeBriefing.lastWork');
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
    {onReview ? <Button variant="primary" size="md" data-testid="last-work-review" className="mt-2 w-full" onClick={onReview}>{t('review')}</Button> : null}
  </div>;
}
