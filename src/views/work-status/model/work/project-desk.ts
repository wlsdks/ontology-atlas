import type { OwnFolder, StartCommand } from '@/shared/contract/project-terminals';
import type { TerminalSize, Told } from '@/shared/lib/started-work/started-work-link';

import type { StartedPrograms, Startable } from './started-programs';
import { SIZE_BEFORE_SHOWN, type DeskTerminal, type Refusal } from './work-desk';

export interface ProjectTerminal extends DeskTerminal {
  onPrompt(listener: () => void): () => void;
  onKeyTyped(listener: () => void): () => void;
  run(line: string): void;
}

export interface ProjectDeskParts<Shown extends ProjectTerminal> {
  /** What Rust says of the folder of a granted project; no path opens a terminal, only the id told here. */
  read: (folder: string) => Promise<Told<OwnFolder>>;
  openShell: (project: OwnFolder['id'], size: TerminalSize) => Promise<Told<string>>;
  open: (terminal: string) => Shown;
  end: (terminal: string) => Promise<void>;
  programs: StartedPrograms;
}

export interface ProjectTab {
  id: string;
  /** Which of the folder's terminals, given once: closing one renames none of the others. */
  number: number;
}

/** The terminals of one project's own folder. */
export interface ProjectTabs {
  /** `null` until the first answer. */
  start: { id: OwnFolder['id']; folder: string; branch: string | null; commands: readonly StartCommand[] } | null;
  tabs: readonly ProjectTab[];
  shown: string | null;
  /** The terminal under whose prompt the start lines stand. */
  startsIn: string | null;
  isOpening: boolean;
  /** Why the last press opened nothing. */
  refusal: Refusal | null;
}

const NOTHING: ProjectTabs = { start: null, tabs: [], shown: null, startsIn: null, isOpening: false, refusal: null };

/** The terminals in the own folders of the projects, as this page holds them: leaving the screen or choosing another project ends none. */
export function createProjectDesk<Shown extends ProjectTerminal>({ read, openShell, open, end, programs }: ProjectDeskParts<Shown>) {
  let state: Readonly<Record<string, ProjectTabs>> = {};
  const terminals = new Map<string, Shown>();
  const listeners = new Set<() => void>();
  /** The project whose first terminal takes the typing focus as it opens. */
  let wantsFocus: string | null = null;

  const of = (project: string): ProjectTabs => state[project] ?? NOTHING;
  function set(project: string, next: Partial<ProjectTabs>) {
    state = { ...state, [project]: { ...of(project), ...next } };
    for (const listener of listeners) listener();
  }
  const tell = () => {
    state = { ...state };
    for (const listener of listeners) listener();
  };

  function terminal(id: string): Shown {
    const held = terminals.get(id);
    if (held) return held;
    const opened = open(id);
    terminals.set(id, opened);
    opened.onStatus(tell);
    return opened;
  }

  function add(project: string, id: string): ProjectTab[] {
    terminal(id);
    const { tabs } = of(project);
    return [...tabs, { id, number: Math.max(0, ...tabs.map(({ number }) => number)) + 1 }];
  }

  function start(id: string, program: Startable) {
    programs.start(id, program);
    terminal(id).run(program.line);
  }

  async function ask<Value>(project: string, answer: Promise<Told<Value>>): Promise<Value | null> {
    const told = await answer.catch((): { is: 'refused'; why: Refusal } => ({ is: 'refused', why: { is: 'callFailed' } }));
    if (told.is === 'done') return told.value;
    set(project, { refusal: told.why });
    return null;
  }

  const sizeOf = (id: string | null): TerminalSize => {
    if (id === null) return SIZE_BEFORE_SHOWN;
    const { cols, rows } = terminal(id).library;
    return { cols, rows };
  };

  async function openAnother(project: string, { program, hasStartLines }: { program?: Startable; hasStartLines: boolean }) {
    const { start: at, isOpening, shown } = of(project);
    if (at === null || isOpening) return;
    set(project, { isOpening: true, refusal: null });
    const id = await ask(project, openShell(at.id, sizeOf(shown)));
    if (id === null) return set(project, { isOpening: false });
    set(project, { tabs: add(project, id), shown: id, startsIn: hasStartLines ? id : of(project).startsIn, isOpening: false });
    if (hasStartLines) {
      const stop = terminal(id).onKeyTyped(() => {
        stop();
        takeStartLines(project);
      });
    }
    if (program) start(id, program);
    if (!hasStartLines || wantsFocus === project) terminal(id).focus();
    if (wantsFocus === project) wantsFocus = null;
  }

  function takeStartLines(project: string) {
    if (of(project).startsIn !== null) set(project, { startsIn: null });
  }

  /** Reads the folder anew, and finds the terminals that a page before this one left running. `false` where it was not read. */
  async function look(project: string): Promise<boolean> {
    set(project, { refusal: null });
    const told = await ask(project, read(project));
    if (told === null) return false;
    const { id, folder, branch, commands, terminals: running } = told;
    set(project, { start: { id, folder, branch, commands } });
    for (const left of running) {
      if (!of(project).isOpening && !of(project).tabs.some((tab) => tab.id === left)) set(project, { tabs: add(project, left), shown: of(project).shown ?? left });
    }
    return true;
  }

  /** The person came to the folder: the first terminal opens where there is none. */
  async function arrive(project: string) {
    if ((await look(project)) && of(project).tabs.length === 0) await openAnother(project, { hasStartLines: true });
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => state,
    of,
    terminal,
    look,
    arrive,
    openTab: (project: string, program?: Startable) => openAnother(project, { program, hasStartLines: false }),
    /** Runs it in the terminal the start lines stand in. */
    startHere(project: string, program: Startable) {
      const { startsIn } = of(project);
      if (startsIn === null) return;
      takeStartLines(project);
      start(startsIn, program);
      terminal(startsIn).focus();
    },
    takeStartLines,
    choose(project: string, id: string) {
      set(project, { shown: id });
    },
    /** Closing the last one brings the first screen again. */
    async close(project: string, id: string) {
      if (!terminal(id).status().hasEnded) await end(id);
      const { tabs, shown, startsIn } = of(project);
      const at = tabs.findIndex((tab) => tab.id === id);
      if (at < 0) return;
      const left = tabs.filter((tab) => tab.id !== id);
      const next = shown === id ? ((left[at] ?? left.at(-1))?.id ?? null) : shown;
      programs.forget(id);
      set(project, { tabs: left, shown: next, startsIn: startsIn === id ? null : startsIn });
      terminals.get(id)?.close();
      terminals.delete(id);
      if (next === null) {
        wantsFocus = project;
        await openAnother(project, { hasStartLines: true });
      }
    },
    /** The person turned to the folder: what they type goes to its terminal, also one that is only being opened. */
    focus(project: string) {
      const { shown } = of(project);
      if (shown === null) wantsFocus = project;
      else terminal(shown).focus();
    },
    /** Of all projects. */
    running: (): string[] => Object.values(state).flatMap(({ tabs }) => tabs.map(({ id }) => id)).filter((id) => !terminal(id).status().hasEnded),
  };
}

export type ProjectDesk<Shown extends ProjectTerminal> = ReturnType<typeof createProjectDesk<Shown>>;
