import type { OwnFolder, StartCommand } from '@/shared/contract/project-terminals';
import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';
import type { TerminalSize, Told } from '@/shared/lib/started-work/started-work-link';

import type { StartedPrograms, Startable } from './started-programs';
import type { Refusal } from './start-boxes';
import { SIZE_BEFORE_SHOWN } from './task-terminals';
import type { DeskTerminal } from './work-desk';

export interface ProjectTerminal extends DeskTerminal {
  forgoFocus(): void;
  onPrompt(listener: () => void): () => void;
  onKeyTyped(listener: () => void): () => void;
  onSent(listener: (text: string) => void): () => void;
  run(line: string, may?: Promise<boolean>): Promise<boolean>;
}

export interface ProjectDeskParts<Shown extends ProjectTerminal> {
  /** What Rust says of the folder of a granted project; no path opens a terminal, only the id told here. */
  read: (folder: string) => Promise<Told<OwnFolder>>;
  openShell: (project: OwnFolder['id'], size: TerminalSize) => Promise<Told<string>>;
  open: (terminal: string) => Shown;
  end: (terminal: string) => Promise<void>;
  /** `null` where the system does not say. */
  runsProgram: (terminal: string) => Promise<boolean | null>;
  /** The numbers of the programs in each terminal of any project's own folder. */
  programsThere: () => Promise<ReadonlyMap<string, readonly number[]>>;
  programs: StartedPrograms;
  /** With nobody looking nothing is asked at rest: `askWhatRuns` is called as the window shows again, and at Quit. */
  isHidden: () => boolean;
}

export interface ProjectTab {
  id: string;
  /** Which of the folder's terminals, given once: closing one renames none of the others. */
  number: number;
}

/** The terminals of one project's own folder. */
export interface ProjectTabs {
  /** `null` until the first answer. */
  start: { id: OwnFolder['id']; folder: string; branch: string | null; commands: readonly StartCommand[]; isAccountUnknown: boolean } | null;
  tabs: readonly ProjectTab[];
  shown: string | null;
  /** The terminal under whose prompt the start lines stand. */
  startsIn: string | null;
  isOpening: boolean;
  /** Why the last press opened nothing. */
  refusal: Refusal | null;
}

/** What may start a program: Enter, and the keys beside it that a shell takes for one. */
const STARTS = /[\r\n\x0f]/;
/** Typing rests so long before it is asked what runs, and a line has reached the shell by then. */
const ASKED_AFTER_MS = 1000;
/** While something runs it is asked again, so that what ended is no longer counted. */
const ASKED_AGAIN_MS = 5000;

const NOTHING: ProjectTabs = { start: null, tabs: [], shown: null, startsIn: null, isOpening: false, refusal: null };

