import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from 'use-intl';
import { FolderOpen, MessageSquare, Network, Plus } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { controlClass } from '@/shared/ui';
import { WorkProgress } from '@/shared/motion/status-glyphs/WorkProgress';
import { MapStartStage } from './MapStartStage';

export function TopologyEmptyState({
  conceptCount,
  reason,
  canCreateNode = false,
  onCreateNode,
  agentBuilding = false,
  onBuildFromCode,
  documentCount = 0,
}: {
  conceptCount: number;
  reason?: 'no-projects' | 'no-relations';
  /** An agent turn is drawing this folder's first map, so it is not empty for long. */
  agentBuilding?: boolean;
  canCreateNode?: boolean;
  onCreateNode?: () => void;
  /**
   * Sends the first-map request to the in-app agent. The body of an empty folder promises that an
   * agent can fill it, and the start steps that carry this door step aside while the conversation is
   * open, so the card keeps the door itself.
   */
  onBuildFromCode?: (() => void) | null;
  /** The documents of a folder of plain notes; 0 for any other folder. */
  documentCount?: number;
}) {
  const t = useTranslations('topology.empty');
  /* The graph's node count; named for what it is so the copy does not leak the `project` kind. */
  const isNoProjects = reason ? reason === 'no-projects' : conceptCount === 0;
  // A turn that writes into a map with no relations yet (filling in the rest of the code) is building
  // it too; the card says so instead of inviting the person to add a concept by hand meanwhile.
  const building = agentBuilding;
  const notes = isNoProjects && !building && documentCount > 0;
  const title = notes ? t('titleDocuments', { count: documentCount }) : building
    ? isNoProjects ? t('titleAgentBuilding') : t('titleAgentFilling')
    : isNoProjects ? t('titleNoProjects') : t('titleNoDeps');
  const body = notes ? t('bodyDocuments') : building ? t('bodyAgentBuilding') : isNoProjects ? t('bodyNoProjectsPicker') : t('bodyNoDeps');
  const buildDoor = isNoProjects && canCreateNode ? onBuildFromCode ?? null : null;
  const kicker = isNoProjects
    ? t('kicker', { count: conceptCount })
    : t('kickerNoDeps', { count: conceptCount });

  /*
   * The actions are one vertical set of equal width (`design.md` dimension regularity); hierarchy
   * comes from fill, not width.
   */
  const ACTION =
    "w-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-panel)]";
  const PRIMARY = controlClass({
    shape: 'chip',
    size: 'lg',
    tone: 'accent',
    className: `${ACTION} border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] font-[var(--font-weight-signature)] hover:border-[color:var(--color-indigo-a60)] hover:bg-[color:var(--color-indigo-a24)]`,
  });
  const SECONDARY = controlClass({
    shape: 'chip',
    size: 'lg',
    tone: 'secondary',
    className: `${ACTION} border-[color:var(--color-border-soft)] hover:border-[color:var(--color-indigo-a46)] hover:text-[color:var(--color-text-primary)]`,
  });

  const documentsLink = (
    <Link to="/$locale/docs/" className={notes ? PRIMARY : SECONDARY}>
      <FolderOpen size={ICON_SIZE.md} aria-hidden="true" />
      {notes ? t('ctaOpenDocuments') : t('ctaOpenVaultPicker')}
    </Link>
  );

  return (
    <MapStartStage>
      <div
        className="pointer-events-auto flex w-[min(380px,calc(100vw-2rem))] flex-col rounded-[var(--radius-panel)] border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] p-5 shadow-[var(--shadow-elevation-1)]"
        role="status"
        aria-label={title}
        aria-live="polite"
      >
        {/* Prose is left-aligned; a centred paragraph leaves both edges ragged. */}
        <p className="font-mono text-caption tracking-[var(--tracking-caps-14)] uppercase text-[color:var(--color-text-quaternary)]">
          {kicker}
        </p>
        <h2 className="mt-2 text-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {title}
        </h2>
        <p className="mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">
          {body}
        </p>
        {/* Only when concepts exist and nobody is writing them; otherwise it points at nothing to do. */}
        {isNoProjects || building ? null : (
          <p className="mt-2 text-label leading-prose text-[color:var(--color-text-quaternary)]">
            {t('crossViewHint')}
          </p>
        )}
        {building ? (
          <div className="mt-4 border-t border-[color:var(--color-divider)] pt-4">
            <WorkProgress phase="running" done={0} total={null} label={title} />
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-1.5 border-t border-[color:var(--color-divider)] pt-4">
            {notes ? documentsLink : null}
            {/* Building from code leads when an agent can; without an open folder, opening one is the door. */}
            {buildDoor ? (
              <button
                type="button"
                onClick={() => buildDoor()}
                data-testid="empty-build-from-code"
                className={notes ? SECONDARY : PRIMARY}
              >
                <MessageSquare size={ICON_SIZE.md} aria-hidden="true" />
                {t('ctaBuildFromCode')}
              </button>
            ) : null}
            {canCreateNode && onCreateNode ? (
              <button
                type="button"
                onClick={() => onCreateNode()}
                data-testid="empty-create-node"
                className={buildDoor || notes ? SECONDARY : PRIMARY}
              >
                <Plus size={ICON_SIZE.md} aria-hidden="true" />
                {t('ctaCreateNode')}
              </button>
            ) : null}
            {/*
             * Only when concepts exist: `/ontology/` redirects back here, so with none it is a round
             * trip.
             */}
            {isNoProjects ? null : (
              <Link to="/$locale/ontology/" className={SECONDARY}>
                <Network size={ICON_SIZE.md} aria-hidden="true" />
                {t('ctaTree')}
              </Link>
            )}
            {notes ? null : documentsLink}
          </div>
        )}
      </div>
    </MapStartStage>
  );
}
