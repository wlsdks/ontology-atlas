import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { agentInstallPlan, nodeInstallPlan } from '@/features/acp-doctor';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { buttonVariants } from '@/shared/ui/controls/button';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { ChatAgentEntry } from '../../model/chat-agents';
import type { AgentInstall } from '../../model/use-agent-installs';
import { EntryText, ExternalLink, homeRelative, markOf } from '../agent-actions';
import { AgentDialog } from './AgentDialogs';

export interface FolderEntry {
  /** What an agent's own MCP settings take to reach the open folder; null while there is nothing to hand over. */
  text: string | null;
  folderOpen: boolean;
}

/** From an agent to this folder: its program first, then the entry for its own MCP settings. `entry` is null for one the list does not hold. */
export function ConnectSheet({ entry, open, install, finding, folder, onInstall, onFindAgain, onDetails, onClose, onExited }: {
  entry: ChatAgentEntry | null;
  open: boolean;
  install: AgentInstall | undefined;
  finding: boolean;
  folder: FolderEntry;
  onInstall: (withNode: boolean) => void;
  onFindAgain: () => void;
  onDetails: () => void;
  onClose: () => void;
  onExited: () => void;
}) {
  const t = useTranslations('agents.chat');
  const installs = entry?.install === 'app' || entry?.install === 'guide';
  const title = entry === null ? t('connect.titleUnlisted') : t(installs ? 'connect.titleInstall' : 'connect.title', { agent: entry.label });
  return (
    <AgentDialog
      open={open}
      title={title}
      mark={entry ? <MakerMark src={markOf(entry.runtime, entry.client).icon} size="title" /> : null}
      testId="agents-connect"
      onClose={onClose}
      onExited={onExited}
    >
      {entry ? <InstallStep key={entry.id} entry={entry} install={install} finding={finding} onInstall={onInstall} onFindAgain={onFindAgain} /> : null}
      <FolderStep entry={entry} folder={folder} />
      {entry ? (
        <div className="mt-5 flex items-baseline justify-between gap-6 border-t border-[color:var(--color-divider)] pt-4 text-body leading-body text-[color:var(--color-text-tertiary)]">
          <p className="min-w-0 break-keep">{t('noChat')}</p>
          <TextPress data-testid="agents-connect-details" onClick={onDetails}>{t('details')}</TextPress>
        </div>
      ) : null}
    </AgentDialog>
  );
}

function Step({ title, state, children, ...data }: { title?: string; state?: ReactNode; children?: ReactNode; [data: `data-${string}`]: string }) {
  return (
    <section {...data} aria-label={title} className="mt-5 grid min-w-0 gap-3 border-t border-[color:var(--color-divider)] pt-4 text-body leading-prose text-[color:var(--color-text-secondary)] first-of-type:mt-4">
      {title ? (
        <div className="flex min-w-0 items-baseline justify-between gap-6 leading-body">
          <h3 className="shrink-0 font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{title}</h3>
          <p role="status" className="min-w-0 text-right text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{state}</p>
        </div>
      ) : null}
      {children}
    </section>
  );
}

const PRESSES = 'flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2';
const PATH = 'ml-3 font-mono text-label';

interface InstallStepProps {
  entry: ChatAgentEntry;
  install: AgentInstall | undefined;
  finding: boolean;
  onInstall: (withNode: boolean) => void;
  onFindAgain: () => void;
}

function InstallStep(props: InstallStepProps) {
  return props.entry.install === 'app' ? <InstallByApp {...props} /> : <InstallElsewhere {...props} />;
}

function GuideLink({ entry, className }: { entry: ChatAgentEntry; className: string }) {
  const t = useTranslations('agents.board.chatAction');
  return entry.runtime.website ? <ExternalLink href={entry.runtime.website} className={className}>{t('installGuide')}</ExternalLink> : null;
}

/** The program is here, or comes the maker's way: Atlas says where it is, or where to get it. */
function InstallElsewhere({ entry, finding, onFindAgain }: InstallStepProps) {
  const t = useTranslations('agents');
  const cliPath = entry.runtime.cliPath ?? '';
  // The app's folder has a space in its name on macOS; a terminal would stop at it.
  const typed = cliPath.includes(' ') ? `"${cliPath}"` : cliPath;
  const step = { 'data-testid': 'agents-connect-install', 'data-install': entry.install, title: t('chat.connect.installStep') };
  const guide = <GuideLink entry={entry} className={buttonVariants({ variant: 'outline', size: 'sm' })} />;
  if (entry.install === 'unknown') {
    return (
      <Step {...step}>
        <p className="break-keep">{t('chat.connect.unknown')}</p>
        <div className={PRESSES}>{guide}</div>
      </Step>
    );
  }
  if (entry.install === 'guide') {
    return (
      <Step {...step} state={t('chat.connect.notFound')}>
        <p className="break-keep">{t('chat.connect.guide')}</p>
        <div className={PRESSES}>
          {guide}
          <TextPress busy={finding} onClick={onFindAgain}>{t(finding ? 'board.finding' : 'board.findAgain')}</TextPress>
        </div>
      </Step>
    );
  }
  return entry.runtime.cliInApp ? (
    <Step {...step} state={t('chat.here')}>
      <p className="break-keep">{t('chat.connect.inApp')}</p>
      <EntryText testId="agents-connect-path">{typed}</EntryText>
      <div className={PRESSES}><CopyPress text={typed} label={t('chat.connect.copyPath')} testId="agents-connect-copy-path" /></div>
    </Step>
  ) : (
    <Step {...step} state={<>{t('chat.here')}<span className={PATH}>{homeRelative(cliPath)}</span></>} />
  );
}

