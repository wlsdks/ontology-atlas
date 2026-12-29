import { useId, useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Plug, Sparkles } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { HarnessReport } from '@/entities/agent-files';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { RowButton } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { ownFileGroups, purposeOf, type FilePurpose, type OwnFile } from '../lib/own-files';
import type { SetupGroupId } from '../model/harness-setup';
import { AgentFileSheet, type MapAnswer } from './AgentFileSheet';
import type { RenderDocument } from './FileSheet';
import { HarnessInspector, HarnessListPane, HarnessPanes, HARNESS_ROWS } from './harness-panes';
import { formatBytes } from './harness-setup-format';
import type { TranslateFn } from './harness-setup-item';
import { moveInPane } from './HarnessItemList';
import { sectionArea, type HarnessSetupModel } from './use-harness-setup-model';

const DETAIL_TITLE_ID = 'harness-item-detail-title';

const GROUP_MARK: Partial<Record<SetupGroupId, typeof FileText>> = { skills: Sparkles, mcp: Plug };

function purposeText(purpose: FilePurpose, t: TranslateFn): string {
  if (purpose.says === 'words') return purpose.words;
  if (purpose.says !== 'group') return t(`ownFiles.${purpose.says}`);
  /* Only Context's groups are listed here, and each of them has its line. */
  return (t as unknown as (key: string) => string)(`loop.groupLine.${purpose.group}`);
}

/**
 * Context for a map that has recorded no code folder: the agent files of the opened folder itself, the
 * chosen one read beside the list, and the way to connect a code folder as the list's last group.
 */
export function HarnessOwnFiles({
  model,
  report,
  mapAnswer,
  renderDocument,
  codeRepository,
  prelude = null,
  headAction = null,
  scrollScope,
  listSeat = null,
  onAskAgent = null,
}: {
  model: HarnessSetupModel;
  report: HarnessReport;
  mapAnswer: MapAnswer | null;
  renderDocument: RenderDocument;
  /** What stands under the list's last heading: the way to connect a code folder. */
  codeRepository: ReactNode;
  prelude?: ReactNode;
  headAction?: ReactNode;
  scrollScope: string | null;
  listSeat?: HTMLElement | null;
  onAskAgent?: ((prompt: string) => void) | null;
}) {
  const t = useTranslations('harness');
  const idPrefix = useId();
  const groups = useMemo(() => ownFileGroups(sectionArea(model, 'context')?.categories ?? [], report.contents), [model, report]);
  const files = groups.flatMap((group) => group.files.map((file) => ({ ...file, group: group.id })));
  const [keptKey, chooseKey] = useArrivalMemory<string | null>(scrollScope && `${scrollScope}:harness-item:context`, null);
  const chosen = files.find((file) => file.item.key === keptKey) ?? files[0] ?? null;
  const list = useFoldedList(chosen !== null, HARNESS_ROWS);
  const listId = `${idPrefix}-list`;
  const titleId = `${idPrefix}-title`;
  const repositoryId = `${idPrefix}-repository`;
  return (
    <section data-testid="harness-section" data-harness-section="context" data-harness-own="" aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col">
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="files" count={files.length} />, listSeat) : null}
      <HarnessPanes columns="own" list={list}>
        <HarnessListPane id={listId} scrollKey={scrollScope && `${scrollScope}:context`} className="gap-4.5 pt-3 pr-3 pl-7 @max-fold/page:pr-7">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-3 pt-3">
            <h2 id={titleId} className="text-balance text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {t('ownFiles.title')}
            </h2>
            {headAction}
          </div>
          {prelude}
          <div data-testid="harness-items" onKeyDown={(event) => moveInPane(event, chooseKey)} className="flex flex-col gap-4.5">
            {groups.map((group) => (
              <div key={group.id} data-harness-group={group.id}>
                <GroupHeading id={`${idPrefix}-${group.id}`} count={group.files.length}>{t(`groups.${group.id}`)}</GroupHeading>
                <ul role="listbox" aria-labelledby={`${idPrefix}-${group.id}`} className="flex flex-col gap-0.5">
                  {group.files.map((file) => (
                    <FileRow
                      key={file.item.key}
                      file={file}
                      group={group.id}
                      line={purposeText(purposeOf(file.item, group.id, report), t)}
                      isChosen={file.item.key === chosen?.item.key}
                      onChoose={() => chooseKey(file.item.key)}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <section aria-labelledby={repositoryId} data-testid="harness-code-repository">
            <GroupHeading id={repositoryId}>{t('ownFiles.repository')}</GroupHeading>
            <div className="mt-0.5 ml-1 rounded-panel bg-[color:var(--frame-card)] px-4 py-3.5">{codeRepository}</div>
          </section>
        </HarnessListPane>
        <HarnessInspector aria-labelledby={DETAIL_TITLE_ID} data-testid="harness-detail-pane" className="group/detail bg-transparent">
          {chosen ? (
            <AgentFileSheet
              key={chosen.item.key}
              item={chosen.item}
              group={chosen.group}
              report={report}
              problem={model.setup.problems.find((problem) => problem.itemKey === chosen.item.key) ?? null}
              headingId={DETAIL_TITLE_ID}
              scrollScope={scrollScope}
              mapAnswer={mapAnswer}
              renderDocument={renderDocument}
              onAskAgent={onAskAgent}
              t={t}
            />
          ) : (
            <p id={DETAIL_TITLE_ID} className="px-6 py-4 text-body text-[color:var(--color-text-tertiary)]">{t('sectionNone')}</p>
          )}
        </HarnessInspector>
      </HarnessPanes>
    </section>
  );
}

function GroupHeading({ id, count, children }: { id: string; count?: number; children: string }) {
  return (
    <h3 id={id} className="flex h-8 items-center gap-2 px-3 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
      {children}
      {count === undefined ? null : (
        <span className={badgeClass({ shape: 'pill', className: 'bg-[color:var(--color-overlay-2)] text-label leading-label font-normal tabular-nums text-[color:var(--color-text-tertiary)]' })}>{count}</span>
      )}
    </h3>
  );
}

function FileRow({ file: { item, name }, group, line, isChosen, onChoose }: { file: OwnFile; group: SetupGroupId; line: string; isChosen: boolean; onChoose: () => void }) {
  const Mark = GROUP_MARK[group] ?? FileText;
  return (
    <li role="none">
      <RowButton
        role="option"
        aria-selected={isChosen}
        tabIndex={isChosen ? 0 : -1}
        data-option-key={item.key}
        data-harness-item={item.key}
        size="md"
        hoverSurface="lift"
        onClick={onChoose}
        className={cn(
          'grid min-h-13 w-full grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-card px-3 py-1.5 text-left',
          isChosen && 'bg-[color:var(--color-raised)] hover:bg-[color:var(--color-raised)]',
        )}
      >
        <Mark size={ICON_SIZE.lg} aria-hidden className="mt-0.5 text-[color:var(--color-text-tertiary)]" />
        <span className="min-w-0">
          <span title={item.path} className={cn('block truncate font-terminal text-body', isChosen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
          <span title={line} className="block truncate text-body text-[color:var(--color-text-tertiary)]">{line}</span>
        </span>
        {item.bytes === null ? null : (
          <span className={cn('text-body tabular-nums', isChosen ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-quaternary)]')}>{formatBytes(item.bytes)}</span>
        )}
      </RowButton>
    </li>
  );
}
