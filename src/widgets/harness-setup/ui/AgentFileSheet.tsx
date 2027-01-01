import type { ReactNode } from 'react';

import { AGENT_TOOL_LABELS, type AgentTool, type HarnessReport } from '@/entities/agent-files';
import { causeChain } from '../lib/cause-chain';
import { connectsThisMap } from '../lib/own-files';
import { fixRequestOf } from '../lib/fix-request';
import { projectedPart } from '../lib/projected-file';
import type { SetupGroupId, SetupItem, SetupProblem } from '../model/harness-setup';
import { Breakable, BREAKABLE } from './Breakable';
import { FileSheet, type RenderDocument } from './FileSheet';
import { ToolMark } from './HarnessToolGlyphs';
import { AskForFix, consequenceOf, SetupItemDetail, ShownFile, type TranslateFn } from './harness-setup-item';

/** How many concepts of each kind the map holds, as an agent that asks it is told. */
export interface MapAnswer {
  domains: number;
  capabilities: number;
  elements: number;
}

const CENSUS_CALL = 'list_concepts({ limit: 1 })';

/** The groups a tool takes in as they are; a file of any other is read when its group's line says. */
const READ_DIRECTLY: ReadonlySet<SetupGroupId> = new Set(['instructions', 'mcp', 'configs']);

function readsHow(item: SetupItem, group: SetupGroupId, tool: AgentTool, t: TranslateFn): string {
  if (tool === 'claude-code' && item.claudeReadsAs === 'import') return t('ownFiles.readsThroughClaudeMd');
  if (tool === 'claude-code' && item.claudeReadsAs === 'no-claude-md') return t('ownFiles.readsWithoutClaudeMd');
  if (READ_DIRECTLY.has(group)) return t('ownFiles.readsDirectly');
  return (t as unknown as (key: string) => string)(`loop.groupLine.${group}`);
}

/** Claude Code first, then the order the file's own rule names its tools in. */
function readersOf({ tools }: SetupItem): AgentTool[] {
  return [...tools].sort((a, b) => Number(b === 'claude-code') - Number(a === 'claude-code'));
}

/**
 * One agent file read whole: its text as a document, with who reads it and what following it answers
 * beside it, or under it on a narrow sheet. A hook, or a copy that differs from the other tool's,
 * keeps the evidence the connected list shows for it.
 */
export function AgentFileSheet({
  item,
  group,
  report,
  problem,
  headingId,
  scrollScope,
  mapAnswer,
  renderDocument,
  onAskAgent,
  t,
}: {
  item: SetupItem;
  group: SetupGroupId;
  report: HarnessReport;
  problem: SetupProblem | null;
  headingId: string;
  scrollScope: string | null;
  mapAnswer: MapAnswer | null;
  renderDocument: RenderDocument;
  onAskAgent: ((prompt: string) => void) | null;
  t: TranslateFn;
}) {
  if (causeChain(item) || (item.pairPaths && item.differsFrom)) {
    return <SetupItemDetail item={item} report={report} problem={problem} current headingId={headingId} onAskAgent={onAskAgent} t={t} />;
  }
  const text = report.contents.get(item.path) ?? '';
  const isDocument = item.path.endsWith('.md') && projectedPart(item.path) === null;
  const answers = item.ruleId === 'agents-md' && mapAnswer !== null && connectsThisMap(report);
  return (
    <FileSheet
      path={item.path}
      itemKey={item.key}
      headingId={headingId}
      scrollKey={scrollScope && `${scrollScope}:harness-file:${item.key}`}
      action={<AskForFix fix={fixRequestOf(item, problem, null)} onAskAgent={onAskAgent} t={t} />}
      consequence={consequenceOf(item, problem, t)}
      text={isDocument ? renderDocument({ path: item.path, text }) : <ShownFile path={item.path} text={text} current={false} showVendorMarks whole named t={t} />}
      facts={
        <>
          {item.tools.length > 0 ? (
            <FactGroup title={t('ownFiles.readers')}>
              <ul>
                {readersOf(item).map((tool) => (
                  <li key={tool} className="grid min-h-7.5 grid-cols-[1rem_7rem_minmax(0,1fr)] items-start gap-x-2.5 py-1.25 text-body">
                    <ToolMark tool={tool} />
                    <span className="font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{AGENT_TOOL_LABELS[tool]}</span>
                    <span className="text-[color:var(--color-text-tertiary)]">{readsHow(item, group, tool, t)}</span>
                  </li>
                ))}
              </ul>
            </FactGroup>
          ) : null}
          {item.description ? (
            <FactGroup title={t('ownFiles.readFirst')}>
              <p className="text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{item.description}</p>
            </FactGroup>
          ) : null}
          {item.declaration ? (
            <FactGroup title={t('detailDeclared')}>
              <p className={`font-terminal text-code text-[color:var(--color-text-secondary)] ${BREAKABLE}`}><Breakable text={item.declaration} /></p>
            </FactGroup>
          ) : null}
          {answers ? (
            <FactGroup title={t('ownFiles.answer')}>
              <p className="font-terminal text-code text-[color:var(--color-text-secondary)]">{CENSUS_CALL}</p>
              <p data-testid="harness-map-answer" className="mt-2 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{t('ownFiles.census', { ...mapAnswer })}</p>
            </FactGroup>
          ) : null}
        </>
      }
      t={t}
    />
  );
}

function FactGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-3.5 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h3>
      {children}
    </section>
  );
}
