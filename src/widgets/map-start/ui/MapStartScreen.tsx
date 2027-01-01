import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { OutlineFolder } from '@/shared/lib/open-vault/tree-facts-protocol';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';

import { FolderStar } from './FolderStar';

/** What the folder holds that a first map can be made from. */
export type MapStartHolds = { kind: 'code' } | { kind: 'notes'; count: number } | { kind: 'nothing' };

/** Where the first map stands: from nobody to make it, through its making, to an end with no concept. */
export type MapStartStage =
  | { kind: 'checking' }
  | { kind: 'no-agent' }
  /** The dock beside the map shows who can answer. */
  | { kind: 'setting-up' }
  | { kind: 'ready'; agent: string; provider: string | null }
  | { kind: 'connecting'; agent: string; provider: string | null }
  | { kind: 'queued' }
  | { kind: 'drawing'; startedAt: number; reading: string | null; stopping: boolean }
  | { kind: 'asking'; agent: string }
  | { kind: 'ended'; stopped: boolean };

export interface MapStartScreenProps {
  /** The project's name, or the notes folder's. */
  project: string;
  folders: readonly OutlineFolder[];
  /** The folders are known, or known not to be readable; the picture waits so it arrives whole. */
  pictureReady: boolean;
  holds: MapStartHolds;
  stage: MapStartStage;
  /** Where the map's files go, below the project; null when they go in the opened folder itself. */
  mapPlace: string | null;
  /** The files the agent has read in this first map, below the project. */
  read: ReadonlySet<string>;
  prompt: string;
  /** Asks where the map goes before its words may be copied, since they name that folder; `null` once that is known. */
  onAskWhere: (() => void) | null;
  onBuild: () => void;
  onSetUpAgent: () => void;
  /** Where the setup that runs is shown. */
  onOpenConversation: () => void;
  isConversationOpen: boolean;
  onStop: (() => void) | null;
  onCreateByHand: () => void;
  onChooseFolder: () => void;
  onOpenDocuments: () => void;
  onOpenMcp: () => void;
  /** Offered only where Harness can read the project before an agent or a concept is here. */
  onOpenHarness: (() => void) | null;
  /** Offered only for notes that may be a customer organization's. */
  onUseAsOrganization: (() => void) | null;
  organizationBusy: boolean;
  /** The person chose that kind as they opened the folder. */
  isOrganizationChosen: boolean;
}

const QUIET = controlClass({
  shape: 'link',
  tone: 'secondary',
  hoverInk: 'strong',
  className: 'touch-hit-expand text-body underline decoration-[color:var(--color-border-strong)] underline-offset-4',
});

function Quiet({ testId, onClick, busy, children }: { testId: string; onClick: () => void; busy?: boolean; children: ReactNode }) {
  return <button type="button" data-testid={testId} disabled={busy} aria-busy={busy || undefined} onClick={onClick} className={QUIET}>{children}</button>;
}

/**
 * The Map before its first concept: the folder's own work in the Map's hand, one sentence on what
 * will come of it, and one press. Nothing here is a step: each state shows the one act that leads to
 * a map, and coming back shows where the work stands.
 */
export function MapStartScreen(props: MapStartScreenProps) {
  const { project, folders, pictureReady, holds, stage, read } = props;
  const t = useTranslations('mapStart');
  const isAtRest = stage.kind !== 'drawing' && stage.kind !== 'asking' && stage.kind !== 'connecting' && stage.kind !== 'ended';
  const notes = holds.kind === 'notes';
  return (
    <section
      data-testid="map-start"
      data-stage={stage.kind}
      data-holds={holds.kind}
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 pt-[4.5rem] pb-16 text-center"
    >
      <FolderStar
        project={project}
        folders={folders}
        ready={pictureReady}
        label={t(notes ? 'pictureNotes' : 'pictureCode', { name: project })}
        reading={stage.kind === 'drawing' ? stage.reading : null}
        read={read}
        isAtRest={isAtRest}
      />
      <div role="status" aria-live="polite" className="pointer-events-auto mt-8 flex w-full max-w-[var(--measure-stage-column)] shrink-0 flex-col items-center [@media(max-height:760px)]:mt-4">
        <Words {...props} />
      </div>
    </section>
  );
}

