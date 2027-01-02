import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';

/** What stands chosen on the map: the selected concept, or the saved set shown, by document. */
export interface ChosenConcepts {
  readonly documents: readonly string[];
  /** What the saved set is called; null for a selected concept. */
  readonly setName: string | null;
}

/** What an answer is kept under, so a later opening finds it. */
export interface AnswerRecord {
  readonly projectSlug: string;
  readonly projectUid: string;
  readonly targetSlugs: readonly string[];
  /** The state of the code it was given on, as a digest: over another one it is an older answer. */
  readonly restsOn: string;
}

export interface PanelQuestion {
  /** All the agent reads. */
  readonly text: string;
  /** The request in a person's words, which is all the conversation shows of it. */
  readonly shown: string;
  /** What it is about, by name. */
  readonly label: string;
  /** What its conversation is called. */
  readonly title: string;
  /** Said in that conversation when it would not start. */
  readonly refused: string;
  /** The place in the panel it was asked from, in the panel's own words; its run carries it back. */
  readonly about: string;
  /** The code folder the agent may read for it. */
  readonly sourceRoot: string;
  /** Asked again right before it is sent: false keeps it back. */
  readonly stands: () => Promise<boolean>;
  /** Null when its answer is no more than a line of the conversation. */
  readonly record: AnswerRecord | null;
}

/** The last question asked from the panel, while the agent works on it and until the panel closes. */
export interface QuestionRun {
  readonly about: string;
  /** `refused`: the conversation would not start it, so nothing was sent. `answered`: the conversation has the answer. `stopped`: a person stopped it. `broken`: it ended by itself without its answer. */
  readonly state: 'running' | 'answered' | 'refused' | 'stopped' | 'broken';
  readonly startedAt: number;
  /** It asked for a permission and stands until the person answers in the conversation. */
  readonly waiting: boolean;
  /** Its agent does not start yet: another conversation of the folder is not finished. */
  readonly held: boolean;
  /** The last thing the agent said it was doing. */
  readonly step: { readonly act: string; readonly target: string | null } | null;
  readonly onStop: (() => void) | null;
}

export interface MapAgent {
  /** Null while no agent could answer. */
  readonly label: string | null;
  /** The conversation is working on something else, or waits for the person. */
  readonly busy: boolean;
  readonly run: QuestionRun | null;
  openChat(): void;
  /** Sends a question; its conversation runs while the chat stays closed. Null while no agent could answer. */
  readonly ask: ((question: PanelQuestion) => void) | null;
  /** Puts a text in the chat, not sent. Null while nobody there could answer. */
  readonly draft: ((draft: Pick<PanelQuestion, 'text' | 'label' | 'title'> & { readonly sourceRoot: string | null }) => void) | null;
}

/** All a panel reaches of the map. Concepts are named by document; the open folder it reads from `entities/vault-session`. */
export interface MapSeat {
  /** The concepts of the map, each with its projects. */
  readonly concepts: readonly KnowledgeGraphNode[];
  readonly agent: MapAgent;
  close(): void;
  /** Whether the panel stands again when the person comes back from another screen. It does until this says no. */
  standsOnReturn(stands: boolean): void;
  /** Selects one document on the map, or shows the path from the first to the last. The panel stays open. */
  show(documents: readonly string[]): void;
  /** Opens the search; the concept picked there opens the panel anew, with `kept` handed on to it. */
  chooseAnother(kept: string | null): void;
  /** Closes the panel and opens the relation editor on the two. */
  relate(from: string, to: string): void;
  /** Leaves for the document, ready to write. */
  write(document: string): void;
}

export interface MapPanelProps {
  readonly open: boolean;
  readonly opening: {
    /** One per opening: what the panel keeps lives under it. */
    readonly key: string;
    readonly chosen: ChosenConcepts;
    /** What the opening before handed on through `chooseAnother`. */
    readonly kept: string | null;
  };
  readonly map: MapSeat;
  /** The panel is off the screen: the map takes the focus back. */
  readonly onExited: () => void;
}

/** An action on what is chosen, and the panel it opens at the map's right. One panel stands at a time. */
export interface MapPart<Id extends string> {
  readonly action: {
    readonly labelKey: `${Id}.${string}`;
    /** `row` in the concept's own panel, `chip` beside a saved set. */
    readonly icons: { readonly row: LucideIcon; readonly chip: LucideIcon };
    /** Asked whenever the choice or a document changes, so it reads no more than the documents' fields. */
    offers(chosen: ChosenConcepts, docs: readonly VaultDoc[]): boolean;
    /** What a choice it does not offer lacks, where the person can add it: the action then stands unpressable with these words. */
    lacks?(chosen: ChosenConcepts, docs: readonly VaultDoc[]): `${Id}.${string}` | null;
  };
  /**
   * Loads the panel, since `feature.ts` is read before the first screen. Mounted from its first opening for as long as
   * the map is, so a notice it gave keeps its Undo: once closed, by the person or by another feature's panel, it draws
   * and computes nothing. What it throws, or a load that fails, the map says in its place.
   */
  panel(): Promise<ComponentType<MapPanelProps>>;
  /** Whether a request carries the feature's own question, whose answer is kept however it was sent. */
  keepsAnswerTo?(request: string): boolean;
}

/** What a place of the map draws for a listed feature's action. */
export interface MapFeatureAction {
  readonly id: string;
  /** Its id as the test ids of those places name it. */
  readonly testId: string;
  readonly label: string;
  /** Why it cannot be pressed here. */
  readonly lacks: string | null;
  readonly icons: MapPart<string>['action']['icons'];
  readonly onOpen: () => void;
}
