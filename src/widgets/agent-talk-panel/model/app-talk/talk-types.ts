import type { ReactNode, RefObject, Dispatch, SetStateAction } from 'react';

import type { VaultManifest } from '@/entities/docs-vault';
import type { KnowledgeGraphNode, KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import type { TalkTurnActivity, AnalysisCaptureContext, AnalysisSaveState, ChatSuggestion, InvestigationSendGuard } from '@/features/agent-talk';
import type { AgentLiveWorkInput } from '@/features/agent-activity';
import type { MoruCorner, MoruTalk } from '@/features/moru';
import type { ScreenContextSnapshot } from '@/features/vault-agent';
import type { LocalEndpointSettings } from '@/shared/lib/llm-connection/local-endpoint';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import type { DirectAnswerer } from '@/shared/ui/agent-dock/answerer-picker';

import type { AgentTalkPanelProps } from '../../ui/chat-panel/chat-panel-props';
import type { useChatWidth } from '../use-chat-width';
import type { VaultAgentPrefill } from './agent-chat-door';

/** Whether the talk is open or hidden: the one place that says so, for the frame and for every screen. */
export interface TalkDoors {
  /** The built-in agent's door. */
  vaultAgentOpen: boolean;
  setVaultAgentOpen: Dispatch<SetStateAction<boolean>>;
  /** The coding agent's session may run: its frame has come in. */
  talkPanelOpen: boolean;
  setTalkPanelOpen: Dispatch<SetStateAction<boolean>>;
  talkDockFrameOpen: boolean;
  setTalkDockFrameOpen: Dispatch<SetStateAction<boolean>>;
  talkDockFrameOpenRef: RefObject<boolean>;
  /** The folder whose talk the person went into since it was last hidden, on whichever screen. */
  enteredFolder: string | null | undefined;
  setEnteredFolder: Dispatch<SetStateAction<string | null | undefined>>;
}

export interface TalkRuntime {
  id: string;
  label: string;
  icon: string | null;
  brandInk: string | null;
}

export interface TalkRequest {
  text: string;
  /** The transcript's one line for an instruction the app wrote. */
  shown?: string;
  nonce: number;
  scopeKey?: string;
  investigation?: InvestigationSendGuard;
}

/** The coding agents that can answer, the one chosen, and what waits for it. */
export interface TalkRuntimes {
  agentRuntimes: TalkRuntime[];
  /** Until the first sign-in check answers, no agent here does not mean no agent. */
  agentRuntimesPending: boolean;
  agentRuntimeId: string | null;
  setAgentRuntimeId: Dispatch<SetStateAction<string | null>>;
  chooseAgentRuntime: (runtimeId: string) => void;
  agentRuntime: TalkRuntime | null;
  talkPresentationVisible: boolean;
  talkPresentationVisibleRef: RefObject<boolean>;
  setTalkPresentationVisible: (visible: boolean) => void;
  pendingAgentChatRuntimeId: string | null | undefined;
  setPendingAgentChatRuntimeId: Dispatch<SetStateAction<string | null | undefined>>;
  requestedAgentRuntimeRef: RefObject<string | null>;
  pendingAgentChatPromptRef: RefObject<string | null>;
  agentOpeningRequest: TalkRequest | null;
  setAgentOpeningRequest: Dispatch<SetStateAction<TalkRequest | null>>;
  chatMounted: boolean;
  setChatMounted: Dispatch<SetStateAction<boolean>>;
  startTalk: () => void;
  chatWidth: ReturnType<typeof useChatWidth>;
}

/** Which dock the picker just opened, so its picker takes focus once drawn. */
export interface AnswererFocusRequest {
  dock: 'runtime' | 'key';
  nonce: number;
}

/** A conversation of the screen's own that takes the seat from the app's talk, and goes with its screen. */
export interface OwnTalk {
  key: string;
  label: string;
  hide: () => void;
  panel: ReactNode;
}

/** A question the screen asked beside the talk: it answers under a key of its own, out of sight while the talk is hidden. */
export interface AskedBeside {
  key: string;
  label: string | null;
  /** The answer is awaited, or its place on the screen is open. */
  goesOn: boolean;
  refuse: (nonce: number) => void;
  reports: Partial<AgentTalkPanelProps>;
}

/** What the last question, asked or drafted, is about: its conversation reads that code and is named by it. */
export interface TalkBasis {
  nonce: number;
  vaultPath: string;
  sourceRoot: string | null;
  label: string;
  title: string;
  refused: string | null;
}

/** `flies`: Moru or the panel's own Hide was pressed. `turns`: only a flight under way turns round. `cuts`: he is there next frame. `stands`: nobody pressed, so nothing moves. */
export type PanelPress = 'flies' | 'turns' | 'cuts' | 'stands';

/** What the first words of the talk count, each also shown by the screen itself; null while it is still read. */
export interface FolderCounts {
  concepts: number;
  toReview: number;
  changedLately: number;
  /** How many days lately is. */
  latelyDays: number;
}

/** The panel's movement over the screen. `resizes` is the drag of its edge, which has no time of its own. */
export interface PanelMove {
  kind: 'opens' | 'hides' | 'resizes';
  /** How far its edge goes into the screen; less than nothing as it goes back. */
  takesFromRight: number;
  durationMs: number;
  /** Things go with it by a movement, not at once. */
  isSeen: boolean;
}

/** What of the talk is told outside its panel and Moru, by a screen's own marks. */
export interface TalkTold {
  facts: MoruTalk['facts'];
  own: { isAtWork: boolean; agent: string | null; lastEndMs: number | null };
  /** The person has just sent Moru off from his menu. */
  wasMoruSentOff: boolean;
}

/** What a screen gives the talk that stands beside it. Whatever is a function of the screen goes with the screen. */
export interface TalkOffer {
  folder: string | null;
  vault: {
    handle: AnalysisCaptureContext['handle'];
    fileHandles: AnalysisCaptureContext['fileHandles'];
    manifest: VaultManifest | null;
    status: string;
    open: () => unknown;
  };
  insight: KnowledgeProjectInsight | null;
  /** The screen's address, where a card of the talk leads the person. */
  door: AgentTalkPanelProps['askDoor'];
  isScreenOnShow: () => boolean;
  chosenConcept: KnowledgeGraphNode | null;
  /** The sentence of the relation chosen instead of a concept. */
  chosenRelation: string | null;
  suggestions: ChatSuggestion[];
  knownSlugs: AgentTalkPanelProps['knownSlugs'];
  knownRelations: AgentTalkPanelProps['knownRelations'];
  screenContext: ScreenContextSnapshot;
  /** Words for the message box from a button of the screen, and from its address. */
  prefill: VaultAgentPrefill | null;
  askPrefill: { text: string; nonce: number } | null;
  /** The presentation the address asks for. */
  presentation: string | null;
  basis: TalkBasis | null;
  usesRuntime: boolean;
  directProvider: ConnectionProvider | null;
  localEndpoint: LocalEndpointSettings | null;
  directAnswerers: DirectAnswerer[];
  codingAgentAnswerers: Array<{ id: string; label: string }>;
  chooseAnswerer: (value: string) => void;
  answererFocus: AnswererFocusRequest | null;
  returnedOnItsOwn: boolean;
  /** The person has gone in: until then an open panel starts no agent and asks nothing. */
  hasEntered: boolean;
  enter: () => void;
  /** Counts the presses that lead into the talk; one more takes the cursor to its message box. */
  entries: number;
  /** Nobody answers yet, and the first look for a coding agent is not over. */
  isLookingForAgent: boolean;
  counts: FolderCounts | null;
  /** Hidden only to make room for something else on the screen. */
  putAway: boolean;
  close: () => void;
  /** The panel is open or opens, whichever agent it draws. */
  isPanelOpen: boolean;
  /** Opens or hides the talk as this screen does it. */
  toggle: () => void;
  /** Hears the panel's movement as it starts, so that what stands at the screen's right goes with its edge. */
  onPanelMoves: (move: PanelMove) => void;
  /** Moru may stand here: the screen's own controls are drawn. `arrival` changes as more of them come to stand. `corner` is his until the person puts him elsewhere. `listsRequests`: the screen shows what waits, with its answers. */
  moru: { mayStand: boolean; arrival: string; corner: MoruCorner; listsRequests?: boolean };
  /** The concepts that what the agent does is named by. */
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  liveWork: AgentLiveWorkInput | null;
  isBuiltInAtWork: boolean;
  onSelect: (slug: string) => void;
  onHoverSlug: NonNullable<AgentTalkPanelProps['onHoverSlug']>;
  onSuggestionAction: (suggestion: ChatSuggestion) => boolean;
  onMapIntent: AgentTalkPanelProps['onMapIntent'];
  onRelationPreview: AgentTalkPanelProps['onOntologyRelationPreviewChange'];
  mcpServers: NonNullable<AgentTalkPanelProps['mcpServers']>;
  tellTurn: (conversation: string, activity: TalkTurnActivity | null) => void;
  isTurnRunning: () => boolean;
  onWorkReceipt: AgentTalkPanelProps['onWorkReceipt'];
  onSessionTold: (told: Parameters<NonNullable<AgentTalkPanelProps['onSessionTold']>>[0], folder: string, runtime: TalkRuntime) => void;
  captureTaskBaseline: AgentTalkPanelProps['captureTaskBaseline'];
  captureContext: AnalysisCaptureContext;
  captureState: AnalysisSaveState | null;
  setCaptureState: (state: AnalysisSaveState) => void;
  onTurnStarted: NonNullable<AgentTalkPanelProps['onTurnStarted']>;
  /** Hears the talk's own turns. */
  reports: Partial<AgentTalkPanelProps> | null;
  asked: AskedBeside | null;
  own: OwnTalk | null;
  /** Conversations of the screen that run out of sight. */
  outOfSight: ReactNode;
}
