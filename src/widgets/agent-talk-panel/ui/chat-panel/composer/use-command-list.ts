import { useId, useMemo, useState, type KeyboardEvent } from 'react';

import { beginsAKnownCommand, commandsFor, EVERYDAY_COMMANDS, firstBegunBy, firstToRun, slashQuery, toWriteWhole, useOwnCommands, type ListedCommand } from '@/features/agent-talk';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { CommandSheetProps } from '@/shared/ui/agent-dock/command-sheet';
import { typedRowId } from '@/shared/ui/agent-dock/typed-sheet';

import type { ChatT } from '../chat-panel-props';

interface CommandListOf {
  t: ChatT;
  program: TalkProgramId;
  agent: string;
  runtimeId: string;
  folder: string | null;
  fixId: string | null;
  draft: string;
  /** The message box has the keyboard and nothing stands in the way of a command. */
  canShow: boolean;
  setDraft: (draft: string) => void;
  run: (command: string) => void;
}

export interface CommandList {
  sheet: CommandSheetProps;
  /** Whether what is typed is, or begins, a command that Atlas knows. */
  isKnown: boolean;
  /** Does what Enter does while the list is open; `false` where what is typed goes out as it stands. */
  enter: () => boolean;
  takesKey: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** What the message box says of the list to whoever hears it. */
  box: { 'aria-autocomplete': 'list'; 'aria-controls'?: string; 'aria-activedescendant'?: string };
}

const GUIDE_OF: Readonly<Record<TalkProgramId, string>> = { 'claude-code': 'CLAUDE.md', codex: 'AGENTS.md' };

/** The list of commands while one is typed: which rows it has, which one Enter runs, and what each key does. */
export function useCommandList({ t, program, agent, runtimeId, folder, fixId, draft, canShow, setDraft, run }: CommandListOf): CommandList {
  const id = useId();
  const typed = slashQuery(draft);
  const own = useOwnCommands(runtimeId, folder, fixId, typed !== null);
  /** The row the person moved to, as long as nothing more is typed. */
  const [moved, setMoved] = useState<{ typed: string; name: string } | null>(null);
  const [isClosed, setIsClosed] = useState(false);
  // Closed with Escape, it stays so until another command is begun.
  if (typed === null && isClosed) setIsClosed(false);

  const all = useMemo<ListedCommand[]>(() => [
    ...EVERYDAY_COMMANDS[program].map((name) => ({ name, what: t(`commandList.what.${name}`, { file: GUIDE_OF[program] }) })),
    ...own,
  ], [own, program, t]);
  const fitting = useMemo(() => (typed === null ? [] : commandsFor(all, typed)), [all, typed]);
  /** What was typed when rows stood last, which the sheet still shows while it goes. */
  const [lastTyped, setLastTyped] = useState('');
  if (typed !== null && fitting.length > 0 && typed !== lastTyped) setLastTyped(typed);
  const shown = useMemo(() => (fitting.length > 0 ? fitting : commandsFor(all, lastTyped)), [all, fitting, lastTyped]);

  const open = canShow && !isClosed && fitting.length > 0;
  const isStillThere = moved !== null && moved.typed === typed && shown.some(({ name }) => name === moved.name);
  const active = typed === null ? null : isStillThere ? moved.name : firstToRun(program, shown, typed);

  const whole = active === null && typed !== null ? toWriteWhole(program, shown, typed) : null;
  const enter = (): boolean => {
    if (!open || (active ?? whole) === null) return false;
    if (active !== null) run(`/${active}`);
    else setDraft(`/${whole}`);
    return true;
  };

  const takesKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || typed === null || isImeComposing(event)) return false;
    const takes = () => {
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    const { key, shiftKey, altKey } = event;
    if (key === 'Escape') {
      setIsClosed(true);
      return takes();
    }
    if (shiftKey || altKey) return false;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const at = shown.findIndex(({ name }) => name === active);
      const to = key === 'ArrowDown' ? Math.min(at + 1, shown.length - 1) : Math.max(at - 1, 0);
      setMoved({ typed, name: shown[to]!.name });
      return takes();
    }
    if (key === 'Tab') {
      const begun = active ?? firstBegunBy(shown, typed) ?? shown[0]!.name;
      setDraft(`/${begun} `);
      return takes();
    }
    if (key !== 'Enter' || (active ?? whole) === null) return false;
    if (!event.repeat) enter();
    return takes();
  };

  return {
    sheet: {
      id, open, commands: shown, active,
      label: t('commandList.label', { agent }),
      foot: whole === null ? t('commandList.foot') : t('commandList.footWrites', { command: `/${whole}` }),
      ruledBefore: typed === '' ? all.slice(EVERYDAY_COMMANDS[program].length).find(({ name }) => !(EVERYDAY_COMMANDS[program] as readonly string[]).includes(name))?.name ?? null : null,
      onRun: (name) => run(`/${name}`),
    },
    isKnown: typed !== null && beginsAKnownCommand(program, all, typed),
    enter,
    takesKey,
    box: { 'aria-autocomplete': 'list', ...(open ? { 'aria-controls': id } : {}), ...(open && active !== null ? { 'aria-activedescendant': typedRowId(id, active) } : {}) },
  };
}