/** The terminals in the own folders of the projects, as this page holds them: leaving the screen or choosing another project ends none. */
export function createProjectDesk<Shown extends ProjectTerminal>({ read, openShell, open, end, runsProgram, programsThere, programs, isHidden }: ProjectDeskParts<Shown>) {
  let state: Readonly<Record<string, ProjectTabs>> = {};
  const terminals = new Map<string, Shown>();
  const listeners = new Set<() => void>();
  /** The project whose first terminal takes the typing focus as it opens. */
  let wantsFocus: string | null = null;
  /** The project whose own folder fills the page; at its foot otherwise. */
  let large: string | null = null;
  /** The terminals in which something may run; only a clear no takes one out. */
  const busy = new Set<string>();
  let cancelAsk: CancelDelay | undefined;
  /** Closed here: an answer read before the close still names them. */
  const closed = new Set<string>();
  /** How many terminals open in each project now. */
  const opening = new Map<string, number>();
  /** What the place of each project's first terminal holds. */
  const firstSizes = new Map<string, TerminalSize>();
  let there: ReadonlyMap<string, readonly number[]> = new Map();

  const of = (project: string): ProjectTabs => state[project] ?? NOTHING;
  function set(project: string, next: Partial<ProjectTabs>) {
    state = { ...state, [project]: { ...of(project), ...next } };
    for (const listener of listeners) listener();
  }
  const tell = () => {
    state = { ...state };
    for (const listener of listeners) listener();
  };

  const projectWith = (id: string): string | null => Object.keys(state).find((project) => of(project).tabs.some((tab) => tab.id === id)) ?? null;
  const isLive = (id: string) => !terminal(id).status().hasEnded;

  function askLater(afterMs: number) {
    cancelAsk?.();
    cancelAsk = afterRest(() => {
      if (!isHidden()) void askWhatRuns();
    }, afterMs);
  }

  /** Asks each terminal whether a program runs in it. */
  async function askWhatRuns() {
    const before = [...busy];
    await Promise.all([...terminals.keys()].filter(isLive).map(async (id) => {
      if (await runsProgram(id).then((runs) => runs === false, () => false)) busy.delete(id);
      else if (terminals.has(id)) busy.add(id);
    }));
    if (busy.size !== before.length) tell();
    // What ran there may have changed the branch.
    const rests = before.filter((id) => terminals.has(id) && !busy.has(id));
    await Promise.all(Object.keys(state).filter((project) => of(project).tabs.some(({ id }) => rests.includes(id))).map(seeBranch));
    if ([...busy].some((id) => terminals.has(id) && isLive(id))) askLater(ASKED_AGAIN_MS);
  }

  function terminal(id: string): Shown {
    const held = terminals.get(id);
    if (held) return held;
    const opened = open(id);
    terminals.set(id, opened);
    opened.onStatus(tell);
    // Until it is known, as its startup files may run something.
    busy.add(id);
    askLater(ASKED_AFTER_MS);
    opened.onSent((text) => {
      if (STARTS.test(text) && !busy.has(id)) {
        busy.add(id);
        tell();
      }
      askLater(ASKED_AFTER_MS);
    });
    return opened;
  }

  function add(project: string, id: string): ProjectTab[] {
    terminal(id);
    const { tabs } = of(project);
    return [...tabs, { id, number: Math.max(0, ...tabs.map(({ number }) => number)) + 1 }];
  }

  /** Answers whether it was typed. */
  async function start(id: string, program: Startable, may?: Promise<boolean>): Promise<boolean> {
    programs.start(id, program);
    const isTyped = await terminal(id).run(program.line, may);
    if (!isTyped) programs.forget(id);
    return isTyped;
  }

  const orRefused = <Value>(answer: Promise<Told<Value>>) => answer.catch((): { is: 'refused'; why: Refusal } => ({ is: 'refused', why: { is: 'callFailed' } }));

  async function ask<Value>(project: string, answer: Promise<Told<Value>>): Promise<Value | null> {
    const told = await orRefused(answer);
    if (told.is === 'done') return told.value;
    set(project, { refusal: told.why });
    return null;
  }

  const sizeOf = (project: string, id: string | null): TerminalSize => {
    if (id === null) return firstSizes.get(project) ?? SIZE_BEFORE_SHOWN;
    const { cols, rows } = terminal(id).library;
    return { cols, rows };
  };

  async function openAnother(project: string, { program, hasStartLines }: { program?: Startable; hasStartLines: boolean }): Promise<string | null> {
    const { start: at, shown } = of(project);
    if (at === null) return null;
    opening.set(project, (opening.get(project) ?? 0) + 1);
    set(project, { isOpening: true, refusal: null });
    const id = await ask(project, openShell(at.id, sizeOf(project, shown)));
    opening.set(project, opening.get(project)! - 1);
    const isOpening = opening.get(project)! > 0;
    if (id === null) {
      set(project, { isOpening });
      return null;
    }
    set(project, { tabs: add(project, id), shown: id, startsIn: hasStartLines ? id : of(project).startsIn, isOpening });
    if (hasStartLines) {
      const stop = terminal(id).onKeyTyped(() => {
        stop();
        takeStartLines(project);
      });
    }
    if (program) void start(id, program);
    if (!hasStartLines || wantsFocus === project) terminal(id).focus();
    if (wantsFocus === project) wantsFocus = null;
    // Since the last look the account may have become one that cannot be read, which the tab then says.
    if (!hasStartLines) void look(project);
    return id;
  }

  function takeStartLines(project: string) {
    if (of(project).startsIn !== null) set(project, { startsIn: null });
  }

  /** Reads the folder anew, and finds the terminals that a page before this one left running. `null` where it was not read. */
  async function look(project: string): Promise<OwnFolder | null> {
    set(project, { refusal: null });
    const told = await ask(project, read(project));
    if (told === null) return null;
    const { id, folder, branch, commands, isAccountUnknown, terminals: running } = told;
    set(project, { start: { id, folder, branch, commands, isAccountUnknown } });
    for (const { terminal: left } of running) {
      if (!closed.has(left) && !of(project).isOpening && !of(project).tabs.some((tab) => tab.id === left)) set(project, { tabs: add(project, left), shown: of(project).shown ?? left });
    }
    return told;
  }

  /** The branch of a project read before, as it is now: the word on the page stands until another comes. */
  async function seeBranch(project: string): Promise<void> {
    const told = await orRefused(read(project));
    const { start } = of(project);
    if (told.is === 'done' && start !== null && start.branch !== told.value.branch) set(project, { start: { ...start, branch: told.value.branch } });
  }

  function drop(project: string, id: string) {
    const { tabs, shown, startsIn } = of(project);
    const at = tabs.findIndex((tab) => tab.id === id);
    if (at < 0) return;
    const left = tabs.filter((tab) => tab.id !== id);
    programs.forget(id);
    set(project, { tabs: left, shown: shown === id ? ((left[at] ?? left.at(-1))?.id ?? null) : shown, startsIn: startsIn === id ? null : startsIn, refusal: null });
    terminals.get(id)?.close();
    terminals.delete(id);
    busy.delete(id);
    closed.add(id);
  }

  /** The person came to the folder: a terminal that runs is in front, a new one where there is none. The one whose end they saw goes. */
  async function arrive(project: string, firstSize: TerminalSize = SIZE_BEFORE_SHOWN) {
    firstSizes.set(project, firstSize);
    const { shown } = of(project);
    if (shown !== null && !isLive(shown)) drop(project, shown);
    const left = of(project);
    if (left.shown !== null && !isLive(left.shown)) set(project, { shown: left.tabs.find(({ id }) => isLive(id))?.id ?? left.shown });
    if (!(await look(project)) || of(project).isOpening || of(project).tabs.some(({ id }) => isLive(id))) return;
    await openAnother(project, { hasStartLines: true });
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => state,
    of,
    terminal,
    large: () => large,
    /** The same terminals, over the whole page or at its foot again. */
    enlarge(project: string | null) {
      if (large === project) return;
      large = project;
      tell();
    },
    look,
    /** For the word under a project's name. */
    seeStart: (project: string) => (of(project).start === null ? look(project) : seeBranch(project)),
    arrive,
    /** Answers the terminal; `null` where none opened. */
    openTab: (project: string, program?: Startable) => openAnother(project, { program, hasStartLines: false }),
    /** Runs it in the terminal the start lines stand in. */
    async startHere(project: string, program: Startable) {
      const { startsIn } = of(project);
      if (startsIn === null) return;
      takeStartLines(project);
      terminal(startsIn).focus();
      // Only Claude Code has accounts here, and the shell keeps the one it was opened on.
      if (program.agent !== 'claudeCode') return void start(startsIn, program);
      const now = look(project);
      const isOnAccount = now.then((told) => told?.terminals.some(({ terminal: id, isOnAccount }) => id === startsIn && isOnAccount) ?? false);
      if (!(await start(startsIn, program, isOnAccount)) && (await now) !== null && !(await isOnAccount)) await openAnother(project, { program, hasStartLines: false });
    },
    takeStartLines,
    choose(project: string, id: string) {
      set(project, { shown: id });
    },
    /** Closing the last one brings the first screen again. */
    async close(project: string, id: string) {
      if (isLive(id)) await end(id);
      drop(project, id);
      if (of(project).shown === null) {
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
    /** The person went on in the list, so a terminal still being opened takes no keyboard from there. */
    forgoFocus() {
      wantsFocus = null;
      for (const held of terminals.values()) held.forgoFocus();
    },
    /** Of all projects, those in which a program runs or it cannot be told. */
    running: (): string[] => Object.values(state).flatMap(({ tabs }) => tabs.map(({ id }) => id)).filter((id) => busy.has(id) && isLive(id)),
    askWhatRuns,
    /** Reads anew which programs run in which terminal. */
    async seePrograms() {
      const now = await programsThere();
      const isSame = now.size === there.size && [...now].every(([id, programs]) => there.get(id)?.join() === programs.join());
      if (isSame) return;
      there = now;
      tell();
    },
    /** As last read; another map once something in it changed. */
    programsSeen: () => there,
    /** The project whose folder this terminal stands in; `null` where no tab holds it. */
    projectWith,
    /** The tab in which the program of this number runs, as an agent of the list of sessions; `null` where no tab holds it. */
    tabOf(program: number): { project: string; id: string } | null {
      const terminal = [...there].find(([, programs]) => programs.includes(program))?.[0];
      const project = terminal ? projectWith(terminal) : null;
      return terminal && project !== null ? { project, id: terminal } : null;
    },
  };
}
