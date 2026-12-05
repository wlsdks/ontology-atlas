import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The automation files of the opened folder (`src-tauri/src/automations.rs`). Every value here is
 * what the crate `automation-flow` computes: the judged automation, its layout order and the parts
 * of its sentence, or its refusals. The screen words them and computes no rule of its own.
 */

export type AutomationFolderKind = 'organization' | 'codebase';

/** A text field: literal text and picks of earlier blocks' results, in order. */
export type AutomationText = Array<{ literal: string } | { pick: string }>;

export interface TimeOfDay {
  hour: number;
  minute: number;
}

export type DayOfWeek = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export type Schedule =
  | { every: 'hour' }
  | { every: 'day'; at: TimeOfDay }
  | { every: 'weekday'; at: TimeOfDay }
  | { every: 'week'; on: DayOfWeek; at: TimeOfDay };

export type StartWhen =
  | { choice: 'atSetTimes'; schedule: Schedule }
  | { choice: 'sourceArrives' }
  | { choice: 'promiseNearsDue'; days: number }
  | { choice: 'accountsDiffer' }
  | { choice: 'measureMovesAway' }
  | { choice: 'commitLands'; branch: string }
  | { choice: 'conceptCodeChanged' }
  | { choice: 'pathChanges'; path: string }
  | { choice: 'byHand' }
  | { choice: 'automationFinished'; automation: string }
  | { choice: 'fetchFoundNew'; automation: string };

export type ReadWhat =
  | { choice: 'newSources' }
  | { choice: 'recordAround' }
  | { choice: 'process'; process: string }
  | { choice: 'goalMeasures'; goal: string }
  | { choice: 'changedFiles' }
  | { choice: 'changedConcepts' }
  | { choice: 'conceptAndNeighbours'; concept: string }
  | { choice: 'wikiDocuments' }
  | { choice: 'namedFile'; file: string }
  | { choice: 'fetched'; from: string };

export type BranchTest =
  | { choice: 'listEmpty'; subject: string }
  | { choice: 'listLongerThan'; subject: string; count: number }
  | { choice: 'differsFromRecord'; subject: string }
  | { choice: 'pastDue'; subject: string }
  | { choice: 'textHolds'; subject: string; word: string }
  | { choice: 'conceptStale'; subject: string }
  | { choice: 'checkFailed'; subject: string };

export type MakeWhat =
  | { choice: 'deliverableDraft'; title: AutomationText }
  | { choice: 'recordProposals' }
  | { choice: 'todayLine' }
  | { choice: 'reviewProposal' }
  | { choice: 'accurateStamp' }
  | { choice: 'wikiDraft'; title: AutomationText }
  | { choice: 'markdownFile'; folder: string; name: AutomationText };

export type ConnectStep =
  | { action: 'fetch'; service: string; from: string }
  | { action: 'send'; service: string; to: string; text: AutomationText; tries: number }
  | { action: 'sendToAddress'; connection: string; text: AutomationText; tries: number };

export type AutomationStep =
  | { kind: 'start'; when: StartWhen }
  | { kind: 'read'; what: ReadWhat }
  | { kind: 'branch'; test: BranchTest }
  | { kind: 'forEach'; over: string; cap: number }
  | { kind: 'aiStep'; title: string; bot: string | null; result: 'text' | 'list'; instruction: string }
  | { kind: 'make'; what: MakeWhat; content: AutomationText }
  | { kind: 'askMe'; question: AutomationText }
  | ({ kind: 'connect' } & ConnectStep);

export type AutomationExit = 'next' | 'yes' | 'no' | 'body' | 'after';

export interface Automation {
  title: string;
  notes: string;
  blocks: Array<{ id: string; step: AutomationStep }>;
  lines: Array<{ from: string; exit: AutomationExit; to: string }>;
}

export interface AutomationLayout {
  /** Left to right; each layer top to bottom. */
  layers: string[][];
}

export type SendTo = { via: 'service'; service: string; to: string } | { via: 'connection'; connection: string };

