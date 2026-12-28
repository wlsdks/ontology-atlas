import type { FirstWordsContent } from '@/shared/ui/agent-dock/first-words';
import type { ReactNode } from 'react';
import type { useTranslations } from 'use-intl';

import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import type { DirectAnswerer } from '@/shared/ui/agent-dock/answerer-picker';

import type { SelectedConcept } from '@/shared/lib/agent-request/selected-concept';
import type { FilesUndone } from '@/shared/lib/agent-undo';
import type { PreparedRequest, SeatedRequest } from '@/shared/lib/agent-chat/message-box';
import type { DraftStore } from '@/shared/lib/agent-chat/use-message-box';

import type {
  TalkEvent,
  TalkMapIntent,
  TalkPresentationIntent,
  TalkTurnActivity,
  TalkTurnCompletion,
  TalkTurnStart,
  TalkTurnToolActivity,
  ChatSuggestion,
  HeldSession,
  InvestigationSendGuard,
  KnownRelations,
  TaskBaselineCaptureResult,
  UseTalkSessionOptions,
} from '@/features/agent-talk';
import type { AgentWorkReceipt } from '@/shared/lib/meaning-transition/agent-work-receipt';

import type { ToolLabel } from '@/features/agent-talk';
import type { FolderBusy } from '../../model/folder-busy';
import type { BuildStep, TurnActivityKind } from '../turn-activity';
import type { TalkTurnEnd } from './turn/use-turn-end';

export type ChatT = ReturnType<typeof useTranslations<'agentTalk'>>;

export type SessionState = HeldSession;

export type FooterStatus = Exclude<SessionState['status'], 'idle'> | 'stopped' | 'awaiting' | 'asked';

/** A single relation proposal that can be drawn on the map. Home resolves the vault slug into a real node id. */
export interface TalkOntologyRelationPreview {
  sourceSlug: string;
  targetSlug: string;
  relationType: string;
  phase: 'draft' | 'committing';
}

export type TalkTurnRequestAction = 'edit' | 'delete' | 'execute' | 'read' | 'ontology' | 'unknown';

export interface TalkTurnRequest {
  action: TalkTurnRequestAction;
  target: string | null;
  /** The request's `chatWaits` key, so a screen that shows it can take its card's place. */
  waitKey?: string | null;
  /** Whether `target` is the file the request names, rather than the agent's words for it. */
  namesFile?: boolean;
}

/** What the running turn is doing, in the words its transcript row uses; `asking` while a permission card waits. */
export interface TalkTurnWork {
  kind: TurnActivityKind;
  label: ToolLabel | null;
  target: string | null;
  asking: boolean;
  request?: TalkTurnRequest | null;
  stopping?: boolean;
  /** The step of a first map; absent on any other turn. */
  buildStep?: BuildStep;
}

export interface OpeningRequest {
  text: string;
  /** The one line the transcript shows for an instruction the app wrote; the agent receives `text`. */
  shown?: string;
  nonce: number;
  scopeKey?: string;
  investigation?: InvestigationSendGuard;
  /**
   * While it stands, its screen says itself that a switch to another tool ended the turn. Any other
   * request is sent again by the tool the person picked, or a message says that it did not finish.
   */
  saysEnded?: boolean;
}

export interface MeaningTransitionContext {
  handle: FileSystemDirectoryHandle;
  fileHandles: ReadonlyMap<string, FileSystemFileHandle>;
  writable: boolean;
}

/** A request pressed while the agent starts; it goes out once, to the runtime and folder it was written for. */
export interface HeldRequest {
  text: string;
  lead: string;
  /** The app's request it was written from; null for the person's own words. */
  request: SeatedRequest | null;
  /** The files its text tells the agent of as undone. */
  undone?: FilesUndone | null;
  runtimeId: string;
  vaultRoot: string | null;
}

/** The answer to `request` is read somewhere else on the screen, so the conversation keeps one line of it. */
export type AnswerFold = {
  request: string;
} & ({
  line: string;
  doorLabel: string;
  onOpen: () => void;
} | {
  /**
   * It stands in the reader beside the conversation: a report, or a new answer to a saved question.
   * The conversation keeps its first sentence and says where the rest is.
   */
  inReader: 'report' | 'answer';
  /** Opens it, where the conversation covers the reader or the reader moved on; null while it is in sight. */
  onOpen: (() => void) | null;
})

