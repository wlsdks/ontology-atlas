import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { addProjectByHand, allowAsOne, showFolderSettings, stopLooking, type PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { Dialog, type DialogProps } from '@/shared/ui/surfaces/dialog';

import { NO_TICKS, tick, type Ticks } from '../model/ticks';
import { useFolderLook } from '../model/use-folder-look';
import { windowCase } from '../model/window-case';
import { ChooseProjects } from './ChooseProjects';
import { StoppedAt } from './StoppedAt';

/** A folder whose look is over sooner needs no window that says so. */
const WINDOW_AFTER_MS = 250;

export interface ProjectsWindowProps {
  picked: PickedProjects;
  /** False while it leaves the screen. */
  isOpen: boolean;
  /** Whether opening these of the list, or `null` for the folder as one, ends a conversation an agent works in. */
  endsChats: (paths: readonly string[] | null) => boolean;
  /** Opens the one folder at `path` as today, which Atlas may open now; the window closes first. */
  onOpenAsOne: (path: string) => void;
  /** Opens these of the list; what went wrong, or `null`. */
  onOpenChosen: (paths: readonly string[]) => Promise<string | null>;
  /** Settles once the system's panel is gone. */
  onPickAnother: () => Promise<unknown>;
  onClose: () => void;
}

/**
 * What a picked folder holds, over the screen it was picked from. Nothing on that screen changes before
 * something is opened here.
 */
export function ProjectsWindow({ picked, isOpen, endsChats, onOpenAsOne, onOpenChosen, onPickAnother, onClose }: ProjectsWindowProps) {
  const t = useTranslations('projects.choose');
  const failureSentence = useFailureSentence();
  const { seen, again, refresh } = useFolderLook(isOpen && 'folder' in picked);
  const now = windowCase(picked, seen);
  const [isDue, setDue] = useState(false);
  const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
  const [failure, setFailure] = useState<string | null>(null);
  const isLeaving = useRef(false);
  /** The system's panel is up for another folder, so this one opens by itself no more. */
  const [isPicking, setPicking] = useState(false);
  const isOpenNow = useLatestRef(isOpen && !isPicking);

  useTimeout(() => setDue(true), { after: WINDOW_AFTER_MS });

  const openAsOne = async () => {
    if (isLeaving.current) return;
    isLeaving.current = true;
    setFailure(null);
    const reply = await allowAsOne();
    isLeaving.current = false;
    // Closed meanwhile, or another folder is being picked: nothing opens.
    if (!isOpenNow.current) return;
    if (reply.kind === 'failed') setFailure(failureSentence(reply.failure, t('openFailed')).sentence);
    else onOpenAsOne(reply.value.path);
  };
  const openAsOneRef = useLatestRef(openAsOne);
  const needsNoQuestion = isOpen && !isPicking && now.kind === 'as-one';
  useEffect(() => {
    if (needsNoQuestion) void openAsOneRef.current();
  }, [needsNoQuestion, openAsOneRef]);

  const isRefused = now.kind === 'refused' || ((now.kind === 'list' || now.kind === 'nothing') && now.found.refused > 0);
  const [wasSent, setSent] = useState(false);
  useEffect(() => {
    // They come back from the system's settings: what is allowed now shows without another pick.
    if (!isOpen || !isRefused || !(wasSent || now.kind === 'refused')) return;
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [isOpen, isRefused, wasSent, now.kind, again]);

  /** The rows of a look that goes on, which ticks nothing more by itself once the person chose. */
  const shown = seen.isOver ? null : now.kind === 'list' ? now.found.projects : [];
  const addByHand = async () => {
    setFailure(null);
    try {
      const path = await addProjectByHand(t('addTitle'));
      if (path === null) return;
      setTicks((before) => tick(before, [path], true, shown));
      refresh();
    } catch (error) {
      setFailure(failureSentence(error, t('addFailed')).sentence);
    }
  };
  const pickAnother = async () => {
    setPicking(true);
    await onPickAnother();
    setPicking(false);
  };
  const close = () => {
    void stopLooking();
    onClose();
  };
  const showSettings = () => {
    setSent(true);
    showFolderSettings().catch((error: unknown) => setFailure(failureSentence(error, t('settingsFailed')).sentence));
  };

  const [isPinned, setPinned] = useState(false);
  const isShown = now.kind !== 'as-one' && (isDue || now.kind !== 'looking');
  if (!isPinned && isShown && !seen.isOver && (now.kind === 'looking' || now.kind === 'list')) setPinned(true);
  const folder = 'folder' in picked ? picked.folder : '';
  const role: DialogProps['role'] = now.kind === 'list' || now.kind === 'looking' ? undefined : 'alertdialog';
  return (
    <Dialog
      open={isOpen && (isShown || failure !== null)}
      onClose={close}
      role={role}
      labelledBy="projects-window-title"
      testId="projects-window"
      size="md"
      initialFocus="container"
      className={cn(
        'flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col rounded-sheet bg-[color:var(--color-elevated)] p-0',
        // A window in the middle would push its rows up as it grows.
        isPinned && 'mt-[12dvh] max-h-[calc(88dvh-var(--chrome-inset))] self-start',
      )}
    >
      <CloseButton label={t('close')} onClick={close} className="absolute right-3 top-3" data-testid="projects-window-close" />
      {now.kind === 'list' ? (
        <ChooseProjects
          folder={folder}
          found={now.found}
          isOver={seen.isOver}
          isAnew={'folder' in picked && picked.isAnew === true}
          ticks={ticks}
          onTick={(projects, isOn) => setTicks((before) => tick(before, projects.map(({ path }) => path), isOn, shown))}
          endsChats={endsChats}
          failure={failure}
          onOpen={async (paths) => setFailure(await onOpenChosen(paths))}
          onAdd={() => void addByHand()}
          onStop={() => void stopLooking()}
          onShowSettings={showSettings}
          onPickAnother={() => void pickAnother()}
        />
      ) : (
        <StoppedAt
          key={now.kind}
          folder={folder}
          at={now}
          endsChats={endsChats(null)}
          failure={failure}
          isLooking={!seen.isOver}
          onAgain={'folder' in picked ? again : null}
          onAdd={() => void addByHand()}
          onOpenAsOne={() => void openAsOne()}
          onShowSettings={showSettings}
          onPickAnother={() => void pickAnother()}
        />
      )}
    </Dialog>
  );
}