function InstallByApp({ entry, install, finding, onInstall }: InstallStepProps) {
  const t = useTranslations('agents.chat');
  const tDoctor = useTranslations('acpChat.doctor');
  const failed = install?.is === 'failed' ? install : null;
  const underWay = install?.is === 'installing' || (install?.is === 'installed' && finding);
  const needsNode = failed?.needsNode ?? false;
  const plan = useInstallPlan(entry.id, needsNode);
  const state = underWay ? null : failed && !needsNode ? <span className="text-[color:var(--color-status-warning)]">{t('cell.failed')}</span> : t('connect.notFound');
  return (
    <Step data-testid="agents-connect-install" data-install={underWay ? 'installing' : failed ? 'failed' : 'app'} title={t('connect.installStep')} state={state}>
      {failed && !needsNode ? (
        <>
          <p role="alert" className="break-keep">{t(failed.why ? 'connect.failedWhy' : 'connect.failed')}</p>
          {failed.why ? <EntryText testId="agents-connect-why">{failed.why}</EntryText> : null}
        </>
      ) : (
        <>
          {needsNode ? <p role="alert" className="break-keep">{t('connect.needsNode')}</p> : null}
          {plan ? <EntryText testId="agents-connect-plan">{plan}</EntryText> : null}
          <p className="break-keep">{tDoctor('installPlanNote')}</p>
        </>
      )}
      <div className={PRESSES}>
        {underWay ? (
          <p className="flex min-h-8 flex-wrap items-center gap-x-5 text-[color:var(--color-text-primary)]">
            {t('cell.installing')}
            <span className="text-[color:var(--color-text-tertiary)]">{t('connect.keepsGoing')}</span>
          </p>
        ) : (
          <>
            <Button size="sm" data-primary-action data-testid="agents-connect-install-press" disabled={plan === null} onClick={() => onInstall(needsNode)}>
              {needsNode ? tDoctor('installNode') : failed ? t('connect.again') : tDoctor('install')}
            </Button>
            <GuideLink entry={entry} className={textPressClass()} />
          </>
        )}
      </div>
    </Step>
  );
}

/** The command the press runs, read before it is pressed; null until it is known. */
function useInstallPlan(runtimeId: string, node: boolean): string | null {
  const [plan, setPlan] = useState<{ node: boolean; text: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    void (node ? nodeInstallPlan() : agentInstallPlan(runtimeId)).then((text) => {
      if (alive) setPlan({ node, text });
    });
    return () => {
      alive = false;
    };
  }, [node, runtimeId]);
  return plan?.node === node ? plan.text : null;
}

function FolderStep({ entry, folder }: { entry: ChatAgentEntry | null; folder: FolderEntry }) {
  const t = useTranslations('agents');
  const { text } = folder;
  const file = entry?.client?.files[0];
  const website = entry?.client?.docsUrl ?? entry?.runtime.website;
  return (
    <Step data-testid="agents-connect-folder" title={entry ? t('chat.connect.folderStep') : undefined} state={file ? <span className={PATH}>{file}</span> : null}>
      <p className="break-keep">{entry ? t('chat.connect.add', { agent: entry.label }) : t('chat.connect.addUnlisted')}</p>
      {text === null ? (
        <p className="break-keep text-[color:var(--color-text-tertiary)]">{t(folder.folderOpen ? 'board.mcp.noServer' : 'board.server.noFolder')}</p>
      ) : (
        <>
          <EntryText testId="agents-connect-entry">{text}</EntryText>
          <p className="break-keep text-[color:var(--color-text-tertiary)]">{t('chat.connect.holds')}</p>
        </>
      )}
      <div className={cn(PRESSES, 'empty:hidden')}>
        {text === null ? null : <CopyPress primary={entry === null || entry.install === 'here'} text={text} label={t('board.mcpAction.copyConfig')} testId="agents-connect-copy" />}
        {website ? <ExternalLink href={website} className={textPressClass()}>{t(entry?.client ? 'mcp.docs' : 'chat.website')}</ExternalLink> : null}
      </div>
    </Step>
  );
}

function CopyPress({ text, label, testId, primary = false }: { text: string; label: string; testId: string; primary?: boolean }) {
  const t = useTranslations('agents.board.mcpAction');
  const { state, copy } = useCopyFeedback();
  return (
    <Button size="sm" variant={primary ? 'primary' : 'outline'} data-primary-action={primary || undefined} data-testid={testId} data-state={state} onClick={() => void copy(text)}>
      {state === 'copied' ? t('copied') : label}
    </Button>
  );
}
