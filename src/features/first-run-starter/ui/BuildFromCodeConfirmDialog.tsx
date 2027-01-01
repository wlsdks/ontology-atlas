import { useEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { agentProvider } from '@/shared/lib/agent-chat/agent-provider';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui/controls/button';
import { Dialog } from '@/shared/ui/surfaces/dialog';

import { projectFolderName, type useBuildFromCode } from '../model/use-build-from-code';

/**
 * The one question before anything is written into the person's project: it names the project and shows
 * the exact folder. Its lead button holds the focus, so Enter answers it.
 */
export function BuildFromCodeConfirmDialog({
  build,
  offerOpenAsIs = false,
  agent = null,
  endsTalk = false,
}: {
  build: ReturnType<typeof useBuildFromCode>;
  /** A folder picked to open may still be opened as it is, such as a docs site with a manifest. */
  offerOpenAsIs?: boolean;
  /** The agent that reads the code as soon as the folder is made; null when none starts by itself. */
  agent?: { id: string; label: string } | null;
  /** An agent is at work in the conversation of the folder that is open now, which ends as the map opens. */
  endsTalk?: boolean;
}) {
  const t = useTranslations('firstRunStarter');
  const failureSentence = useFailureSentence();
  const { location, atlasTaken, reusesExisting, holdsConcepts } = build;
  const waiting = build.stage !== 'confirm';
  const failure = build.errorText !== null ? failureSentence(build.errorText, t('buildFromCodeFailed')) : null;
  const project = location ? projectFolderName(location) : '';

  const leadRef = useRef<HTMLButtonElement>(null);
  const focusIntent = useFocusIntent();
  const asked = location?.vaultRoot ?? null;
  useEffect(() => {
    if (asked !== null) focusIntent.focus(leadRef, { preventScroll: true });
  }, [asked, focusIntent]);

  const title = atlasTaken ? 'buildFromCodeTakenTitle' : reusesExisting ? 'buildFromCodeReuse' : 'buildFromCodeWillCreate';
  const readsNow = atlasTaken || holdsConcepts ? null : agent;
  const sentence = atlasTaken ? 'buildFromCodeAtlasTaken' : holdsConcepts ? 'buildFromCodeSafetyFound' : reusesExisting ? 'buildFromCodeSafetyReuse' : 'buildFromCodeSafety';

  return (
    <Dialog
      open={location !== null}
      onClose={build.reset}
      labelledBy="build-from-code-confirm-title"
      testId="build-from-code-confirm"
      size="md"
      initialFocus="none"
      className="rounded-sheet bg-[color:var(--color-elevated)] p-6"
    >
      <h2
        id="build-from-code-confirm-title"
        className="break-keep text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]"
      >
        {t(title, { project })}
      </h2>
      {failure !== null ? (
        <p
          role="alert"
          data-testid="build-from-code-error"
          data-failure-detail={failure.detail ?? undefined}
          className="mt-1 break-keep text-body text-[color:var(--color-danger-text)]"
        >
          {failure.sentence}
        </p>
      ) : (
        <p data-testid="build-from-code-sentence" className="mt-1 break-keep text-body text-[color:var(--color-text-secondary)]">
          {t(sentence)}
        </p>
      )}

      {location ? <NewFolderPath vaultRoot={location.vaultRoot} projectRoot={location.projectRoot} /> : null}

      {readsNow ? (
        <p data-testid="build-from-code-agent-reads" className="mt-3 break-keep text-body text-[color:var(--color-text-primary)]">
          {t('buildFromCodeAgentReads', {
            agent: readsNow.label,
            provider: agentProvider(readsNow.id) ?? t('buildFromCodeUnknownProvider', { agent: readsNow.label }),
          })}
        </p>
      ) : null}

      {endsTalk ? (
        <p data-testid="build-from-code-ends-talk" className="mt-3 break-keep text-body text-[color:var(--color-text-primary)]">
          {t('buildFromCodeEndsTalk')}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" size="sm" data-testid="build-from-code-cancel" disabled={waiting} onClick={build.reset}>
          {t('buildFromCodeCancel')}
        </Button>
        {offerOpenAsIs || atlasTaken ? (
          <Button
            variant="outline"
            size="sm"
            data-testid="build-from-code-open-as-is"
            disabled={waiting}
            onClick={() => void build.openAsIs()}
            className="min-w-0 max-w-full"
          >
            <span className="truncate">{t('buildFromCodeOpenAsIs', { project })}</span>
          </Button>
        ) : null}
        {atlasTaken ? (
          <Button ref={leadRef} size="sm" data-testid="build-from-code-choose-another" busy={waiting} onClick={() => void build.chooseProject()}>
            {t('buildFromCodeChooseAnother')}
          </Button>
        ) : (
          <Button ref={leadRef} size="sm" data-testid="build-from-code-go" busy={build.stage === 'creating'} disabled={waiting} busyLabel={t('buildFromCodeCreating')} onClick={() => void build.confirm()}>
            {holdsConcepts ? t('buildFromCodeFoundGo') : reusesExisting ? t('buildFromCodeReuseGo') : t(readsNow ? 'buildFromCodeCreateReadGo' : 'buildFromCodeCreateGo')}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

/** The map's folder on one line: the way to the project gives way first, the folder's own name never. */
function NewFolderPath({ vaultRoot, projectRoot }: { vaultRoot: string; projectRoot: string }) {
  const separator = projectRoot.includes('\\') && !projectRoot.includes('/') ? '\\' : '/';
  const project = displayFolderPath(projectRoot);
  const nameAt = project.lastIndexOf(separator) + 1;
  return (
    <code
      data-testid="build-from-code-path"
      title={vaultRoot}
      className="mt-4 flex min-w-0 rounded-card bg-[color:var(--color-canvas)] px-3.5 py-2.5 font-mono text-body text-[color:var(--color-text-secondary)]"
    >
      <span className="min-w-0 truncate whitespace-pre">{project.slice(0, nameAt)}</span>
      <span className="max-w-3/5 shrink-0 truncate whitespace-pre">{project.slice(nameAt)}</span>
      <span className="shrink-0 whitespace-pre">{separator}</span>
      <strong className="shrink-0 whitespace-pre font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {vaultRoot.slice(projectRoot.length + 1)}
      </strong>
    </code>
  );
}
