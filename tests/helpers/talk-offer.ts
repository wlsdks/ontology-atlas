import type { TalkOffer } from '@/widgets/agent-talk-panel';

const noop = () => {};

/** What a screen with nothing chosen on it offers the talk of `folder`. */
export const talkOffer = (folder: string | null, over: Partial<TalkOffer> = {}): TalkOffer => ({
  folder, vault: { handle: null, fileHandles: new Map(), manifest: null, status: 'loaded', open: noop }, insight: null,
  door: { to: '/$locale/topology/' }, isScreenOnShow: () => true, chosenConcept: null, chosenRelation: null, suggestions: [],
  knownSlugs: new Set(), knownRelations: undefined, screenContext: null as unknown as TalkOffer['screenContext'],
  prefill: null, askPrefill: null, presentation: null, basis: null, usesRuntime: true, directProvider: null, localEndpoint: null,
  directAnswerers: [], codingAgentAnswerers: [], chooseAnswerer: noop, answererFocus: null, returnedOnItsOwn: false, putAway: false, close: noop,
  hasEntered: true, enter: noop, entries: 0, isLookingForAgent: false, counts: null,
  isPanelOpen: false, toggle: noop, onPanelMoves: noop, moru: { mayStand: false, arrival: '', corner: { right: 24, line: 106, place: 'map' } }, nodes: null, liveWork: null, isBuiltInAtWork: false,
  onSelect: noop, onHoverSlug: noop, onSuggestionAction: () => false, onMapIntent: noop, onRelationPreview: noop,
  mcpServers: [], tellTurn: noop, isTurnRunning: () => false, onWorkReceipt: noop, onSessionTold: noop,
  captureTaskBaseline: undefined, captureContext: null as unknown as TalkOffer['captureContext'], captureState: null, setCaptureState: noop, onTurnStarted: () => null,
  reports: null, asked: null, own: null, outOfSight: null, ...over,
});
