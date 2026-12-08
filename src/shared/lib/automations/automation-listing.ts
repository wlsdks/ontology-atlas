/**
 * What `list_automations` and `ready_made_automations` answer: the serialized
 * `AutomationListing` and `ListedAutomation` of the crate `automation-flow`
 * (`src-tauri/crates/automation-flow/src/{folder,blocks,sentence,refusal,values}.rs`), field for
 * field as serde writes them. The crate judges, lays out and parts the sentence; the screen words.
 */

export type FolderKind = 'organization' | 'codebase';

/** A block's id: a short lowercase word. */
export type BlockId = string;

/** One piece of a text field: what the person typed, or a pick of an earlier block's result. */
export type TextPart = { literal: string } | { pick: BlockId };
export type AutomationText = TextPart[];

export type DayOfWeek = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface TimeOfDay {
  hour: number;
  minute: number;
}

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
  | { choice: 'fetched'; from: BlockId };

export type BranchTest =
  | { choice: 'listEmpty'; subject: BlockId }
  | { choice: 'listLongerThan'; subject: BlockId; count: number }
  | { choice: 'differsFromRecord'; subject: BlockId }
  | { choice: 'pastDue'; subject: BlockId }
  | { choice: 'textHolds'; subject: BlockId; word: string }
  | { choice: 'conceptStale'; subject: BlockId }
  | { choice: 'checkFailed'; subject: BlockId };

export type MakeWhat =
  | { choice: 'deliverableDraft'; title: AutomationText }
  | { choice: 'recordProposals' }
  | { choice: 'todayLine' }
  | { choice: 'reviewProposal' }
  | { choice: 'accurateStamp' }
  | { choice: 'wikiDraft'; title: AutomationText }
  | { choice: 'markdownFile'; folder: string; name: AutomationText };

export type Connect =
  | { action: 'fetch'; service: string; from: string }
  | { action: 'send'; service: string; to: string; text: AutomationText; tries: number }
  | { action: 'sendToAddress'; connection: string; text: AutomationText; tries: number };

export type ResultShape = 'text' | 'list';

export interface AiStep {
  title: string;
  /** `null` is the person's coding agent. */
  bot: string | null;
  result: ResultShape;
  instruction: string;
}

export type Step =
  | { kind: 'start'; when: StartWhen }
  | { kind: 'read'; what: ReadWhat }
  | { kind: 'branch'; test: BranchTest }
  | { kind: 'forEach'; over: BlockId; cap: number }
  | ({ kind: 'aiStep' } & AiStep)
  | { kind: 'make'; what: MakeWhat; content: AutomationText }
  | { kind: 'askMe'; question: AutomationText }
  | ({ kind: 'connect' } & Connect);

export type StepKind = Step['kind'];

export interface AutomationBlock {
  id: BlockId;
  step: Step;
}

/** How a line leaves its block: `next` from any block but a Branch or a For each. */
export type Exit = 'next' | 'yes' | 'no' | 'body' | 'after';

export interface AutomationLine {
  from: BlockId;
  exit: Exit;
  to: BlockId;
}

export interface Automation {
  title: string;
  notes: string;
  blocks: AutomationBlock[];
  lines: AutomationLine[];
}

/** The blocks by layer, left to right, each layer top to bottom. */
export interface LayoutOrder {
  layers: BlockId[][];
}

export type SendTo = { via: 'service'; service: string; to: string } | { via: 'connection'; connection: string };

/** What happens at the end of a way. */
export type WayPart =
  | { part: 'made'; block: BlockId; what: MakeWhat; asksFirst: boolean; forEach: BlockId | null }
  | { part: 'sent'; block: BlockId; to: SendTo; asksFirst: boolean; forEach: BlockId | null }
  | { part: 'branch'; block: BlockId };

export interface SentenceParts {
  start: { block: BlockId; when: StartWhen } | null;
  reads: Array<{ block: BlockId; what: ReadWhat }>;
  aiSteps: Array<{ block: BlockId; title: string; bot: string | null }>;
  /** What is made or sent on a way that passes no branch. */
  ends: WayPart[];
  /** A way that is empty is not drawn: the run ends there. */
  branches: Array<{ block: BlockId; test: BranchTest; yes: WayPart[]; no: WayPart[] }>;
}

