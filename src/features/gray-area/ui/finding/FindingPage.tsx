import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { Link } from '@/shared/ui/routing/link';

import { changesBehind, isChangeUnread, shownChange, withheldFiles } from '../../model/investigation';
import { dependenciesOf, dependentsOf, type GrayAreaCandidate } from '../../model/candidates';
import { CODE, daysBetween, DocumentText, NOTE, PathText, PRIMARY, SECONDARY, Section, TEXT_ACT, useDays, WELL } from '../panel-parts';
import { ChangedCode } from './ChangedCode';

/** Text long enough to be read whole at a glance; the rest is behind a press. */
const DEPENDENTS_FIRST = 1;

interface Props {
  snapshot: GrayAreaSnapshot;
  row: GrayAreaCandidate;
  nameOf: (slug: string) => string;
  onShowOnMap: () => void;
  /** Reads the changed lines of a document's code, once. */
  onReadChange: (slug: string) => void;
}

/** The code as the check read it, for a file whose change cannot be shown. */
function Excerpt({ snapshot, path }: { snapshot: GrayAreaSnapshot; path: string }) {
  const t = useTranslations('grayArea');
  if (withheldFiles(snapshot).has(path)) return <p className={NOTE}><PathText path={path} /></p>;
  const read = snapshot.witnesses.find((file) => file.path === path && file.status === 'read');
  if (!read?.actualRange) return <p className={NOTE}><PathText path={path} /></p>;
  const { startLine, endLine } = read.actualRange;
  return (
    <div className="space-y-1.5">
      <div className={NOTE}>
        <p><PathText path={path} className="text-[color:var(--map-panel-text-secondary)]" /></p>
        <p>{t('codeNow', { from: startLine, to: endLine })}</p>
      </div>
      <pre data-testid="gray-area-source-excerpt" tabIndex={0} className={cn(CODE, WELL, 'atlas-scroll-quiet max-h-64 overflow-y-auto whitespace-pre-wrap p-2 text-[color:var(--map-panel-text-secondary)] [overflow-wrap:anywhere]')}>{read.text}</pre>
    </div>
  );
}

function Changed({ snapshot, row }: Pick<Props, 'snapshot' | 'row'>) {
  const t = useTranslations('grayArea');
  const drift = snapshot.drift.find((item) => item.slug === row.slug);
  const unread = drift !== undefined && drift.change === undefined;
  if (!drift) return null;
  const change = shownChange(drift);
  return (
    <Section label={t('codeAt', { days: daysBetween(drift.documentChangedAt, drift.sourceChangedAt) })}>
      <div>
        {drift.subject ? <p className={cn(PRIMARY, 'mb-0.5 [overflow-wrap:anywhere]')}>{drift.subject}</p> : null}
        {!unread && !change ? (
          <div className="space-y-1.5"><p className={NOTE}>{t(drift.change?.kind === 'no-lines' ? 'codeNone' : 'codeWithheld')}</p><Excerpt snapshot={snapshot} path={drift.path} /></div>
        ) : <>
          <p className={cn(NOTE, 'mb-2')}><PathText path={drift.path} className="text-[color:var(--map-panel-text-secondary)]" /></p>
          {change ? <ChangedCode change={change} /> : <p role="status" className={NOTE}>{t('codeReading')}</p>}
        </>}
      </div>
    </Section>
  );
}

/** What else rests on this document: its name, and the sentence that says why. */
function Dependents({ snapshot, slug, nameOf }: { snapshot: GrayAreaSnapshot; slug: string; nameOf: Props['nameOf'] }) {
  const t = useTranslations('grayArea');
  const [all, setAll] = useState(false);
  const rows = useMemo(() => dependentsOf(snapshot, slug), [snapshot, slug]);
  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, DEPENDENTS_FIRST);
  return (
    <Section label={t('leans')}>
      <div className="space-y-3">
        {shown.map((item) => (
          <div key={item.slug}>
            <Link {...docsVaultAddress({ slug: item.slug })} className={cn(TEXT_ACT, 'min-h-0 whitespace-normal text-body leading-body')}>{nameOf(item.slug)}</Link>
            {item.reason ? <DocumentText text={item.reason} className={cn(SECONDARY, 'mt-1')} /> : null}
          </div>
        ))}
        {rows.length > shown.length ? <button type="button" className={TEXT_ACT} onClick={() => setAll(true)}>{t('moreDocs', { count: rows.length - shown.length })}</button> : null}
      </div>
    </Section>
  );
}

export function FindingPage({ snapshot, row, nameOf, onShowOnMap, onReadChange }: Props) {
  const t = useTranslations('grayArea');
  const locale = useLocale();
  const { day } = useDays();
  const unread = isChangeUnread(snapshot, row);
  useEffect(() => {
    if (unread) for (const { slug, change } of changesBehind(snapshot, row)) if (change === undefined) onReadChange(slug);
  }, [onReadChange, row, snapshot, unread]);
  const onMap = <button type="button" className={cn(TEXT_ACT, 'min-h-0')} onClick={onShowOnMap}>{t('onMap')}</button>;
  const node = snapshot.nodes.find((item) => item.slug === row.slug);
  if (row.kind === 'missing-link' && row.relatedSlug) {
    const from = nameOf(row.slug);
    const to = nameOf(row.relatedSlug);
    const named = dependenciesOf(snapshot, row.slug);
    return <>
      <Section label={t('linkAt')} side={onMap}>
        <p className={cn(PRIMARY, 'break-keep')}>{t('linkWhat', { from, to })}</p>
        <p className={cn(NOTE, 'flex flex-col')}>{row.sourcePaths.map((path) => <PathText key={path} path={path} className="text-[color:var(--map-panel-text-secondary)]" />)}</p>
      </Section>
      <Section label={t('docHas')}>
        <p className={cn(SECONDARY, 'break-keep')}>{named.length > 0 ? named.map(nameOf).join(', ') : `${t('noneNamed')}. ${t('linkMaybe')}`}</p>
      </Section>
    </>;
  }
  if (row.kind === 'recorded-gap') {
    return <>
      <Section label={t('rowGap')} side={onMap}><DocumentText text={row.statement} className={PRIMARY} /></Section>
      {row.sourcePaths.length > 0 ? (
        <Section label={t('gapCode')}>{unread
          ? <p role="status" className={NOTE}>{t('codeReading')}</p>
          : <div className="space-y-3">{row.sourcePaths.map((path) => <Excerpt key={path} snapshot={snapshot} path={path} />)}</div>}</Section>
      ) : null}
    </>;
  }
  const drift = snapshot.drift.find((item) => item.slug === row.slug);
  return <>
    <Section label={drift ? t('docAt', { date: day(drift.documentChangedAt) }) : null} side={onMap}>
      {node?.definition ? <DocumentText text={node.definition} className={PRIMARY} /> : <p className={SECONDARY}>{t('noDefinition', { name: `${nameOf(row.slug)}${locale === 'ko' ? josa(nameOf(row.slug), 'topic') : ''}` })}</p>}
    </Section>
    <Changed snapshot={snapshot} row={row} />
    <Dependents snapshot={snapshot} slug={row.slug} nameOf={nameOf} />
  </>;
}
