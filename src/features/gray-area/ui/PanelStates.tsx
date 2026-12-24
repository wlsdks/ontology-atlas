import { useEffect, useRef, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { NEWER_GRANTS } from '@/shared/lib/vault-folder/newer-grants';
import { Button } from '@/shared/ui';

import type { GrayAreaCheck, GrayAreaSelection } from '../model/check/use-gray-area-check';
import { checkFailure, endsByChoosing, endsByConnecting, type CheckFailure } from '../model/check-failure';
import { LeftOutDocuments } from './LeftOutDocuments';
import { checkingLabel, DatesNote, NOTE, PathText, PRIMARY, SECONDARY } from './panel-parts';

/** More names than this read as a list, not as what was chosen. */
const NAMES_SHOWN = 2;

/** One sentence that matters, one beside it, one thing to press. */
function State({ testId, failure, lead, note, children }: { testId: string; failure?: string; lead: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div data-testid={testId} data-failure={failure} className="space-y-4 p-4">
      <div className="space-y-2">
        <div role="status" className={cn(PRIMARY, 'break-words break-keep')}>{lead}</div>
        {note ? <p className={cn(SECONDARY, 'break-words break-keep')}>{note}</p> : null}
      </div>
      {children}
    </div>
  );
}

function ChosenNames({ selection }: { selection: GrayAreaSelection }) {
  const t = useTranslations('grayArea');
  const locale = useLocale();
  const format = useFormatter();
  const shown = selection.names.slice(0, NAMES_SHOWN);
  const rest = selection.names.length - shown.length;
  // Korean joins a unit list with spaces alone, so two names would read as one.
  const joined = locale === 'ko' ? shown.join(', ') : format.list(shown, { type: 'unit', style: 'short' });
  const names = rest > 0 ? t('firstMore', { names: joined, count: rest }) : joined;
  return t('firstWhat', { names: locale === 'ko' ? `${names}${josa(names, 'with')}` : names });
}

/** What the check would read, before it reads anything. */
export function FirstStep({ check, selection }: { check: GrayAreaCheck; selection: GrayAreaSelection }) {
  const t = useTranslations('grayArea');
  return (
    <State testId="gray-area-scope-preview" lead={<ChosenNames selection={selection} />}>
      {check.scope ? (
        <div className="space-y-1.5">
          <p className={NOTE}>{t('firstFolder')}</p>
          <p className={NOTE}><PathText path={check.scope.sourcePath} className="text-[color:var(--map-panel-text-secondary)]" /></p>
        </div>
      ) : null}
      <div className="space-y-2">
        <Button size="sm" disabled={!check.scope} busy={check.checking} busyLabel={checkingLabel(t, check.checkingFor)} onClick={() => void check.check()}>{t('check')}</Button>
        <p className={cn(NOTE, 'break-keep')}>{t('firstNote')}</p>
      </div>
    </State>
  );
}

/** Nothing to look at again: how much was compared, and what was not. */
export function NothingFound({ check, snapshot, settled, onAgain }: { check: GrayAreaCheck; snapshot: GrayAreaSnapshot; settled: boolean; onAgain: () => void }) {
  const t = useTranslations('grayArea');
  const { coverage } = snapshot;
  const limited = coverage.importsLimited || coverage.readsLimited;
  const compared = coverage.dates === 'compared';
  const searched = coverage.importsAvailable ? t(compared ? 'noneWhat' : 'onlyRelations', { count: coverage.filesScanned }) : t('scanUnavailable');
  const lead = settled ? t('allSettled') : compared ? searched : <DatesNote coverage={coverage} />;
  return (
    <State testId="gray-area-nothing-found" lead={lead} note={<>
      {!settled && !compared ? <span className="mb-2 block">{searched}</span> : null}
      {settled || compared ? <DatesNote coverage={coverage} className="mb-2 block" /> : null}
      {t('noneNot')}{limited ? <span className="mt-2 block">{t('limited')}</span> : null}</>}>
      {/* The line that says what moved on brings the same button. */}
      {check.stale ? null : <Button variant="outline" size="sm" busy={check.checking} busyLabel={checkingLabel(t, check.checkingFor)} onClick={onAgain}>{t('again')}</Button>}
    </State>
  );
}

function SourceAccess({ check, access }: { check: GrayAreaCheck; access: NonNullable<GrayAreaCheck['access']> }) {
  const t = useTranslations('grayArea');
  const button = useRef<HTMLButtonElement>(null);
  const { busy, error } = check.sourceSelection;
  // The folder dialog took the focus with it; the button that opened it gets it back.
  const opened = useRef(false);
  useEffect(() => {
    if (busy) opened.current = true;
    else if (opened.current) { opened.current = false; button.current?.focus(); }
  }, [busy]);
  return (
    <State testId="gray-area-source-access" lead={t('sourceAccessRequired')} note={t(access.detail === NEWER_GRANTS ? 'sourceAccessNewerHint' : 'sourceAccessHint', { path: access.sourcePath })}>
      <div className="space-y-2">
        <Button ref={button} size="sm" className="max-w-full" busy={busy} onClick={() => void check.selectSource(t('sourcePickerTitle'))}><span className="min-w-0 truncate">{t('selectSourceFolder')}</span></Button>
        {error ? <p role="status" className={cn(NOTE, 'break-keep')}>{t(error)}</p> : null}
      </div>
    </State>
  );
}

/** The failures with a second sentence: what may have caused them, or what to do. */
const HINTED = [
  'unconnected', 'record', 'recordDamaged', 'recordNewer', 'recordUnread', 'folderGone', 'folderChanged', 'folderRefused',
  'git', 'link', 'program', 'timeout', 'changed',
] as const;
type Hinted = (typeof HINTED)[number];
const isHinted = (failure: CheckFailure): failure is Hinted => (HINTED as readonly string[]).includes(failure);

/** Why there is no answer, and the one thing that may bring one. */
export function CheckFailed({ check, projectName, onNarrowScope, connect }: {
  check: GrayAreaCheck;
  projectName: string;
  onNarrowScope: () => void;
  /** The way to connect the project's code folder. */
  connect?: ReactNode;
}) {
  const t = useTranslations('grayArea');
  if (check.access) return <SourceAccess check={check} access={check.access} />;
  const { failure, leftOut } = checkFailure(check.error);
  const sentence = failure === 'documents' ? null : t(`failure.${failure}`, { project: projectName });
  const connects = Boolean(connect) && endsByConnecting(failure);
  const choosesScope = endsByChoosing(failure);
  // The same scope may finish on a computer less busy, and a folder that is gone may be back with its
  // drive; the others of both kinds end only by the other press.
  const retries = failure === 'timeout' || failure === 'folderGone' || !(connects || choosesScope || failure === 'platform');
  const retry = <Button variant="outline" size="sm" busy={check.checking && !connects} busyLabel={checkingLabel(t, check.checkingFor)} disabled={connects && check.checking} onClick={() => void check.checkAgain()}>{t('retry')}</Button>;
  return (
    <State
      testId="gray-area-unavailable" failure={failure} note={isHinted(failure) ? t(`failure.${failure}Hint`) : undefined}
      lead={sentence ?? <LeftOutDocuments documents={leftOut} sentence={t('leftBlocked')} />}
    >
      {sentence && leftOut.length > 0 ? <LeftOutDocuments documents={leftOut} /> : null}
      {connects ? connect : null}
      {choosesScope || retries ? (
        <div className="flex flex-wrap gap-2">
          {retries ? retry : null}
          {choosesScope ? <Button variant="outline" size="sm" onClick={onNarrowScope}>{t('continuation.chooseScopeAction')}</Button> : null}
        </div>
      ) : null}
    </State>
  );
}

export function NoFolder() {
  const t = useTranslations('grayArea');
  return <State testId="gray-area-local-folder-required" lead={t('localFolderRequired')} note={t('stillWorks')} />;
}