export interface NoticeActions {
  /** Opens a wiki page the agent wrote; without it the path leads to the Wiki. */
  openPage: (path: string) => void;
}

export type TalkSessionTold = Pick<SessionState, 'status' | 'events' | 'pending' | 'sessionId' | 'error'>;

/** What only the app's one talk has: it stands open with no agent started, until the person goes into it. */
export interface FolderTalk {
  isAsleep: boolean;
  /** The person went in, by the message box or a first question. */
  enter: () => void;
  words: FirstWordsContent;
}

export interface AgentTalkPanelProps {
  runtimeId: string;
  runtimeLabel: string;
  vaultRoot: string | null;
  /**
   * The screen that seats this conversation, so a card waiting here can be reached from elsewhere in
   * the app. It is data, not a callback: a parked panel keeps the door of the screen it left.
   */
  askDoor?: AppAddress;
  /** The screen the running answer was sent from, where that is not the one that seats the conversation. */
  sentFrom?: AppAddress;
  mcpServers?: unknown[];
  /** False renders the scaffold without starting the program. */
  sessionEnabled?: boolean;
  /**
   * True reopens the folder's latest conversation instead of a blank one. Required, so a new
   * mount states it: a dock that forgot it would drop the conversation a person left.
   */
  resumeLatest: boolean;
  /**
   * With `resumeLatest`: a new panel opens this conversation instead of the latest, or the latest when
   * the agent no longer lists it. A new object is a new ask, which moves a panel that rests on another
   * conversation. One the agent cannot load leaves a blank conversation, after a move an unlisted one too.
   * With `resumeLatest` false: this conversation or a blank one that says so, never another.
   */
  resumeFirst?: { readonly sessionId: string } | null;
  /** Names that matter for as long as the folder has it: its conversation is found again by this after Atlas was closed. */
  job?: string | null;
  putAway?: boolean;
  /** With `putAway`: words the person sent here before they left wait to go out, with what they picked for them. */
  sendsLeftWords?: boolean;
  /** Only runtimes with a guard; with one entry there is nothing to choose. */
  runtimes?: ReadonlyArray<{ id: string; label: string }>;
  onRuntimeChange?: (runtimeId: string) => void;
  /**
   * Keys and local models the person may switch the dock to; the picker lists them under the coding
   * agents. Picking one hands the dock to the direct conversation.
   */
  directAnswerers?: readonly DirectAnswerer[];
  onChooseDirect?: (provider: ConnectionProvider) => void;
  prefillRequest?: PreparedRequest | null;
  openingRequest?: OpeningRequest | null;
  requestScopeKey?: string;
  onOpeningRequestSent?: (nonce: number) => void;
  onOpeningRequestRejected?: (nonce: number) => void;
  /**
   * A plain opening request the ready session did not start, so its host can give it back.
   * `panelGone` when the panel threw with the request still waiting, not when its session refused it.
   */
  onOpeningRequestUnsent?: (nonce: number, panelGone?: true) => void;
  /** Keeps the unsent sentence for a host that unmounts the panel, or that shows two chats over one box. */
  draftStore?: DraftStore;
  /** The host's other chat is open over that box: this panel takes no request, writes nothing in it, and reads it again after. */
  isBoxElsewhere?: boolean;
  suggestions?: readonly ChatSuggestion[];
  onSuggestionAction?: (suggestion: ChatSuggestion) => boolean;
  knownSlugs?: ReadonlySet<string>;
  beforeComposer?: ReactNode;
  /** What an empty conversation says, right over the box, in place of the panel's own hint. */
  emptyNote?: ReactNode;
  systemPromptAppendix?: string | null;
  noticeActions?: NoticeActions | null;
  /** Current graph relation keys (`from\0type\0to`) used to reject invented presentation edges. */
  knownRelations?: KnownRelations;
  answerFold?: AnswerFold | null;
  presentationIntent?: TalkPresentationIntent | null;
  presentationRequest?: string | null;
  contextLabel?: string | null;
  composerSubject?: string | null;
  /** The concept a typed message is about, sent with it; `composerSubject` names it on screen. */
  selectedConcept?: SelectedConcept | null;
  onDraftPresenceChange?: (present: boolean) => void;
  onPresentationOpenMap?: (slug: string, toolCallId: string) => void;
  onPresentationVisibilityChange?: (visible: boolean) => void;
  /** The caller holds this in a ref: rendering on every hover turns a large graph sticky. */
  onHoverSlug?: (slug: string | null) => void;
  onTurnActivityChange?: (activity: TalkTurnActivity | null) => void;
  folderTalk?: FolderTalk | null;
  /** `useHeadSlot`, which `AgentTalkPanel` reads for a body that is drawn elsewhere. */
  headSlot?: HTMLElement | null;