export type WayPart =
  | { part: 'made'; block: string; what: MakeWhat; asksFirst: boolean; forEach: string | null }
  | { part: 'sent'; block: string; to: SendTo; asksFirst: boolean; forEach: string | null }
  | { part: 'branch'; block: string };

export interface AutomationSentence {
  start: { block: string; when: StartWhen } | null;
  reads: Array<{ block: string; what: ReadWhat }>;
  aiSteps: Array<{ block: string; title: string; bot: string | null }>;
  ends: WayPart[];
  branches: Array<{ block: string; test: BranchTest; yes: WayPart[]; no: WayPart[] }>;
}

/** The file's key, as written in the file (`id`, `to`, `question`, ...). */
export type AutomationField = string;

/** One reason a file is not an automation; the screen words each `refusal` in the person's locale. */
export type AutomationRefusal =
  | { refusal: 'unreadable'; reason: 'notUtf8' | 'noFrontmatter' | 'neverCloses' | 'notYaml' | 'notAMap' | 'tooLarge' | 'anchorOrAlias' | 'tooDeep' | 'severalDocuments' }
  | { refusal: 'unknownKey'; key: string }
  | { refusal: 'missingTitle' }
  | { refusal: 'notAList'; key: string }
  | { refusal: 'tooManyBlocks'; most: number }
  | { refusal: 'blockNotAMap'; index: number }
  | { refusal: 'missingId'; index: number }
  | { refusal: 'malformedId'; index: number; id: string }
  | { refusal: 'repeatedId'; block: string }
  | { refusal: 'unknownKind'; block: string; kind: string | null }
  | { refusal: 'unknownField'; block: string; field: string }
  | {
      refusal:
        | 'missingField'
        | 'fieldNotText'
        | 'invalidValue'
        | 'pickNotAllowed'
        | 'addressInFile'
        | 'addressNotPublic'
        | 'folderNotWritable'
        | 'malformedPick'
        | 'notOnePick'
        | 'destinationIsPick';
      block: string;
      field: AutomationField;
    }
  | { refusal: 'pickWrongShape'; block: string; field: AutomationField; pick: string; needs: 'text' | 'list' | null }
  | { refusal: 'unknownChoice' | 'choiceForOtherFolder'; block: string; field: AutomationField; choice: string }
  | { refusal: 'malformedLine' | 'repeatedLine'; index: number }
  | { refusal: 'lineToUnknownBlock'; index: number; id: string }
  | { refusal: 'exitNotOnBlock' | 'exitUsedTwice'; block: string; exit: AutomationExit }
  | { refusal: 'noStart' }
  | { refusal: 'moreThanOneStart'; blocks: string[] }
  | { refusal: 'lineIntoStart' | 'unreached' | 'cycle' | 'missingInstruction'; block: string }
  | { refusal: 'entersForEachBody'; block: string; forEach: string }
  | { refusal: 'notAnEnd'; block: string; next: string }
  | { refusal: 'pickNamesUnknownBlock'; block: string; field: AutomationField; pick: string }
  | { refusal: 'pickNotBefore'; block: string; field: AutomationField; pick: string }
  | { refusal: 'notAFetch'; block: string; pick: string }
  | { refusal: 'sectionNoBlockOwns' | 'repeatedSection' | 'unclosedFence'; heading: string };

export type AutomationAnswer =
  | { state: 'judged'; automation: Automation; layout: AutomationLayout; sentence: AutomationSentence }
  | { state: 'refused'; refusals: AutomationRefusal[]; more: number }
  | { state: 'notRead' };

export interface ListedAutomation {
  /** `automations/<name>.md`. */
  path: string;
  name: string;
  answer: AutomationAnswer;
}

export interface AutomationListing {
  /** At most 200 files, in path order. */
  automations: ListedAutomation[];
  /** How many more files `automations/` holds past the cap, unread. */
  notListed: number;
}

/**
 * Every `automations/<name>.md` of the folder at `rootPath`, judged for a folder of `folderKind`,
 * in path order; `null` outside the installed app.
 */
export async function nativeListAutomations(rootPath: string, folderKind: AutomationFolderKind): Promise<AutomationListing | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<AutomationListing>('list_automations', { rootPath, folderKind });
}
