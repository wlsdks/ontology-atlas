import { useId, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { HarnessReport } from '@/entities/agent-files';
import type { VaultDoc } from '@/entities/docs-vault';
import type { HarnessConflicts } from '@/entities/harness-conflicts';
import type { HarnessImprove } from '@/entities/harness-improve';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { RulesListUnread, SavedRules } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import type { HarnessScopes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { buttonVariants, useToast } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import {
  faultPrompt,
  HarnessListPane,
  HarnessPanes,
  missingHookMoment,
  setupFaults,
  useSectionAnswers,
  type AnswerWords,
  type HarnessSectionTab,
  type HarnessSetupModel,
} from '@/widgets/harness-setup';

import { chooseStartHero, improveStanding, rowOfHero, type StartRowId } from '../../model/start-hero';
import { branchRows } from '../conflicts/branch-rows';
import { mapWords, stateWords } from '../conflicts/conflict-words';
import { GUTTER } from '../conflicts/page-gutter';
import { proposalUnit } from '../improve/improve-board';
import { shareWords } from '../improve/improve-text';
import { RulesNotRead, SaveRules } from '../rule-versions/SaveRules';
import { ConflictHero } from './ConflictHero';
import { ConnectHero } from './ConnectHero';
import { FaultHero } from './FaultHero';
import { OpenTab, StartRows, type StartRow } from './StartRows';
import { CheckNotice, PatternHero, UnmeasuredHero } from './WorkPatternHero';

const SECTIONS: readonly HarnessSectionTab[] = ['context', 'guardrails', 'checks'];
const EVERY_ROW: readonly StartRowId[] = ['context', 'guardrails', 'checks', 'improve', 'conflicts', 'versions'];
const NEED_A_MAP: readonly StartRowId[] = ['improve', 'conflicts'];

/** How the opened folder stands to the code an agent works in. */
export type CodeStanding = 'connected' | 'opened-without-map' | 'map-without-code';

export interface StartSources {
  model: HarnessSetupModel;
  report: HarnessReport;
  scopes: HarnessScopes | null;
  docs: readonly VaultDoc[];
  improve: HarnessImprove;
  conflicts: HarnessConflicts;
  rules: SavedRules | null | undefined;
  rulesUnread: RulesListUnread | null;
  rulesRoot: string | null;
}

/**
 * Start here: the one thing to look at first, drawn large, over the six problems Harness is for with
 * what is true of this repository for each. Every answer is the words of the tab it opens.
 */
export function HarnessStartView({ sources, code, repository, connect, prelude, scrollKey, onAskAgent, onNoticeRendered, onOpen, onShowItem }: {
  sources: StartSources;
  code: CodeStanding;
  /** The repository that was read and the way to another, where the map stands outside it. */
  repository: { path: string; another: ReactNode } | null;
  /** What connecting a code folder takes, for a map without one. */
  connect: { vaultHandle: FileSystemDirectoryHandle; projectSlugs: readonly string[]; onConnected: () => void };
  prelude: ReactNode;
  scrollKey: string | null;
  onAskAgent: ((prompt: string) => void) | null;
  onNoticeRendered: (() => void) | null;
  onOpen: (view: StartRowId) => void;
  onShowItem: (tab: HarnessSectionTab, itemKey: string) => void;
}) {
  const t = useTranslations('harnessStart');
  const harness = useTranslations('harness');
  const sayHarness = harness as unknown as (key: string, values?: Record<string, string | number>) => string;
  const improveWords = useTranslations('harnessImprove');
  const conflictWords = useTranslations('harnessConflicts');
  const locale = useLocale();
  const toast = useToast();
  const id = useId();
  const titleId = `${id}-title`;
  const { model, report, scopes, docs, improve, conflicts, rules, rulesUnread, rulesRoot } = sources;
  const answers = useSectionAnswers({ model, report, scopes, docs });
  const improveState = improve.load.status === 'ready' ? improve.load.state : null;
  const hero = chooseStartHero({
    isConnected: code === 'connected',
    lacksConnection: code === 'map-without-code',
    faults: setupFaults(model.all),
    conflicts: conflicts.answer,
    improve: improveState,
  });
  const heroRow = rowOfHero(hero);
  const say = ({ key, values }: AnswerWords) => sayHarness(`answers.${key}`, values);
  const checkNow = () => void improve.actions.checkNow().catch(() => toast.show(improveWords('action.refused'), 'warning'));

  const sectionRow = (tab: HarnessSectionTab): StartRow => {
    const { title, second, fault } = answers[tab];
    return {
      id: tab,
      answer: say(title),
      second: second === null ? null : 'file' in second ? <span className="font-mono">{second.file}</span> : say(second),
      isFault: fault !== null,
      press: <OpenTab id={tab} onOpen={onOpen}>{t(`open.${tab}`)}</OpenTab>,
    };
  };

  const improveRow = (): StartRow | null => {
    const open = <OpenTab id="improve" onOpen={onOpen}>{t('improve.open')}</OpenTab>;
    if (improve.load.status === 'failed') return { id: 'improve', answer: t('improve.unread'), press: open };
    if (!improveState) return improve.load.status === 'unavailable' ? null : { id: 'improve', answer: null };
    switch (improveStanding(improveState)) {
      case 'unsupported':
        return { id: 'improve', answer: improveWords('windows.body') };
      case 'off':
        return { id: 'improve', answer: improveWords('status.off'), press: open };
      case 'running':
        return { id: 'improve', answer: improveState.status.kind === 'paused' ? improveWords('status.paused', { done: improveState.status.done, total: improveState.status.total }) : improveWords('stage.checking'), second: <CheckNotice onRendered={onNoticeRendered} />, press: open };
      case 'unmeasured':
        return {
          id: 'improve',
          answer: improveWords('before.title'),
          second: <CheckNotice onRendered={onNoticeRendered} />,
          press: <OpenTab id="improve" waiting onOpen={checkNow}>{improveWords('action.checkNow')}</OpenTab>,
        };
      case 'measured': {
        const [largest] = improveState.proposals;
        if (largest) {
          return {
            id: 'improve',
            answer: t('improve.found', { count: improveState.badgeCount }),
            second: t(`improve.largest.${proposalUnit(largest)}`, shareWords(improveWords, largest.cost.share, locale)),
            press: <OpenTab id="improve" waiting onOpen={onOpen}>{t('improve.review', { count: improveState.badgeCount })}</OpenTab>,
          };
        }
        const { sessions, subagents, waitingSessions, waitingSubagents } = improveState.read;
        const readNothing = sessions + subagents === 0;
        return {
          id: 'improve',
          answer: readNothing ? improveWords(waitingSessions + waitingSubagents > 0 ? 'empty.waitingTitle' : 'empty.title') : improveWords('stage.nothing'),
          press: open,
        };
      }
    }
  };

  const conflictsRow = (): StartRow => {
    const { answer } = conflicts;
    if (!answer) return { id: 'conflicts', answer: null };
    const words = stateWords(answer, conflictWords) ?? (answer.state === 'read' ? mapWords(answer, branchRows(answer), conflictWords) : null);
    const clashes = answer.state === 'read' ? answer.pairs.length : 0;
    return {
      id: 'conflicts',
      answer: words?.title,
      second: answer.state === 'oneWorktree' ? t('conflicts.needsTwo') : null,
      isFault: clashes > 0,
      press: conflicts.drawn ? <OpenTab id="conflicts" waiting={clashes > 0} onOpen={onOpen}>{t(clashes > 0 ? 'conflicts.open' : 'conflicts.openCalm')}</OpenTab> : undefined,
    };
  };

  const versionsRow = (): StartRow | null => {
    if (rulesUnread) return { id: 'versions', answer: <RulesNotRead why={rulesUnread} /> };
    if (!rules || rulesRoot === null) return rules === undefined ? { id: 'versions', answer: null } : null;
    const saved = rules.versions.length;
    const canSave = rules.folder.kind !== 'nothing' && rules.folder.kind !== 'same-as';
    return {
      id: 'versions',
      answer: saved > 0 ? t('versions.saved', { count: saved }) : t(rules.folder.kind === 'nothing' ? 'versions.noRules' : 'versions.none'),
      second: saved > 0 ? (rules.folder.kind === 'new' ? t('versions.changed') : null) : t('versions.why'),
      press: canSave ? <SaveRules key={rulesRoot} project={rulesRoot} rules={rules} />
        : saved > 0 ? <OpenTab id="versions" onOpen={onOpen}>{t('versions.open')}</OpenTab>
        : undefined,
    };
  };

  /** `null` where this computer cannot answer a problem at all; an answer still being read leaves its place empty. */
  const rowOf = (row: StartRowId): StartRow | null => {
    if (row === heroRow) return { id: row, answer: t('atTop'), isFault: hero?.kind === 'fault' || hero?.kind === 'conflict' };
    if (row === 'improve') return improveRow();
    if (row === 'conflicts') return conflictsRow();
    if (row === 'versions') return versionsRow();
    return sectionRow(row);
  };
  const solves = (row: StartRowId): StartRow => ({ id: row, answer: t(`solves.${row}`) });

  const heroView = (() => {
    switch (hero?.kind) {
      case 'connect':
        return <ConnectHero {...connect} docs={docs} titleId={titleId} />;
      case 'fault': {
        const { fault } = hero;
        const itemKey = fault.kind === 'codex-cap' ? fault.itemKey : fault.hooks[0].item.key;
        return (
          <FaultHero
            fault={fault}
            titleId={titleId}
            title={say(answers[fault.tab].title)}
            moment={fault.kind === 'codex-cap' ? '' : missingHookMoment(fault.hooks[0], model.all, scopes, sayHarness)}
            guards={answers.guards}
            onAsk={onAskAgent && (() => onAskAgent(faultPrompt(fault, model.all, report, harness)))}
            onShow={() => onShowItem(fault.tab, itemKey)}
          />
        );
      }
      case 'conflict':
        return <ConflictHero read={hero.read} pair={hero.pair} titleId={titleId} onOpen={() => onOpen('conflicts')} />;
      case 'unmeasured':
        return <UnmeasuredHero state={improveState!} running={hero.running} titleId={titleId} onNoticeRendered={onNoticeRendered} onCheck={checkNow} onOpen={() => onOpen('improve')} />;
      case 'pattern':
        return <PatternHero proposal={hero.proposal} count={improveState!.badgeCount} titleId={titleId} onReview={() => onOpen('improve')} />;
      default:
        return (
          <h2 id={titleId} className="text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h2>
        );
    }
  })();

  return (
    <section data-testid="harness-start" data-code={code} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col [:lang(ja)_&]:break-keep [:lang(ko)_&]:break-keep">
      <HarnessPanes columns="single">
        <HarnessListPane scrollKey={scrollKey} className={cn('gap-9 pt-8', GUTTER.right)}>
          {prelude}
          {heroView}
          <StartRows
            headingId={hero ? `${id}-rows` : titleId}
            heading={hero ? t('title') : null}
            headingPress={repository ? (
              <span data-testid="harness-start-repository" className="flex min-w-0 items-baseline gap-3 text-body text-[color:var(--color-text-secondary)]">
                <span title={repository.path} className="min-w-0 truncate">{t('repository', { name: repository.path.split(/[\\/]/).pop() ?? repository.path })}</span>
                {repository.another}
              </span>
            ) : null}
            rows={code === 'map-without-code' ? EVERY_ROW.map(solves) : (code === 'connected' ? EVERY_ROW : [...SECTIONS, 'versions' as const]).map(rowOf).filter((row) => row !== null)}
          />
          {code === 'opened-without-map' ? (
            <StartRows
              headingId={`${id}-map`}
              heading={t('needsMap.title')}
              headingPress={<Link {...DESTINATION_ADDRESS.map} data-testid="harness-start-build-map" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{t('needsMap.build')}</Link>}
              rows={NEED_A_MAP.map(solves)}
            />
          ) : null}
        </HarnessListPane>
      </HarnessPanes>
    </section>
  );
}
