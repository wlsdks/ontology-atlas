import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { useLocalVaultState, type FileLook } from '@/entities/vault-session';
import type { ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, controlClass, PageHeaderBar, RowButton, WaitStage } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { LastHandWriteLine } from '@/shared/ui/status/last-hand-write-line';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { automationSentence } from '../../model/organization/automation-sentence';
import type { ChainWords } from '../../model/organization/block-words';
import { refusalSentence } from '../../model/organization/refusal-words';
import { useAutomationFiles } from '../../model/organization/use-automation-files';
import { useOrganizationAutomations } from '../../model/organization/use-organization-automations';
import { AutomationChainDrawing } from './AutomationChainDrawing';
import { ReadyMadeAutomations } from './ReadyMadeAutomations';
import { RemoveAutomationDialog } from './RemoveAutomationDialog';

type ScreenState = 'reading' | 'failed' | 'empty' | 'list';

/** The list beside the chain from this width of the page's own column; stacked above it below. */
const COLUMNS = '@[56rem]/automations:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] @[56rem]/automations:gap-x-10';

/**
 * `/automations` in an organization folder: the folder's own `automations/<name>.md` as a list,
 * the chosen one drawn as its chain of blocks with the sentence of what it does, its file opened to
 * edit or removed from here, and under them the ready-made ones the folder does not hold yet. Atlas
 * does not run them yet, and the screen says so.
 */
