import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { AcpChatPanel, stopConversationTurn } from '@/widgets/acp-chat-panel';

import { jobTalkAppendix, talkKey, withTold, type Talk } from '../model/job-talk';
import type { TeachFolder } from '../model/teach-folder';
import type { TeachAgent } from '../model/use-teach-folder';

/** The agent's own conversation in this folder, with the job's name and the ban on guessing typed and not sent. */
export function JobTalk({ folder, workId, job, jobPath, talk, agent, runtimeId, isShown }: {
  folder: TeachFolder;
  workId: string;
  job: string;
  jobPath: string | null;
  talk: Talk;
  agent: TeachAgent;
  runtimeId: string;
  /** False while a case is open over it: it stays, and so does what is typed in it. */
  isShown: boolean;
}) {
  const t = useTranslations('teachAi');
  const keepKey = talkKey(folder.rootPath, workId, runtimeId);
  useEffect(() => () => {
    // A turn left behind goes on out of sight, but not for a job that was removed.
    if (!folder.work(workId)) stopConversationTurn(keepKey);
  }, [folder, keepKey, workId]);
  // Only a panel made anew asks for a conversation; one that is there holds it.
  const [resumeFirst] = useState(() => (talk.sessionId === null ? null : { sessionId: talk.sessionId }));
  const isUnsent = talk.state === 'unsent';
  // Its words were measured on a date nobody had decided: "do not guess" alone promised it in 4 of 10
  // answers, and in none once the line also named whether a thing is possible (2026-12-25, Claude).
  const line = `${t('talk.line', { job })}\n`;
  const prefillRequest = useMemo(() => (isUnsent ? { text: line, nonce: talk.nonce } : null), [isUnsent, line, talk.nonce]);
  return (
    <AcpChatPanel
      keepKey={keepKey}
      runtimeId={runtimeId}
      runtimeLabel={agent.name}
      vaultRoot={folder.rootPath}
      systemPromptAppendix={jobTalkAppendix(t('rules.add'), jobPath)}
      askDoor={DESTINATION_ADDRESS.teach}
      mcpServers={agent.mcpServers}
      resumeLatest={false}
      resumeFirst={resumeFirst}
      standsApart
      job={jobPath ?? workId}
      putAway={!isShown}
      prefillRequest={prefillRequest}
      emptyNote={(
        <div className="grid gap-0.5 px-[calc(var(--card-pad)+1px)] pb-3 text-body leading-body [word-break:keep-all]">
          <p className="font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('talk.knows')}</p>
          <p className="text-[color:var(--color-text-secondary)]">{t('talk.files')}</p>
        </div>
      )}
      onSessionTold={(told) => {
        const now = folder.work(workId)?.talk;
        const next = now && withTold(now, told);
        if (next !== now) folder.update(workId, (work) => ({ ...work, talk: next ?? null }));
      }}
    />
  );
}