  /** Where the head says how the talk stands; none without a head over the panel. */
  headWordsSlot?: HTMLElement | null;
  /** The session as it stands on every change, for a host that follows the calls themselves; null once the panel is gone. */
  onSessionTold?: (told: TalkSessionTold | null) => void;
  /** The exact active tool snapshot; callers must not derive a target from agent prose. */
  onTurnToolActivityChange?: (activity: TalkTurnToolActivity | null) => void;
  onTerminalToolObservation?: (event: Extract<TalkEvent, { kind: 'tool' }>) => void;
  /** The map move named by the exact input of an Atlas read tool, never by agent prose (`agent-talk/model/map-presentation/map-intent.ts`). */
  onMapIntent?: (intent: TalkMapIntent) => void;
  onOntologyRelationPreviewChange?: (preview: TalkOntologyRelationPreview | null) => void;
  onWorkReceipt?: (receipt: AgentWorkReceipt) => void;
  onTurnStarted?: (start: TalkTurnStart) => ((completion: TalkTurnCompletion) => void | Promise<void>) | null;
  onTurnStopChange?: (stop: (() => void) | null) => void;
  onTurnWorkChange?: (work: TalkTurnWork | null) => void;
  /**
   * How long a running turn may go without an update before the panel says it has gone quiet. A
   * host that sent a long job of its own passes a longer value; unset, the session's rule holds.
   */
  turnSilenceLimitMs?: number;
  /**
   * Which running turns keep going once the screen leaves: `chosen` keeps a read-only turn and one
   * `turnOutlivesScreen` chose at its start; any other turn ends with the screen. A turn waiting on
   * its permission card is paused, not running: it stays with its card until the person answers it
   * there, and ends if it would run on while its screen is gone.
   */
  parksTurns?: 'any' | 'chosen';
  turnReadOnly?: (turn: TalkTurnStart) => boolean;
  turnOutlivesScreen?: (turn: TalkTurnStart) => boolean;
  /** Its writes ask in every turn; see the session's option of that name, as for the two below. */
  asksEachWrite?: boolean;
  turnAsksEachWrite?: (turn: TalkTurnStart) => boolean;
  isOutsidePlace?: UseTalkSessionOptions['isOutsidePlace'];
  /**
   * Another conversation holds this folder: this one starts no agent, resumes and sends nothing, and
   * offers that one's Stop until it lets go. What the person sends here waits until then.
   */
  folderBusy?: FolderBusy | null;
  /** The name of another agent whose request goes out once this conversation is done. */
  awaitedBy?: string | null;
  captureTaskBaseline?: (turn: TalkTurnStart) => Promise<TaskBaselineCaptureResult>;
  meaningTransitionContext?: MeaningTransitionContext;
  /**
   * `readOnly` and `outlives` are the running turn's own flags, so they hold whichever screen seats
   * the panel; `stop` is its enforced Stop; `waiting` says a permission card stands open.
   */
  onBusyChange?: (busy: boolean, readOnly: boolean, outlives: boolean, stop: (() => void) | null, waiting: boolean, stopping: boolean) => void;
  /**
   * The workarounds fix this conversation works on: `vaultRoot` is then the fix's worktree or its
   * base, and the session starts with `fixId`.
   */
  fixId?: string | null;
  /** Each turn's end and what the agent wrote in it; a parked panel still tells it. */
  onTurnEnded?: (end: TalkTurnEnd) => void;
}
