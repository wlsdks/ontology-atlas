import { useId, useState } from 'react';

import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import { Dialog } from '@/shared/ui/surfaces/dialog';

import { DeskForm, type DeskFormProps } from './DeskForm';

export interface NewWorktreeDialogProps extends DeskFormProps {
  isOpen: boolean;
  /** The screen behind shows tasks, so the window goes as soon as this one is listed; elsewhere it stays until the worktree is made. */
  showsTasks: boolean;
  onExited?: () => void;
}

/** A new worktree over whichever screen the person is on. What they wrote stays for the next time until a worktree is made of it. */
export function NewWorktreeDialog({ isOpen, onExited, ...parts }: NewWorktreeDialogProps) {
  const titleId = useId();
  return (
    <Dialog open={isOpen} onClose={newWorktreeWindow.close} size="form" labelledBy={titleId} initialFocus="none" testId="new-worktree" onExited={onExited} className="border-[color:var(--color-border-strong)] p-0">
      <Opened titleId={titleId} {...parts} />
    </Dialog>
  );
}

function Opened({ showsTasks, onTask, ...parts }: Omit<NewWorktreeDialogProps, 'isOpen' | 'onExited'> & { titleId: string }) {
  const [openedAtMs] = useState(() => Date.now());
  const onListed = (id: string) => {
    newWorktreeWindow.close();
    onTask(id);
  };
  return <DeskForm {...parts} onTask={onTask} onListed={showsTasks ? onListed : undefined} presses={1} onClose={newWorktreeWindow.close} nowMs={openedAtMs} />;
}