export function OrganizationAutomationsPage() {
  const tPage = useTranslations('automations');
  const t = useTranslations('automations.organization');
  const vault = useLocalVaultState('handle', 'manifest');
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const read = useOrganizationAutomations(rootPath, vault.manifest, useLocale());
  const files = useAutomationFiles(rootPath, read.reread);
  // The chosen automation and the page's place wait for the person's return.
  const [chosen, setChosen] = useArrivalMemory<string | null>(rootPath && `${rootPath}:automations-chosen`, null);
  const pageScroll = useKeptScroll(rootPath && `${rootPath}:automations`);
  // Just added: its title takes the focus once it is listed, so the person sees where it went.
  const [justAdded, setJustAdded] = useState<string | null>(null);

  const listing = read.listing;
  const state: ScreenState = read.failed ? 'failed' : !listing ? 'reading' : listing.automations.length === 0 ? 'empty' : 'list';
  const selected = listing?.automations.find((automation) => automation.path === chosen) ?? listing?.automations[0] ?? null;
  const notHeld = useMemo(() => {
    const held = new Set(listing?.automations.map((automation) => automation.path));
    return read.readyMade.filter((automation) => !held.has(automation.path));
  }, [listing, read.readyMade]);
  const addReadyMade = async (automation: ListedAutomation) => {
    await files.add(automation);
    setChosen(automation.path);
    setJustAdded(automation.path);
  };

  return (
    <div ref={pageScroll} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="organization-automations"
        data-automations-state={state}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar frame="page" title={tPage('title')} />
        <div className={cn(PAGE_FRAME, '@container/automations flex flex-col gap-6', state === 'list' || state === 'empty' ? 'pb-16' : PAGE_STAGE_FILL)}>
          <p data-testid="organization-automations-purpose" className="max-w-[var(--measure-stage-column)] break-words text-body leading-body text-[color:var(--color-text-secondary)]">{t('purpose')}</p>
          {files.last ? (
            <LastHandWriteLine
              label={t('handLine')}
              what={t(files.last.kind, { path: files.last.path })}
              undoLabel={t('undo')}
              closeLabel={t('letGo')}
              onUndo={() => void files.undo(files.last!)}
              onLetGo={files.letGo}
            />
          ) : null}
          {state === 'reading' ? (
            <WaitStage mark="reading" delayed data-testid="organization-automations-reading" className={PAGE_WAIT_LIFT} title={t('reading')} />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              data-testid="organization-automations-failed"
              className={PAGE_WAIT_LIFT}
              action={<Button type="button" variant="outline" className="mt-5" onClick={read.reread}>{t('readAgain')}</Button>}
            />
          ) : state === 'empty' ? (
            <ReadyMadeAutomations readyMade={read.readyMade} first disabled={!rootPath} onAdd={addReadyMade} />
          ) : listing && selected ? (
            <>
            <div className={cn('grid min-w-0 gap-y-8 pt-2', COLUMNS)}>
              <nav aria-labelledby="organization-automations-list" className="flex min-w-0 flex-col gap-2">
                <h2 id="organization-automations-list" className="text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-tertiary)]">
                  {t('listTitle')} <span className="tabular-nums">{listing.automations.length + listing.notListed}</span>
                </h2>
                <ul className="flex min-w-0 flex-col gap-0.5" data-testid="organization-automations-list">
                  {listing.automations.map((automation) => (
                    <li key={automation.path} className="min-w-0">
                      <AutomationRow automation={automation} selected={automation.path === selected.path} onSelect={() => setChosen(automation.path)} />
                    </li>
                  ))}
                </ul>
                {listing.notListed > 0 ? (
                  <p data-testid="organization-automations-not-listed" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('notListed', { count: listing.notListed })}</p>
                ) : null}
              </nav>
              <ChosenAutomation
                key={selected.path}
                automation={selected}
                takeFocus={justAdded === selected.path}
                onFocusTaken={() => setJustAdded(null)}
                look={() => files.lookAt(selected.path)}
                onRemove={(seen) => files.remove(selected.path, seen)}
              />
            </div>
            {notHeld.length > 0 ? (
              <div className="mt-4 border-t border-[color:var(--color-divider)] pt-6">
                <ReadyMadeAutomations readyMade={notHeld} first={false} disabled={!rootPath} onAdd={addReadyMade} />
              </div>
            ) : null}
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function rowTitle(automation: ListedAutomation): string {
  return automation.answer.state === 'judged' ? automation.answer.automation.title : `${automation.name}.md`;
}

function AutomationRow({ automation, selected, onSelect }: { automation: ListedAutomation; selected: boolean; onSelect: () => void }) {
  const t = useTranslations('automations.organization');
  const unreadable = automation.answer.state !== 'judged';
  return (
    <RowButton
      size="md"
      active={selected}
      aria-current={selected ? 'true' : undefined}
      data-testid="organization-automation-row"
      data-state={automation.answer.state}
      onClick={onSelect}
      className="w-full justify-between text-left"
    >
      <span className="min-w-0 flex-1 truncate">{rowTitle(automation)}</span>
      {unreadable ? (
        <span className={badgeClass({ shape: 'tag', className: 'bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-status-warning)]' })}>{t('refused')}</span>
      ) : null}
    </RowButton>
  );
}

/** The chosen automation: its file to edit or remove, its chain and sentence, or why its file is not an automation. */
function ChosenAutomation({ automation, takeFocus, onFocusTaken, look, onRemove }: {
  automation: ListedAutomation;
  takeFocus: boolean;
  onFocusTaken: () => void;
  /** The file's text as it stands when the removal is asked about. */
  look: () => Promise<FileLook>;
  /** Removes the file only while it still holds that text. */
  onRemove: (seen: Promise<FileLook>) => Promise<void>;
}) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [asked, setAsked] = useState<Promise<FileLook> | null>(null);
  const remove = async (seen: Promise<FileLook>) => {
    try {
      await onRemove(seen);
    } catch (error) {
      // Confirming again is about what stands now.
      setAsked(look());
      throw error;
    }
  };
  useEffect(() => {
    if (!takeFocus) return;
    titleRef.current?.focus();
    onFocusTaken();
  }, [onFocusTaken, takeFocus]);
  const t = useTranslations('automations.organization');
  const locale = useLocale();
  const answer = automation.answer;
  return (
    <section aria-labelledby="organization-automation-title" data-testid="organization-automation" className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 ref={titleRef} tabIndex={-1} id="organization-automation-title" className="scroll-mt-[calc(var(--app-title-bar-height)+1.5rem)] break-words outline-hidden text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{rowTitle(automation)}</h2>
        <p className="break-all font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{automation.path}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link {...docsVaultAddress({ slug: automation.path.replace(/\.md$/u, '') })} data-testid="organization-automation-open" className={controlClass({ shape: 'link', size: 'md', tone: 'accent' })}>
            {t('openFile')}
          </Link>
          <button type="button" onClick={() => setAsked(look())} data-testid="organization-automation-remove" className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'gap-1.5' })}>
            <Trash2 size={ICON_SIZE.sm} aria-hidden />
            {t('remove')}
          </button>
        </div>
      </div>
      {asked ? <RemoveAutomationDialog title={rowTitle(automation)} path={automation.path} onRemove={() => remove(asked)} onClose={() => setAsked(null)} /> : null}
      {answer.state === 'judged' ? (
        <>
          <AutomationChainDrawing automation={answer.automation} layout={answer.layout} size="large" label={t('chainLabel', { title: answer.automation.title })} />
          <p data-testid="organization-automation-sentence" className="max-w-[var(--measure-stage-column)] break-words text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
            {automationSentence(t as ChainWords, locale, answer.automation, answer.sentence)}
          </p>
        </>
      ) : answer.state === 'refused' ? (
        <div data-testid="organization-automation-refusals" className="flex min-w-0 flex-col gap-2">
          <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('refusedLead')}</p>
          <ul className="flex min-w-0 list-disc flex-col gap-1 pl-5 text-body leading-body text-[color:var(--color-text-primary)]">
            {answer.refusals.map((refusal, index) => <li key={index} className="break-words">{refusalSentence(t as ChainWords, refusal)}</li>)}
          </ul>
          {answer.more > 0 ? <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('moreRefusals', { count: answer.more })}</p> : null}
        </div>
      ) : (
        <p data-testid="organization-automation-not-read" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('notRead')}</p>
      )}
    </section>
  );
}
