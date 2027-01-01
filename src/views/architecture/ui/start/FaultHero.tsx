import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { CODEX_PROJECT_DOC_CAP_BYTES } from '@/entities/agent-files';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { CutName } from '@/widgets/git-repository';
import { formatBytes, type Guards, type SetupFault } from '@/widgets/harness-setup';

import { BrokenKnot, StartHeroFrame } from './StartHeroFrame';

const LINE_LABEL = 'shrink-0 text-body-lg text-[color:var(--color-text-primary)] first-letter:uppercase';
/** What tells one script from another stands at the end of its path. */
const SCRIPT_END = 22;

/** An action on its way: what still stops it, and the hole where the missing script should. */
function HolePicture({ moment, outcome, stopsHere, script, more, guards }: { moment: string; outcome: string; stopsHere: boolean; script: string; more: number; guards: Guards | null }) {
  const t = useTranslations('harnessStart');
  const standing = guards === null ? [] : [
    ...(guards.deny > 0 ? [t('fault.denyRules', { count: guards.deny })] : []),
    ...(guards.hooks > 0 ? [t('fault.otherHooks', { count: guards.hooks })] : []),
  ];
  return (
    <div data-testid="harness-start-hole" className="flex h-32 items-center gap-5">
      <span className={LINE_LABEL}>{moment}</span>
      <span className="relative h-full min-w-0 flex-1">
        <span aria-hidden className={cn('absolute left-0 top-1/2 h-0.75 -translate-y-1/2 rounded-full bg-[color:var(--color-text-primary)]', stopsHere ? 'right-[38%]' : 'right-0')} />
        {stopsHere ? <span aria-hidden className="absolute top-1/2 right-0 left-[62%] border-t-2 border-dashed border-[color:var(--color-border-strong)]" /> : null}
        {standing.length > 0 ? (
          <span className="absolute inset-y-0 left-[18%] flex -translate-x-1/2 flex-col items-center">
            <span aria-hidden className="flex min-h-0 flex-1 gap-2 pt-2">
              {standing.map((words) => <span key={words} className="w-1.25 rounded-full bg-[color:var(--color-text-primary)]" />)}
            </span>
            <span className="mt-1.5 flex h-9 flex-col text-center text-body whitespace-nowrap text-[color:var(--color-text-secondary)]">
              {standing.map((words) => <span key={words}>{words}</span>)}
            </span>
          </span>
        ) : null}
        <span className="absolute inset-y-0 left-[62%] flex w-[72%] -translate-x-1/2 flex-col items-center">
          <span className="flex h-8 max-w-full min-w-0 items-center rounded-card border border-dashed border-[color:var(--color-status-warning)] px-3">
            <CutName name={script.slice(script.lastIndexOf('/') + 1)} title={script} keepEnd={SCRIPT_END} className="font-mono text-body text-[color:var(--color-text-primary)]" />
          </span>
          <span aria-hidden className="min-h-0 flex-1 border-l-2 border-dashed border-[color:var(--color-status-warning)]" />
        </span>
        <span className="absolute top-1/2 left-[62%] -translate-1/2"><BrokenKnot /></span>
        <span className="absolute top-[calc(50%+1.125rem)] left-[calc(62%+1rem)] text-body whitespace-nowrap text-[color:var(--color-status-warning)]">
          {t('fault.missing')}{more > 0 ? ` · ${t('fault.more', { count: more })}` : ''}
        </span>
      </span>
      <span className={LINE_LABEL}>{outcome}</span>
    </div>
  );
}

/** What Codex reads as one, as a line, solid as far as it reads. */
function CutPicture({ files, bytes }: { files: readonly string[]; bytes: number }) {
  const t = useTranslations('harnessStart');
  const share = `${(CODEX_PROJECT_DOC_CAP_BYTES / bytes) * 100}%`;
  return (
    <div data-testid="harness-start-cut" className="flex flex-col gap-3">
      <CutName name={files.join(' + ')} keepEnd={SCRIPT_END} className="font-mono text-body text-[color:var(--color-text-primary)]" />
      <span aria-hidden className="relative flex h-5.5 items-center">
        <span className="h-1.5 shrink-0 rounded-l-full bg-[color:var(--color-text-primary)]" style={{ width: share }} />
        <span className="h-0 min-w-0 flex-1 border-t-2 border-dashed border-[color:var(--color-status-warning)]" />
        <span className="absolute -translate-x-1/2" style={{ left: share }}><BrokenKnot /></span>
      </span>
      <span className="flex justify-between gap-6 text-body tabular-nums">
        <span className="text-[color:var(--color-text-secondary)]">{t('fault.read', { size: formatBytes(CODEX_PROJECT_DOC_CAP_BYTES) })}</span>
        <span className="text-[color:var(--color-status-warning)]">{t('fault.unread', { size: formatBytes(bytes - CODEX_PROJECT_DOC_CAP_BYTES) })}</span>
      </span>
    </div>
  );
}

/** A file an agent needs and cannot use, drawn where it breaks its work, over the press that gets it fixed. */
export function FaultHero({ fault, titleId, title, moment, guards, onAsk, onShow }: {
  fault: SetupFault;
  titleId: string;
  title: ReactNode;
  /** When the missing hook should have run. */
  moment: string;
  guards: Guards;
  /** Writes the request in the agent's box; null where no agent is ready. */
  onAsk: (() => void) | null;
  onShow: () => void;
}) {
  const t = useTranslations('harnessStart');
  const harness = useTranslations('harness');
  const isGuard = fault.tab === 'guardrails' && fault.kind === 'hook-missing';
  const lead = fault.kind === 'codex-cap' ? t('fault.capLead')
    : [harness(`withoutScript.${fault.hooks[0].item.withoutScript ?? 'fails'}`), ...(isGuard && !fault.refuses && guards.hooks === 0 ? [guards.deny > 0 ? t('fault.onlyRules', { count: guards.deny }) : t('fault.nothingElse')] : [])].join(' ');
  return (
    <StartHeroFrame
      kind="fault"
      titleId={titleId}
      title={title}
      lead={lead}
      picture={
        fault.kind === 'codex-cap' ? <CutPicture files={fault.files} bytes={fault.problem.bytes} /> : (
          <HolePicture moment={moment} outcome={t(`fault.outcome.${fault.refuses ? 'refused' : fault.tab}`)} stopsHere={fault.refuses} script={fault.hooks[0].problem.path} more={fault.hooks.length - 1} guards={isGuard ? guards : null} />
        )
      }
    >
      {onAsk ? <Button variant="primary" size="md" data-testid="harness-start-ask" onClick={onAsk}>{harness('loop.askAgent')}</Button> : null}
      <Button variant={onAsk ? 'ghost' : 'primary'} size="md" data-testid="harness-start-show-fault" onClick={onShow}>{t(fault.kind === 'codex-cap' ? 'fault.showFile' : 'fault.showSetting')}</Button>
      {onAsk ? <span className="text-body text-[color:var(--color-text-tertiary)]">{t('fault.askNote')}</span> : null}
    </StartHeroFrame>
  );
}
