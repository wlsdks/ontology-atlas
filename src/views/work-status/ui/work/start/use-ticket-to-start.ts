import { useEffect, useEffectEvent } from 'react';
import { useTranslations } from 'use-intl';

import { ticketToStart } from '@/shared/lib/started-work/ticket-to-start';
import { useToast } from '@/shared/ui/toast/toast';

import { boxOf, NEW_TASK, type StartBox } from '../../../model/work/start-boxes';
import type { DeskState } from '../../../model/work/work-desk';

/**
 * Puts the ticket pressed in Tickets into the box of a new task, and starts nothing. `begin` opens that box for a
 * project and says which folder it stands for there. What the person had written can be put back.
 */
export function useTicketToStart(desk: { read: () => DeskState; editBox: (key: string, change: Partial<StartBox>) => void }, begin: (repository: string) => string): void {
  const t = useTranslations('workStatus.startWork.start');
  const ofUndo = useTranslations('workStatus.startWork.keep');
  const toast = useToast();
  const arrive = useEffectEvent(() => {
    const ticket = ticketToStart.take();
    if (ticket === null) return;
    const before = boxOf(desk.read().boxes, NEW_TASK);
    const project = begin(ticket.repository);
    const text = t('takeWords', { ticket: ticket.number, title: ticket.title });
    desk.editBox(NEW_TASK, { text, takes: { ticket: ticket.number, repository: ticket.repository, project }, goesOnWith: null, preview: null });
    if (before.text.trim() === '' || before.text === text) return;
    const putBack = () => {
      const now = boxOf(desk.read().boxes, NEW_TASK);
      if (now.id === before.id && now.text === text && !now.isStarting) desk.editBox(NEW_TASK, { ...before, preview: null });
    };
    toast.show(t('wordsReplaced', { ticket: ticket.number }), 'info', { label: ofUndo('undo'), onClick: putBack, undoes: true });
  });
  useEffect(() => arrive(), []);
}