/** A field a block or the file holds, by its key in the file. */
export type AutomationField =
  | 'id' | 'kind' | 'when' | 'every' | 'on' | 'at' | 'days' | 'branch' | 'path' | 'automation' | 'what'
  | 'process' | 'goal' | 'concept' | 'file' | 'from' | 'test' | 'subject' | 'count' | 'word' | 'over'
  | 'cap' | 'title' | 'bot' | 'result' | 'content' | 'folder' | 'name' | 'question' | 'action'
  | 'service' | 'to' | 'text' | 'connection' | 'tries';

export type Unreadable =
  | 'notUtf8' | 'noFrontmatter' | 'neverCloses' | 'notYaml' | 'notAMap' | 'tooLarge' | 'anchorOrAlias'
  | 'tooDeep' | 'severalDocuments';

/** One reason a file is not an automation. */
export type Refusal =
  | { refusal: 'unreadable'; reason: Unreadable }
  | { refusal: 'unknownKey'; key: string }
  | { refusal: 'missingTitle' }
  | { refusal: 'notAList'; key: string }
  | { refusal: 'tooManyBlocks'; most: number }
  | { refusal: 'blockNotAMap'; index: number }
  | { refusal: 'missingId'; index: number }
  | { refusal: 'malformedId'; index: number; id: string }
  | { refusal: 'repeatedId'; block: BlockId }
  | { refusal: 'unknownKind'; block: BlockId; kind: string | null }
  | { refusal: 'unknownField'; block: BlockId; field: string }
  | { refusal: 'missingField'; block: BlockId; field: AutomationField }
  | { refusal: 'fieldNotText'; block: BlockId; field: AutomationField }
  | { refusal: 'unknownChoice'; block: BlockId; field: AutomationField; choice: string }
  | { refusal: 'choiceForOtherFolder'; block: BlockId; field: AutomationField; choice: string }
  | { refusal: 'invalidValue'; block: BlockId; field: AutomationField }
  | { refusal: 'pickNotAllowed'; block: BlockId; field: AutomationField }
  | { refusal: 'addressInFile'; block: BlockId; field: AutomationField }
  | { refusal: 'addressNotPublic'; block: BlockId; field: AutomationField }
  | { refusal: 'pickWrongShape'; block: BlockId; field: AutomationField; pick: BlockId; needs: ResultShape | null }
  | { refusal: 'folderNotWritable'; block: BlockId; field: AutomationField }
  | { refusal: 'malformedPick'; block: BlockId; field: AutomationField }
  | { refusal: 'notOnePick'; block: BlockId; field: AutomationField }
  | { refusal: 'malformedLine'; index: number }
  | { refusal: 'lineToUnknownBlock'; index: number; id: string }
  | { refusal: 'exitNotOnBlock'; block: BlockId; exit: Exit }
  | { refusal: 'repeatedLine'; index: number }
  | { refusal: 'exitUsedTwice'; block: BlockId; exit: Exit }
  | { refusal: 'noStart' }
  | { refusal: 'moreThanOneStart'; blocks: BlockId[] }
  | { refusal: 'lineIntoStart'; block: BlockId }
  | { refusal: 'unreached'; block: BlockId }
  | { refusal: 'cycle'; block: BlockId }
  | { refusal: 'entersForEachBody'; block: BlockId; forEach: BlockId }
  | { refusal: 'notAnEnd'; block: BlockId; next: BlockId }
  | { refusal: 'destinationIsPick'; block: BlockId; field: AutomationField }
  | { refusal: 'pickNamesUnknownBlock'; block: BlockId; field: AutomationField; pick: string }
  | { refusal: 'pickNotBefore'; block: BlockId; field: AutomationField; pick: BlockId }
  | { refusal: 'notAFetch'; block: BlockId; pick: BlockId }
  | { refusal: 'missingInstruction'; block: BlockId }
  | { refusal: 'sectionNoBlockOwns'; heading: string }
  | { refusal: 'repeatedSection'; heading: string }
  | { refusal: 'unclosedFence'; heading: string };

export type RefusalKind = Refusal['refusal'];

export type AutomationAnswer =
  | { state: 'judged'; automation: Automation; layout: LayoutOrder; sentence: SentenceParts }
  /** The first refusals in the order the judge found them, and how many more the file has. */
  | { state: 'refused'; refusals: Refusal[]; more: number }
  /** Listed, then gone or refused by the folder's access before it was read. */
  | { state: 'notRead' };

export interface ListedAutomation {
  /** `automations/<name>.md`. */
  path: string;
  /** The file's name without `.md`. */
  name: string;
  answer: AutomationAnswer;
}

export interface AutomationListing {
  automations: ListedAutomation[];
  /** How many more files `automations/` holds past the listing cap, unread. */
  notListed: number;
}
