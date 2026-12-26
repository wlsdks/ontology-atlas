import { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { TextPress } from '@/shared/ui/controls/text-press';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { useAgentInstalls, type AgentInstall } from '../../model/use-agent-installs';
import { homeRelative, markOf } from '../agent-actions';
import { DetailsDialog } from './AgentDialogs';
import { ConnectSheet, type FolderEntry } from './ConnectSheet';
import { COLUMNS } from './plate';

/** The one cell that names no agent. */
const UNLISTED = 'unlisted';
const CELL =
  'group flex h-11 w-full min-w-0 items-center gap-3 border-r border-b border-[color:var(--color-divider)] px-6 text-left text-body leading-body hover:bg-[color:var(--color-overlay-2)] focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]';
const CELL_WORD = 'ml-auto shrink-0 font-[var(--font-weight-signature)]';
const CELL_REST = 'text-[color:var(--color-text-tertiary)] group-hover:text-[color:var(--color-text-primary)]';

/**
 * Every agent no chat opens for here: the ones on this computer on one plate, the rest as cells under them, none folded
 * away. Each has one press, to the sheet that installs it or connects it to the open folder.
 */
export function OtherAgents({ here, others, matches, finding, folder, onFindAgain, onRuntimesChanged }: {
  here: readonly ChatAgentEntry[];
  others: readonly ChatAgentEntry[];
  /** Whether the name typed above keeps an agent in view. */
  matches: (entry: ChatAgentEntry) => boolean;
  finding: boolean;
  folder: FolderEntry;
  onFindAgain: () => void;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents.chat');
  const { installs, install } = useAgentInstalls(others.filter((entry) => entry.install === 'app').map((entry) => entry.id), onRuntimesChanged);
  const [sheet, setSheet] = useState<{ id: string; wasHere: boolean; shows: 'connect' | 'details' | null } | null>(null);
  const shown = sheet ? [...here, ...others].find((entry) => entry.id === sheet.id) ?? null : null;
  const list = useRef<HTMLDivElement>(null);
  const openSheet = (id: string, wasHere: boolean) => setSheet({ id, wasHere, shows: 'connect' });
  const show = (shows: 'connect' | 'details' | null) => setSheet((last) => last && { ...last, shows });

  /** The cell that opened the sheet is gone once its agent is here: the focus follows the agent. */
  const followToPlate = () => {
    if (!sheet || sheet.shows !== null || sheet.wasHere || shown?.install !== 'here') return;
    const press = list.current?.querySelector<HTMLElement>(`[data-testid="agents-chat-row-${CSS.escape(sheet.id)}"]`);
    press?.focus({ preventScroll: true });
    press?.scrollIntoView({ block: 'nearest' });
  };

  const hereShown = here.filter(matches);
  const othersShown = others.filter(matches);
  return (
    <div ref={list} className="grid gap-3 @wide/page:gap-4">
      {hereShown.length > 0 ? (
        <ul data-testid="agents-here" className={cn(COLUMNS, 'rounded-panel bg-[color:var(--color-elevated)]')}>
          {hereShown.map((entry) => (
            <li key={entry.id} className="col-span-full grid min-h-16 grid-cols-subgrid items-center border-t border-[color:var(--color-divider)] py-2 text-body leading-body first:border-t-0">
              <span className="flex min-w-0 items-center gap-3">
                <MakerMark src={markOf(entry.runtime, entry.client).icon} />
                <h2 className="min-w-0 text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{entry.label}</h2>
              </span>
              <span className="grid min-w-0 gap-0.5 break-keep">
                <span className="font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t('here')}</span>
                <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('terminalOnly')}</span>
              </span>
              <span className="col-span-2 flex min-w-0 items-center justify-between gap-6">
                <span className="min-w-0 font-mono text-label leading-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{homeRelative(entry.runtime.cliPath ?? '')}</span>
                <TextPress lead aria-haspopup="dialog" aria-label={t('connect.title', { agent: entry.label })} data-testid={`agents-chat-row-${entry.id}`} onClick={() => openSheet(entry.id, true)}>
                  {t('connectMcp')}
                </TextPress>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <section aria-label={t('others', { count: others.length })} className="grid min-w-0 gap-3">
        {othersShown.length > 0 ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 px-6 pt-3">
            <h2 className="shrink-0 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('others', { count: othersShown.length })}</h2>
            <p className="min-w-0 break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{t('othersNote')}</p>
          </div>
        ) : null}
        {/* Clipped, not hidden: a hidden overflow still scrolls to a focused cell, by the pixels that hang over. */}
        <div className="overflow-clip rounded-panel border border-[color:var(--color-divider)]">
          {/* The cells draw their own right and lower lines; those on the edge fall outside the frame, which draws them. */}
          <ul data-testid="agents-not-here" className="-mr-px -mb-px grid grid-cols-3 @max-[40rem]/page:grid-cols-2 @wide/page:grid-cols-4">
            {othersShown.map((entry) => (
              <li key={entry.id} className="min-w-0">
                <button type="button" aria-haspopup="dialog" data-testid={`agents-chat-row-${entry.id}`} onClick={() => openSheet(entry.id, false)} className={CELL}>
                  <MakerMark src={markOf(entry.runtime, entry.client).icon} size="cell" />
                  <span title={entry.label} className="min-w-0 truncate text-[color:var(--color-text-primary)]">{entry.label}</span>
                  <CellWord install={installs.get(entry.id)} finding={finding} />
                </button>
              </li>
            ))}
            <li className="min-w-0">
              <button type="button" aria-haspopup="dialog" data-testid="agents-chat-row-unlisted" onClick={() => openSheet(UNLISTED, true)} className={CELL}>
                <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-[color:var(--color-text-secondary)]"><Plus size={ICON_SIZE.lg} /></span>
                <span title={t('unlisted')} className="min-w-0 truncate text-[color:var(--color-text-primary)]">{t('unlisted')}</span>
                <span className={cn(CELL_WORD, CELL_REST)}>{t('connectMcp')}</span>
              </button>
            </li>
          </ul>
        </div>
      </section>
      {sheet && (shown || sheet.id === UNLISTED) ? (
        <ConnectSheet
          entry={shown}
          open={sheet.shows === 'connect'}
          install={installs.get(sheet.id)}
          finding={finding}
          folder={folder}
          onInstall={(withNode) => void install(sheet.id, withNode)}
          onFindAgain={onFindAgain}
          onDetails={() => show('details')}
          onClose={() => show(null)}
          onExited={followToPlate}
        />
      ) : null}
      {shown ? <DetailsDialog entry={shown} open={sheet?.shows === 'details'} onClose={() => show(null)} /> : null}
    </div>
  );
}

function CellWord({ install, finding }: { install: AgentInstall | undefined; finding: boolean }) {
  const t = useTranslations('agents.chat.cell');
  if (install?.is === 'installing' || (install?.is === 'installed' && finding)) return <span className={cn(CELL_WORD, 'text-[color:var(--color-text-secondary)]')}>{t('installing')}</span>;
  // Node.js is asked for before anything was tried, so that is no failure.
  if (install?.is === 'failed' && !install.needsNode) return <span className={cn(CELL_WORD, 'text-[color:var(--color-status-warning)]')}>{t('failed')}</span>;
  return <span className={cn(CELL_WORD, CELL_REST)}>{t('install')}</span>;
}
