import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';

/** A project of the list of Work, by the path of its folder. */
export interface ListedProject {
  readonly path: string;
  readonly name: string;
}

/** A box of the feature's own that holds projects. Its head stands in their line, and its projects right under it. */
export interface ProjectBox {
  /** Of its head, in the line and as the `data-row-button` the keyboard finds it by; unlike any path. */
  readonly key: string;
  /** By path, in its order, also those that are not open now. */
  readonly projects: readonly string[];
  /** The projects of a folded box are not in the line. */
  readonly isFolded: boolean;
}

/** In the box `into`, or in none, right after the project `after`, or first. */
export interface ProjectPlace {
  readonly into: string | null;
  readonly after: string | null;
}

/** All that what a feature draws reaches of the list. A key is that of a box; a project is named by its path. */
export interface ProjectList {
  /** A project with its rows, as it stands outside any box. */
  project(path: string): ReactNode;
  sign(project: ListedProject): ReactNode;
  glyph(standing: 'waits' | 'works'): ReactNode;
  /** A field that stands open in the place of a name. The list's, since its words come with this screen and a feature's with the first. */
  nameField(field: { readonly name: string; readonly label: string; readonly testId: string; readonly onSave: (name: string) => void; readonly onClosed: () => void }): ReactNode;
  /** How many agents in these projects wait for the person, and how many work; whether what is open is one of theirs. */
  tallyOf(paths: readonly string[]): { readonly waiting: number; readonly working: number; readonly holdsOpen: boolean };
  /** The line the projects and the heads stand in, while a project is dragged along it. */
  readonly line: {
    /** For the head of a box, which a dragged project passes. */
    refOf(key: string): (node: HTMLElement | null) => (() => void) | undefined;
    offsetOf(key: string): number;
    readonly draggedKey: string | null;
  };
  /** The menu of a box: at the pointer or the row, or from a button, which closes it again. */
  readonly menu: {
    isOpenFor(key: string): boolean;
    open(key: string, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>): void;
    toggle(key: string, opener: HTMLElement): void;
  };
  /** Gives the keyboard to the row of a box now. */
  focus(key: string): void;
  /** Gives it to a box or a project, or to the first project, once what changes now is drawn, which may take its row out of the page. */
  focusOnceDrawn(row: { readonly box: string } | { readonly project: string } | null): void;
  /** Tells a screen reader where one of several stands now; `place` counts from 1. */
  tellPlace(name: string, place: number, count: number): void;
}

/** A box with the projects of it that are shown; an empty one is shown too. */
export interface ShownBox {
  readonly key: string;
  readonly projects: readonly ListedProject[];
}

/** What a row of a menu does: the menu closes, the keyboard goes back, and then `act` runs, which may move it on. */
export type MenuChoice = (act: () => void) => () => void;

/** What the feature puts among the projects of the list, drawn anew with it. */
export interface ProjectBoxes {
  /** In their order, after the projects of none. */
  readonly boxes: readonly ProjectBox[];
  /** A project was moved by the pointer, the keys or `putLast`. It leaves the box it stood in. */
  put(path: string, place: ProjectPlace): void;
  /** What a screen reader is told of a move, before it is made; `null` leaves it to the list, which tells the place. */
  told(project: ListedProject, into: string | null): string | null;
  draw(shown: readonly ShownBox[], list: ProjectList): ReactNode;
  /** The menu a right-click or the menu key opens on a project and on a box; `null` opens none. */
  readonly menu: {
    readonly label: string;
    ofProject(path: string, choose: MenuChoice, putLast: (into: string | null) => void): ReactNode;
    ofBox(box: ShownBox, choose: MenuChoice, list: ProjectList): ReactNode;
  } | null;
  /** A row in the list's own options, where the projects stand grouped. */
  option(close: () => void): ReactNode;
}

/**
 * A feature's place in the list of Work. Its hook runs in the list itself, so what it throws the whole screen says:
 * read what is kept so that a damaged value reads as none.
 */
export interface ListPart {
  useBoxes(): ProjectBoxes;
}
