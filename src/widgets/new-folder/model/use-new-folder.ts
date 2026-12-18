import { useCallback, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useLocalVault, useVaultCreateFlow } from '@/entities/vault-session';
import { useBuildFromCode, type ProjectVaultLocation } from '@/features/first-run-starter';
import { useFailureSentence, type FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import type { StarterShape } from '@/shared/lib/vault-folder/folder-contents';
import { useToast } from '@/shared/ui/toast/toast';

import { useCodeProjectHandoff } from './use-code-project-handoff';
import { useNamedHomeStart } from './use-named-home-start';

/** What an empty folder starts with: the Holds control's three values. */
export type NewFolderHolds = 'map' | 'wiki' | 'both';

/** The two kinds that take a location; Code's location is its project. */
export type NewFolderPlacedKind = 'organization' | 'empty';

/** Where a placed kind is made: `~/Ontology Atlas/<name>` with no picker, or a picked empty folder under its own name. */
export type NewFolderPlace = 'home' | 'choose';

const HOLDS_SHAPE: Record<NewFolderHolds, StarterShape> = {
  map: { map: true, wiki: false, organization: false },
  wiki: { map: false, wiki: true, organization: false },
  both: { map: true, wiki: true, organization: false },
};
const ORGANIZATION_SHAPE: StarterShape = { map: false, wiki: false, organization: true };

export function newFolderShape(kind: NewFolderPlacedKind, holds: NewFolderHolds): StarterShape {
  return kind === 'organization' ? ORGANIZATION_SHAPE : HOLDS_SHAPE[holds];
}

/**
 * The three ways to make a folder, held by a host that outlives the steps: the first-run screen,
 * or the shell behind the switcher's New dialog, which closes before a picker or the code confirm
 * opens. Later outcomes go through a toast, because the screen that pressed is gone by then.
 * `onCodeCreated` runs once a code project's `atlas` folder opened.
 */
export function useNewFolder({ onCodeCreated }: { onCodeCreated?: (location: ProjectVaultLocation) => void } = {}) {
  const t = useTranslations('vaultSwitch.new');
  const locale = useLocale();
  const toast = useToast();
  const failureSentence = useFailureSentence();
  const vault = useLocalVault('status');
  const showToast = toast.show;
  const starterFailed = useCallback(
    (error: unknown) => showToast(failureSentence(error, t('starterFailed')).sentence, 'error'),
    [showToast, failureSentence, t],
  );
  const homeCreated = useCallback(
    (path: string) => showToast(t('homeToast', { path }), 'success'),
    [showToast, t],
  );
  const { handleCreate, scaffolding, actionError, setActionError } = useVaultCreateFlow(vault, locale, { starterFailed });
  const { start: startInHome, busy: homeBusy, actionError: homeError } = useNamedHomeStart(vault, locale, {
    created: homeCreated,
    starterFailed,
  });
  const { prepare, handoff } = useCodeProjectHandoff();
  const codeHandoff = useCallback(
    (location: ProjectVaultLocation) => {
      onCodeCreated?.(location);
      handoff(location);
    },
    [onCodeCreated, handoff],
  );
  const codeProject = useBuildFromCode({ openRecord: vault.openRecent, handoff: codeHandoff });
  const { chooseProject } = codeProject;

  /* Code explains what it will do before any picker opens; Continue is the press that picks. */
  const [codeExplaining, setCodeExplaining] = useState(false);
  const explainCode = useCallback(() => setCodeExplaining(true), []);
  const cancelCode = useCallback(() => setCodeExplaining(false), []);
  const chooseCode = useCallback(() => {
    setCodeExplaining(false);
    setActionError(null);
    prepare();
    void chooseProject();
  }, [setActionError, prepare, chooseProject]);

  const create = useCallback(
    (kind: NewFolderPlacedKind, holds: NewFolderHolds, place: NewFolderPlace, name: string) => {
      const shape = newFolderShape(kind, holds);
      if (place === 'home') void startInHome(shape, name);
      else void handleCreate(shape);
    },
    [startInHome, handleCreate],
  );

  const codeChoosing = codeProject.stage === 'choosing';
  const busy = scaffolding || homeBusy || codeChoosing || codeProject.stage === 'creating';

  /*
   * Hooks hand over codes, never thrown English. Only `sentence` renders; `detail` reaches only
   * the data-failure-detail attribute.
   */
  const failure: FailureCopy | null =
    codeProject.location === null && codeProject.errorText !== null
      ? failureSentence(codeProject.errorText, t('codeFailed'))
      : homeError !== null
        ? failureSentence(homeError, t('failed'))
        : actionError !== null
          ? failureSentence(actionError, t('failed'))
          : null;

  return {
    /** The explainer is up: Continue runs `chooseCode`, Cancel `cancelCode`. */
    codeExplaining,
    explainCode,
    cancelCode,
    chooseCode,
    create,
    /** The confirm dialog's state; the host renders `BuildFromCodeConfirmDialog` with it. */
    codeProject,
    busy,
    codeChoosing,
    homeBusy,
    scaffolding,
    failure,
    clearFailure: setActionError,
  };
}

export type NewFolderFlow = ReturnType<typeof useNewFolder>;
