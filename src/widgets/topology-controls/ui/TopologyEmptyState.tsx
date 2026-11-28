import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from 'use-intl';
import { FolderOpen, Map as MapIcon, Network, Plus } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { controlClass } from '@/shared/ui';
import { MapStartStage } from './MapStartStage';

export function TopologyEmptyState({
  conceptCount,
  reason,
  canCreateNode = false,
  onCreateNode,
  docsFoundCount = 0,
  onStartFromDocs,
}: {
  conceptCount: number;
  reason?: 'no-projects' | 'no-relations';
  canCreateNode?: boolean;
  onCreateNode?: () => void;
  /**
   * The bootstrap gate: `.md` files but zero map nodes. It acknowledges the documents and makes
   * "build a map from my documents" primary; the macOS download guidance steps down.
   */
  docsFoundCount?: number;
  onStartFromDocs?: () => void;
}) {
  const t = useTranslations('topology.empty');
  /* The graph's node count; named for what it is so the copy does not leak the `project` kind. */
  const isNoProjects = reason ? reason === 'no-projects' : conceptCount === 0;
  const hasDocsToBootstrap = docsFoundCount > 0 && onStartFromDocs !== undefined;
  const kicker = hasDocsToBootstrap
    ? t('kickerDocsFound', { count: docsFoundCount })
    : isNoProjects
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

  return (
    <MapStartStage>
      <div
        className="pointer-events-auto flex w-[min(380px,calc(100vw-2rem))] flex-col rounded-[var(--radius-panel)] border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] p-5 shadow-[var(--shadow-elevation-1)]"
        role="status"
        aria-label={isNoProjects ? t('titleNoProjects') : t('titleNoDeps')}
        aria-live="polite"
      >
        {/* Prose is left-aligned; a centred paragraph leaves both edges ragged. */}
        <p className="font-mono text-caption tracking-[var(--tracking-caps-14)] uppercase text-[color:var(--color-text-quaternary)]">
          {kicker}
        </p>
        <h2 className="mt-2 text-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {hasDocsToBootstrap
            ? t('titleDocsFound')
            : isNoProjects
              ? t('titleNoProjects')
              : t('titleNoDeps')}
        </h2>
        <p className="mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">
          {hasDocsToBootstrap
            ? t('bodyDocsFound', { count: docsFoundCount })
            : isNoProjects
              ? t('bodyNoProjectsPicker')
              : t('bodyNoDeps')}
        </p>
        {/* Only when concepts exist; with none it points at things the person does not have. */}
        {isNoProjects ? null : (
          <p className="mt-2 text-label leading-prose text-[color:var(--color-text-quaternary)]">
            {t('crossViewHint')}
          </p>
        )}
        <div className="mt-4 flex flex-col gap-1.5 border-t border-[color:var(--color-divider)] pt-4">
          {hasDocsToBootstrap ? (
            <button
              type="button"
              onClick={onStartFromDocs}
              data-testid="empty-start-from-docs"
              className={PRIMARY}
            >
              <MapIcon size={ICON_SIZE.md} aria-hidden="true" />
              {t('ctaStartFromDocs')}
            </button>
          ) : null}
          {/* The one create door; without an open folder, opening the folder above is the door. */}
          {canCreateNode && onCreateNode ? (
            <button
              type="button"
              onClick={() => onCreateNode()}
              data-testid="empty-create-node"
              className={hasDocsToBootstrap ? SECONDARY : PRIMARY}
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
          {hasDocsToBootstrap ? null : (
            <Link to="/$locale/docs/" className={SECONDARY}>
              <FolderOpen size={ICON_SIZE.md} aria-hidden="true" />
              {t('ctaOpenVaultPicker')}
            </Link>
          )}
        </div>
      </div>
    </MapStartStage>
  );
}