function Words(props: MapStartScreenProps) {
  const { holds, stage } = props;
  const t = useTranslations('mapStart');
  const [isMapWanted, setIsMapWanted] = useState(false);
  if (stage.kind === 'drawing') return <Drawing {...props} stage={stage} />;
  if (stage.kind === 'asking') {
    return (
      <Column title={t('asking.title', { agent: stage.agent })} body={t('asking.body')}>
        <Button size="lg" data-testid="map-start-answer" onClick={props.onOpenConversation}>{t('asking.action')}</Button>
      </Column>
    );
  }
  if (holds.kind === 'nothing' && stage.kind !== 'connecting' && stage.kind !== 'queued') {
    return (
      <Column title={t('nothing.title')} body={t('nothing.body')}>
        <Button size="lg" data-testid="map-start-first-project" onClick={props.onCreateByHand}>{t('nothing.action')}</Button>
        <Quiet testId="map-start-choose-folder" onClick={props.onChooseFolder}>{t('nothing.chooseFolder')}</Quiet>
      </Column>
    );
  }
  if (stage.kind === 'ended') {
    return (
      <Column title={t(stage.stopped ? 'ended.stoppedTitle' : 'ended.title')} body={t(stage.stopped ? 'ended.stoppedBody' : 'ended.body')}>
        <Button size="lg" data-testid="map-start-build" onClick={props.onBuild}>{t('ended.again')}</Button>
        {props.isConversationOpen ? null : <Quiet testId="map-start-conversation" onClick={props.onOpenConversation}>{t('openConversation')}</Quiet>}
      </Column>
    );
  }
  const isMapAsked = isMapWanted || stage.kind === 'connecting' || stage.kind === 'queued';
  if (holds.kind === 'notes' && props.isOrganizationChosen && props.onUseAsOrganization && !isMapAsked) {
    return (
      <Column title={t('organizationChosen.title', { count: holds.count })} body={t('organizationChosen.body')}>
        <Button size="lg" data-testid="map-start-use-organization" busy={props.organizationBusy} onClick={props.onUseAsOrganization}>{t('organizationUse')}</Button>
        <Quiet testId="map-start-map-instead" busy={props.organizationBusy} onClick={() => setIsMapWanted(true)}>{t('organizationChosen.mapInstead')}</Quiet>
      </Column>
    );
  }
  return <Offer {...props} />;
}

