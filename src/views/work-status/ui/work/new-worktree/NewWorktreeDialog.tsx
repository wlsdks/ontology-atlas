import { useEffect, useId, useRef, useState } from 'react';

import { newWorktreeWindow, type AskedWorktree } from '@/shared/lib/work-status/new-worktree-window';
import { Dialog } from '@/shared/ui/surfaces/dialog';

import { NEW_TASK } from '../../../model/work/start-boxes';
import { workDesk } from '../desk';
import { DeskForm, type DeskFormProps } from './DeskForm';

export interface NewWorktreeDialogProps extends DeskFormProps {
  isOpen: boolean;
  /** The branch another screen wants in it, from `repository`. */
  asked?: AskedWorktree | null;
  /** The screen behind shows tasks, so the window goes as soon as this one is listed; elsewhere it stays until the worktree is made. */
  showsTasks: boolean;
  onExited?: () => void;
}

/** A new worktree over whichever screen the person is on. What they wrote stays for the next time until a worktree is made of it. */
export function NewWorktreeDialog({ isOpen, onExited, ...parts }: NewWorktreeDialogProps) {
  const titleId = useId();
  return (
    <Dialog open={isOpen} onClose={newWorktreeWindow.close} size="form" labelledBy={titleId} initialFocus="none" testId="new-worktree" onExited={onExited} className="border-[color:var(--color-border-strong)] p-7">
      <Opened titleId={titleId} {...parts} />
    </Dialog>
  );
}

function Opened({ asked = null, showsTasks, onTask, ...parts }: Omit<NewWorktreeDialogProps, 'isOpen' | 'onExited'> & { titleId: string }) {
  const [openedAtMs] = useState(() => Date.now());
  const askedAtOpening = useRef(asked);
  useEffect(() => {
    const { current: wanted } = askedAtOpening;
    if (wanted === null) return undefined;
    workDesk.editBox(NEW_TASK, { project: null, branch: wanted.branch, startsFrom: { kind: 'branch', reference: `refs/heads/${wanted.startsFrom}` }, goesOnWith: null, preview: null, newBranch: null, refusal: null });
    // The next window may be of another repository, where the branch and its start mean something else.
    return () => {
      if (workDesk.read().boxes[NEW_TASK]?.isStarting !== true) workDesk.editBox(NEW_TASK, { branch: null, startsFrom: null, preview: null, newBranch: null });
    };
  }, []);
  const onListed = (id: string) => {
    newWorktreeWindow.close();
    onTask(id);
  };
  return <DeskForm {...parts} onTask={onTask} onListed={showsTasks ? onListed : undefined} presses={1} onClose={newWorktreeWindow.close} nowMs={openedAtMs} />;
}