function Column({ title, body, note, children }: { title: ReactNode; body: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return <>
    <h2 className="text-balance break-keep text-hero leading-hero font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{title}</h2>
    <p data-testid="map-start-body" className="mt-3 max-w-[34rem] text-balance break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p>
    {children ? <div className="mt-6 flex min-h-11 flex-wrap items-center justify-center gap-x-6 gap-y-3">{children}</div> : null}
    {note ? <div className="mt-4 min-h-10 text-balance break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{note}</div> : null}
  </>;
}

function Offer({ holds, stage, mapPlace, prompt, onAskWhere, onBuild, onSetUpAgent, onCreateByHand, onOpenDocuments, onOpenMcp, onOpenHarness, onUseAsOrganization, organizationBusy }: MapStartScreenProps) {
  const t = useTranslations('mapStart');
  const { state: copyState, copy } = useCopyFeedback();
  const checkingShown = useDelayedVisible(stage.kind === 'checking');
  const notes = holds.kind === 'notes';
  const title = holds.kind === 'notes' ? t('titleNotes', { count: holds.count }) : t('titleCode');
  const noAgent = stage.kind === 'no-agent' || stage.kind === 'setting-up';
  const agent = stage.kind === 'ready' || stage.kind === 'connecting' ? stage.agent : null;
  const provider = (stage.kind === 'ready' || stage.kind === 'connecting' ? stage.provider : null) ?? t('unknownProvider');
  const body = stage.kind === 'setting-up'
    ? t('settingUp')
    : noAgent
      ? t(notes ? 'noAgent.bodyNotes' : 'noAgent.bodyCode')
      : agent === null
        ? t(notes ? 'bodyNotesAnyone' : 'bodyCodeAnyone')
        : t(notes ? 'bodyNotes' : 'bodyCode', { agent });
  const note = stage.kind === 'queued'
    ? t('queued')
    : copyState === 'copied'
      ? <>{t('noAgent.copied')} <Quiet testId="map-start-mcp" onClick={onOpenMcp}>{t('noAgent.openMcp')}</Quiet></>
      : noAgent
        // Said before the press that sets an agent up, since that agent is what will read the folder.
        ? <><span data-testid="map-start-goes" className="block">{t(notes ? 'noAgent.goesNotes' : 'noAgent.goesCode')}</span>{t('noAgent.account')}</>
        : agent === null
          ? null
          : mapPlace === null ? t('goesHere', { agent, provider }) : t('goes', { agent, provider, place: mapPlace });
  // Making an organization folder needs no agent, so the offer stands whether or not one is here.
  const organization = notes && onUseAsOrganization ? (
    <p data-testid="map-start-organization" className="mt-1">
      {t('organizationAsk')}{' '}
      <Quiet testId="map-start-use-organization" busy={organizationBusy} onClick={onUseAsOrganization}>{t('organizationUse')}</Quiet>
    </p>
  ) : null;
  const harness = !notes && stage.kind === 'no-agent' && onOpenHarness ? (
    <p data-testid="map-start-harness" className="mt-1">
      {t('noAgent.harnessAsk')}{' '}
      <Quiet testId="map-start-open-harness" onClick={onOpenHarness}>{t('noAgent.harnessOpen')}</Quiet>
    </p>
  ) : null;

  return (
    // Two lines are held before the agent is known, so nothing moves whether one is found or not.
    <Column title={title} body={body} note={<>{note ?? <span aria-hidden>&nbsp;</span>}{organization}{harness}</>}>
      {stage.kind === 'checking' ? (
        // Nobody pressed it yet: it lights once Atlas knows who can draw.
        <Button size="lg" data-testid="map-start-build" disabled aria-busy="true">{checkingShown ? t('checking') : t('build')}</Button>
      ) : stage.kind === 'connecting' || stage.kind === 'queued' ? (
        <Button size="lg" data-testid="map-start-build" busy busyLabel={stage.kind === 'connecting' ? t('connecting', { agent: stage.agent }) : undefined}>{t('build')}</Button>
      ) : stage.kind === 'no-agent' ? (
        <Button size="lg" data-testid="map-start-set-up" onClick={onSetUpAgent}>{t('noAgent.action')}</Button>
      ) : stage.kind === 'ready' ? (
        <Button size="lg" data-testid="map-start-build" busyLabel={t('connecting', { agent: stage.agent })} onClick={onBuild}>{t('build')}</Button>
      ) : null}
      {stage.kind === 'no-agent' ? (
        <Quiet testId="map-start-copy" onClick={() => (onAskWhere ? onAskWhere() : void copy(prompt))}>{copyState === 'failed' ? t('noAgent.copyFailed') : t('noAgent.copy')}</Quiet>
      ) : null}
      {notes && !noAgent ? <Quiet testId="map-start-documents" onClick={onOpenDocuments}>{t('openDocuments')}</Quiet> : null}
      <Quiet testId="map-start-by-hand" onClick={onCreateByHand}>{t('byHand')}</Quiet>
    </Column>
  );
}

const MINUTE_MS = 60_000;

function Drawing({ holds, stage, onStop }: MapStartScreenProps & { stage: Extract<MapStartStage, { kind: 'drawing' }> }) {
  const t = useTranslations('mapStart');
  const minutes = Math.floor(Math.max(0, useVisibleClock(MINUTE_MS / 6) - stage.startedAt) / MINUTE_MS);
  const what = stage.reading !== null
    ? t.rich('drawing.reading', { path: stage.reading, code: (path) => <span className="font-mono text-body text-[color:var(--color-text-primary)]">{path}</span> })
    : t(holds.kind === 'notes' ? 'drawing.notes' : 'drawing.code');
  return (
    <Column
      title={t('drawing.title')}
      body={<>{what}{minutes > 0 ? <span className="tabular-nums"> · {t('drawing.minutes', { minutes })}</span> : null}</>}
      note={t('drawing.stopKeeps')}
    >
      <Button size="lg" variant="outline" data-testid="map-start-stop" disabled={stage.stopping || onStop === null} onClick={() => onStop?.()}>
        {stage.stopping ? t('drawing.stopping') : t('drawing.stop')}
      </Button>
    </Column>
  );
}
