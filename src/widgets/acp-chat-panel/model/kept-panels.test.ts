import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AcpTurnStart } from '@/features/acp-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

import { awayProps, heldProps, keptAwayRuntimeId, keptHolder, keptPanels, leftAtRest } from './kept-panels';
import type { AcpChatPanelProps } from '../ui/chat-panel/chat-panel-props';

const props = (vaultRoot: string, extra: Partial<AcpChatPanelProps> = {}): AcpChatPanelProps => ({
  runtimeId: 'claude',
  runtimeLabel: 'Claude',
  vaultRoot,
  resumeLatest: false,
  ...extra,
});

const keys = () => keptPanels.read().map((panel) => panel.key);
/** What the keeper draws the panel with. */
const drawn = (key: string) => heldProps(key, keptPanels.read().find((panel) => panel.key === key)!.props);

afterEach(() => {
  keptPanels.reset();
  vi.useRealTimers();
});

describe('kept agent panels', () => {
  it('drops a panel at rest once its screen is left', () => {
    vi.useFakeTimers();
    keptPanels.seat('map:a', props('/a'));
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    expect(keys()).toEqual([]);
  });

  it('keeps a panel at rest until its session has ended its agent', () => {
    keptPanels.seat('map:a', props('/a'));
    keptPanels.agentReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    expect(keys()).toEqual(['map:a']);
    expect(leftAtRest(keptPanels.read()[0]!)).toBe(true);
    keptPanels.agentReporter('map:a')(false);
    expect(keys()).toEqual([]);
  });

  it('keeps a panel that was answering when its screen was left, through the end of the answer', () => {
    vi.useFakeTimers();
    keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    expect(keys()).toEqual(['map:a']);
    keptPanels.busyReporter('map:a')(false);
    keptPanels.dropLeft();
    expect(keys()).toEqual(['map:a']);
  });

  describe('a chat taken back after a reload', () => {
    const MAP = 'map:/a:claude';
    const LIBRARY = 'library:/a:claude';
    const sayNotSent = vi.fn();
    beforeEach(() => {
      sayNotSent.mockClear();
      keptPanels.sayThrough(sayNotSent);
      keptPanels.keepLeftBehind(MAP, props('/a'));
      keptPanels.agentReporter(MAP)(false);
      keptPanels.busyReporter(MAP)(false);
    });
    const opensLibrary = () => {
      keptPanels.seat(LIBRARY, props('/a'));
      keptPanels.update(LIBRARY, props('/a'));
      keptPanels.dropLeft();
    };

    it('holds the folder against a chat opened before anyone heard what its agent does', () => {
      opensLibrary();
      expect(keys()).toEqual([MAP, LIBRARY]);
      expect(keptHolder(LIBRARY, '/a')?.key).toBe(MAP);
      keptPanels.attachedReporter(MAP)('Go.');
      keptPanels.agentReporter(MAP)(true);
      keptPanels.busyReporter(MAP)(true);
      keptPanels.update(LIBRARY, props('/a'));
      expect(keys()).toEqual([MAP, LIBRARY]);
      keptPanels.busyReporter(MAP)(false);
      expect(leftAtRest(keptPanels.read()[0]!), 'its answer waits for the person').toBe(false);
    });

    it('is left at rest where its agent did nothing and another chat was opened meanwhile', () => {
      opensLibrary();
      keptPanels.attachedReporter(MAP)(null);
      keptPanels.agentReporter(MAP)(true);
      expect(leftAtRest(keptPanels.read()[0]!)).toBe(true);
      keptPanels.agentReporter(MAP)(false);
      expect(keys()).toEqual([LIBRARY]);
    });

    it('waits for no other that was taken back with it', () => {
      const CODEX = 'map:/a:codex';
      keptPanels.keepLeftBehind(CODEX, props('/a', { runtimeId: 'codex' }));
      expect(keptHolder(MAP, '/a')).toBeNull();
      expect(keptHolder(CODEX, '/a')).toBeNull();
    });

    it('says so where the person ends its turn with another tool of its dock', () => {
      keptPanels.attachedReporter(MAP)('Go.');
      keptPanels.busyReporter(MAP)(true);
      keptPanels.seat('map:/a:codex', props('/a', { runtimeId: 'codex' }));
      expect(keys()).toEqual(['map:/a:codex']);
      expect(sayNotSent).toHaveBeenCalledWith('Go.', 'cutOff');
    });
  });

  it('hands the same node back when the person returns', () => {
    vi.useFakeTimers();
    const first = keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    expect(keptPanels.seat('map:a', props('/a'))).toBe(first);
    expect(keptPanels.read()[0]).toMatchObject({ seated: true, held: false });
  });

  it('survives an unmount that is followed at once by a mount', () => {
    vi.useFakeTimers();
    const first = keptPanels.seat('map:a', props('/a'));
    keptPanels.leave('map:a');
    expect(keptPanels.seat('map:a', props('/a'))).toBe(first);
    keptPanels.dropLeft();
    expect(keys()).toEqual(['map:a']);
  });

  it('makes a dock opened elsewhere for the same folder wait for a kept answer', () => {
    const stop = vi.fn();
    keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true, false, false, stop);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    keptPanels.seat('library:a', props('/a'));
    expect(keys()).toEqual(['map:a', 'library:a']);
    expect(drawn('library:a')).toMatchObject({ sessionEnabled: false, folderBusy: { work: 'working', stop } });
    keptPanels.busyReporter('map:a')(false);
    keptPanels.update('library:a', props('/a'));
    expect(keys()).toEqual(['library:a']);
    expect(drawn('library:a').sessionEnabled).not.toBe(false);
  });

  it('makes that dock wait for an agent at rest until its session has ended it, unless it has one of its own', () => {
    const [end, look] = [vi.fn(), vi.fn()];
    keptPanels.seat('map:a', { ...props('/a'), askDoor: DESTINATION_ADDRESS.map });
    keptPanels.agentReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    keptPanels.seat('library:a', props('/a'));
    expect(drawn('library:a'), 'nothing to say while the session looks').toMatchObject({ sessionEnabled: false, folderBusy: { work: null } });
    keptPanels.agentReporter('map:a')(true, { work: 'running', commands: ['pnpm dev'], end, look });
    keptPanels.update('library:a', props('/a'));
    expect(drawn('library:a').folderBusy).toMatchObject({ work: 'running', commands: ['pnpm dev'], screen: 'map', look });
    drawn('library:a').folderBusy!.stop();
    expect(end).toHaveBeenCalledOnce();
    keptPanels.agentReporter('library:a')(true);
    keptPanels.update('library:a', props('/a'));
    expect(drawn('library:a').folderBusy).toBeUndefined();
    keptPanels.agentReporter('library:a')(false);
    keptPanels.agentReporter('map:a')(false);
    keptPanels.update('library:a', props('/a'));
    expect(keys()).toEqual(['library:a']);
    expect(drawn('library:a').sessionEnabled).not.toBe(false);
  });

  it('lets a read-only turn finish beside a dock opened for the same folder', () => {
    vi.useFakeTimers();
    keptPanels.seat('library:a', props('/a'));
    keptPanels.busyReporter('library:a')(true, true);
    keptPanels.leave('library:a');
    keptPanels.dropLeft();
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['library:a', 'map:a']);
  });

  it('keeps a turn read-only after a second screen seats it, and it still survives a rival dock', () => {
    vi.useFakeTimers();
    keptPanels.seat('library:a', props('/a', { turnReadOnly: () => true }));
    keptPanels.busyReporter('library:a')(true, true);
    keptPanels.leave('library:a');
    keptPanels.dropLeft();
    keptPanels.seat('library:a', props('/a', { turnReadOnly: () => false }));
    keptPanels.leave('library:a');
    keptPanels.dropLeft();
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['library:a', 'map:a']);
  });

  it('keeps a writing turn chosen to outlive its screen, and makes a dock for the same folder wait on it', () => {
    vi.useFakeTimers();
    const stop = vi.fn();
    keptPanels.seat('library:a:claude', props('/a', { parksTurns: 'chosen' }));
    keptPanels.busyReporter('library:a:claude')(true, false, true, stop);
    keptPanels.leave('library:a:claude');
    keptPanels.dropLeft();
    expect(keptHolder('map:a', '/a')?.stop).toBe(stop);
    expect(keptHolder('map:b', '/b')).toBeNull();
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['library:a:claude', 'map:a']);
    keptPanels.busyReporter('library:a:claude')(false);
    expect(keptHolder('map:a', '/a')).toBeNull();
  });

  const parkWaiting = (key: string, extra: Partial<AcpChatPanelProps> = {}, readOnly = false) => {
    keptPanels.seat(key, props('/a', extra));
    keptPanels.busyReporter(key)(true, readOnly, false, null, true);
    keptPanels.leave(key);
    keptPanels.dropLeft();
  };

  it('holds the folder for a turn that waited on its card, from the card until that turn ends', () => {
    parkWaiting('map:a');
    keptPanels.seat('project:a', props('/a', { sessionEnabled: false }));
    keptPanels.update('project:a', props('/a'));
    keptPanels.seat('library:a', props('/a'));
    expect(keys()).toEqual(['map:a', 'project:a', 'library:a']);
    expect(keptHolder('library:a', '/a')?.key).toBe('map:a');
    expect(keptHolder('map:b', '/b')).toBeNull();

    // Answered from another screen: it runs on, and still nothing else may start in its folder.
    keptPanels.busyReporter('map:a')(true);
    keptPanels.update('library:a', props('/a'));
    expect(keptHolder('library:a', '/a')?.key).toBe('map:a');

    keptPanels.busyReporter('map:a')(false);
    expect(keptHolder('library:a', '/a')).toBeNull();
    keptPanels.update('library:a', props('/a'));
    expect(keys()).toEqual(['project:a', 'library:a']);
  });

  it('starts the next turn of a conversation that once waited without the hold', () => {
    parkWaiting('map:a');
    keptPanels.busyReporter('map:a')(false);
    keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true);
    expect(keptHolder('library:a', '/a')).toBeNull();
  });

  it('lets a read-only turn wait on its card without holding the folder', () => {
    parkWaiting('library:a', {}, true);
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['library:a', 'map:a']);
    expect(keptHolder('map:a', '/a')).toBeNull();
  });

  it('ends a writing Library turn with its screen unless it was chosen to outlive it', () => {
    vi.useFakeTimers();
    keptPanels.seat('library:a:claude', props('/a', { parksTurns: 'chosen' }));
    keptPanels.busyReporter('library:a:claude')(true, false, false);
    keptPanels.leave('library:a:claude');
    keptPanels.dropLeft();
    expect(keys()).toEqual([]);
  });

  it('keeps a Library turn waiting on its card when its screen is left, and hands it back on return', () => {
    vi.useFakeTimers();
    const first = keptPanels.seat('library:a:claude', props('/a', { parksTurns: 'chosen' }));
    keptPanels.busyReporter('library:a:claude')(true, false, false, null, true);
    keptPanels.leave('library:a:claude');
    keptPanels.dropLeft();
    expect(keys()).toEqual(['library:a:claude']);
    expect(keptPanels.seat('library:a:claude', props('/a', { parksTurns: 'chosen' }))).toBe(first);
  });

  it('ends a Library turn kept for its card once it would run on away from its screen', () => {
    vi.useFakeTimers();
    keptPanels.seat('library:a:claude', props('/a', { parksTurns: 'chosen' }));
    keptPanels.busyReporter('library:a:claude')(true, false, false, null, true);
    keptPanels.leave('library:a:claude');
    keptPanels.dropLeft();
    keptPanels.busyReporter('library:a:claude')(true, false, false, null, false);
    expect(keys()).toEqual([]);
  });

  it('leaves a kept answer alone while the other dock has not started its session', () => {
    vi.useFakeTimers();
    keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    keptPanels.seat('library:a', props('/a', { sessionEnabled: false }));
    expect(keys()).toEqual(['map:a', 'library:a']);
  });

  it('lets an answer for another folder finish, and clears it once it has', () => {
    vi.useFakeTimers();
    keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    keptPanels.seat('map:b', props('/b'));
    expect(keys()).toEqual(['map:a', 'map:b']);
    keptPanels.busyReporter('map:a')(false);
    keptPanels.update('map:b', props('/b'));
    expect(keys()).toEqual(['map:b']);
  });

  it('lets go of an answer that finished in another folder, for its session to end', () => {
    keptPanels.seat('map:a', props('/a'));
    keptPanels.agentReporter('map:a')(true);
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.busyReporter('map:a')(false);
    expect(leftAtRest(keptPanels.read()[0]!), 'the person has not read it').toBe(false);
    keptPanels.seat('map:b', props('/b'));
    expect(keys()).toEqual(['map:a', 'map:b']);
    expect(leftAtRest(keptPanels.read()[0]!)).toBe(true);
  });

  it('parks the node of a panel whose screen is gone', () => {
    const parking = document.createElement('div');
    const seat = document.createElement('div');
    keptPanels.park(parking);
    const node = keptPanels.seat('map:a', props('/a'));
    seat.appendChild(node);
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    expect(node.parentElement).toBe(parking);
    keptPanels.park(null);
  });

  it('strips what could act on a screen the person is no longer on', () => {
    const onMapIntent = vi.fn();
    const onWorkReceipt = vi.fn();
    const onTurnActivityChange = vi.fn();
    const away = awayProps(props('/a', { onMapIntent, onWorkReceipt, onTurnActivityChange, noticeActions: { openPage: vi.fn() } }));
    expect(away.putAway).toBe(true);
    expect(away.onMapIntent).toBeUndefined();
    expect(away.noticeActions).toBeUndefined();
    expect(away.onWorkReceipt).toBe(onWorkReceipt);
    expect(away.onTurnActivityChange).toBe(onTurnActivityChange);
  });

  it('names the tool of the answer left running, so a returning screen reopens that one', () => {
    vi.useFakeTimers();
    expect(keptAwayRuntimeId('/a')).toBeNull();
    keptPanels.seat('map:a:codex', props('/a', { runtimeId: 'codex' }));
    expect(keptAwayRuntimeId('/a')).toBeNull();
    keptPanels.busyReporter('map:a:codex')(true);
    keptPanels.leave('map:a:codex');
    keptPanels.dropLeft();
    expect(keptAwayRuntimeId('/a')).toBe('codex');
    expect(keptAwayRuntimeId('/b')).toBeNull();
  });
});

describe('a typed request', () => {
  const held = { text: 'Tidy', lead: 'Tidy', request: null, runtimeId: 'claude', vaultRoot: '/a' };
  const seated = (key: string, runtimeId = 'claude') => keptPanels.seat(key, props('/a', { runtimeId }));
  const handed = (key: string) => keptPanels.read().find((panel) => panel.key === key)?.handed ?? [];

  it('goes to the next tool of its dock, and to no other dock', () => {
    seated('project:/a:claude');
    keptPanels.typedReporter('project:/a:claude')(held);
    keptPanels.leave('project:/a:claude');
    seated('map:/a:codex', 'codex');
    seated('project:/a:codex', 'codex');
    keptPanels.dropLeft();
    expect(handed('map:/a:codex')).toEqual([]);
    expect(handed('project:/a:codex')).toMatchObject([{ held }]);
    keptPanels.handedDropper('project:/a:codex')([{ ...held }]);
    expect(handed('project:/a:codex'), 'another request was drawn').toMatchObject([{ held }]);
    keptPanels.handedDropper('project:/a:codex')([held]);
    expect(handed('project:/a:codex')).toEqual([]);
  });

  it('is said once to be unsent when its panel goes with the dock, and waits there for the next one', () => {
    const say = vi.fn();
    keptPanels.sayThrough(say);
    seated('map:/a:claude');
    keptPanels.typedReporter('map:/a:claude')(held);
    keptPanels.leave('map:/a:claude');
    keptPanels.dropLeft();
    expect(keys()).toEqual([]);
    expect(say.mock.calls).toEqual([['Tidy', 'alone']]);
    seated('map:/a:claude');
    keptPanels.leave('map:/a:claude');
    keptPanels.dropLeft();
    seated('map:/a:codex', 'codex');
    expect(handed('map:/a:codex')).toMatchObject([{ held }]);
    expect(say).toHaveBeenCalledOnce();
    keptPanels.sayThrough(null);
  });

  it('is nothing to give back once it was sent', () => {
    seated('map:/a:claude');
    keptPanels.typedReporter('map:/a:claude')(held);
    keptPanels.typedSettledReporter('map:/a:claude')();
    keptPanels.typedReporter('map:/a:claude')(null);
    keptPanels.leave('map:/a:claude');
    keptPanels.dropLeft();
    expect(keptPanels.waitingRequests('map:/a:claude', null)).toEqual([]);
  });
});

describe('a request the person stopped', () => {
  const stopped = (nonce: number) => {
    const onOpeningRequestUnsent = vi.fn();
    const screen = props('/a', { openingRequest: { text: 'find', nonce }, onOpeningRequestUnsent });
    keptPanels.seat('project:/a:claude', screen);
    keptPanels.stopReporter('project:/a:claude')(nonce);
    return { screen, onOpeningRequestUnsent };
  };
  const shown = (key: string) => keptPanels.read().find((panel) => panel.key === key)?.props.openingRequest ?? null;

  it('stays for Connect again in its own panel, and goes from there to no other', () => {
    const { screen, onOpeningRequestUnsent } = stopped(90);
    keptPanels.update('project:/a:claude', screen);
    expect(shown('project:/a:claude')).not.toBeNull();
    keptPanels.leave('project:/a:claude');
    keptPanels.seat('project:/a:codex', { ...screen, runtimeId: 'codex' });
    expect(shown('project:/a:codex')).toBeNull();
    expect(onOpeningRequestUnsent.mock.calls).toEqual([[90]]);
  });

  it('is not sent by a panel that opens after its own is gone', () => {
    const { screen } = stopped(91);
    keptPanels.leave('project:/a:claude');
    keptPanels.dropLeft();
    keptPanels.seat('project:/a:claude', screen);
    expect(shown('project:/a:claude')).toBeNull();
  });

  it('may go to another tool once the person connected again, or after a start that failed on screen', () => {
    const { screen } = stopped(92);
    keptPanels.stuckReporter('project:/a:claude')(null);
    keptPanels.stuckReporter('project:/a:claude')(92);
    keptPanels.leave('project:/a:claude');
    keptPanels.seat('project:/a:codex', { ...screen, runtimeId: 'codex' });
    expect(shown('project:/a:codex')?.nonce).toBe(92);
  });
});

const starts = (key: string, text: string) => void keptPanels.turnReporter(key)({ text } as AcpTurnStart);

describe('a request whose turn the switch to another tool ends', () => {
  const [claude, codex] = ['library:/a:claude', 'library:/a:codex'];
  let nonce = 180;
  const asked = (extra: Partial<AcpChatPanelProps> = {}, saysEnded = false) => {
    nonce += 1;
    const screen = props('/a', { parksTurns: 'chosen', openingRequest: { text: 'why', nonce, saysEnded }, ...extra });
    keptPanels.seat(claude, screen);
    starts(claude, 'why');
    keptPanels.sentReporter(claude)(nonce);
    keptPanels.busyReporter(claude)(true);
    keptPanels.update(claude, screen);
    return screen;
  };
  const showCodex = (screen: AcpChatPanelProps) => {
    keptPanels.leave(claude);
    keptPanels.seat(codex, { ...screen, runtimeId: 'codex' });
    keptPanels.update(codex, { ...screen, runtimeId: 'codex' });
    keptPanels.dropLeft();
  };
  const pickCodex = (screen: AcpChatPanelProps) => {
    keptPanels.toolPicker(claude)('codex');
    showCodex(screen);
  };
  const listen = () => {
    const say = vi.fn();
    keptPanels.sayThrough(say);
    return say;
  };
  const toSend = () => keptPanels.read().find((panel) => panel.key === codex)?.props.openingRequest?.nonce ?? null;

  it.each([['a Library question', {}], ['a turn of a dock that parks any', { parksTurns: 'any' }]] as const)(
    'goes to that tool, once: %s', (_what, extra) => {
      const screen = asked(extra);
      pickCodex(screen);
      expect(keys()).toEqual([codex]);
      expect(toSend()).toBe(nonce);
      starts(codex, 'why');
      keptPanels.sentReporter(codex)(nonce);
      keptPanels.update(codex, { ...screen, runtimeId: 'codex' });
      expect(toSend()).toBeNull();
    });

  it('goes to that tool once its dock starts the session, when the switch came before', () => {
    const screen = asked({ parksTurns: 'any' });
    pickCodex({ ...screen, sessionEnabled: false });
    expect(toSend()).toBeNull();
    keptPanels.update(codex, { ...screen, runtimeId: 'codex' });
    expect(toSend()).toBe(nonce);
  });

  it('keeps the name a message calls it by', () => {
    keptPanels.nameRequest(nonce + 1, 'When do we launch?');
    pickCodex(asked());
    expect(keptPanels.waitingRequests(codex, { text: 'why', nonce })[0]?.named).toBe('When do we launch?');
  });

  it.each([
    ['its answer had come', () => keptPanels.busyReporter(claude)(false)],
    ['the person had pressed Stop', () => keptPanels.busyReporter(claude)(true, false, false, null, false, true)],
    ['its turn stays, waiting on its card', () => keptPanels.busyReporter(claude)(true, false, false, null, true)],
    ['its turn stays, chosen to outlive its screen', () => keptPanels.busyReporter(claude)(true, false, true)],
    ['a typed turn runs there now', () => { keptPanels.busyReporter(claude)(false); keptPanels.busyReporter(claude)(true); }],
  ] as const)('is not sent again when %s', (_when, report) => {
    const screen = asked();
    report();
    pickCodex(screen);
    expect(toSend()).toBeNull();
  });

  it('is not sent again when its screen says itself that the turn ended', () => {
    const say = listen();
    pickCodex(asked({}, true));
    expect(toSend()).toBeNull();
    expect(say).not.toHaveBeenCalled();
  });

  it.each([
    ['came back without it', null],
    ['has another one waiting', { text: 'then this', nonce: 900 }],
  ] as const)('is said once not to have finished when its screen %s', (_what, openingRequest) => {
    const say = listen();
    pickCodex({ ...asked({ parksTurns: 'any' }), openingRequest });
    expect(keys()).toEqual([codex]);
    expect(toSend()).toBe(openingRequest?.nonce ?? null);
    expect(say.mock.calls).toEqual([['why', 'cutOff']]);
  });

  it('goes to no tool the person did not pick for it, and is said not to have finished', () => {
    const say = listen();
    showCodex(asked());
    expect(toSend()).toBeNull();
    expect(say.mock.calls).toEqual([['why', 'cutOff']]);
  });

  it('forgets a pick once the person is back with the first tool', () => {
    const say = listen();
    const screen = asked();
    keptPanels.busyReporter(claude)(true, false, false, null, true);
    pickCodex(screen);
    keptPanels.leave(codex);
    keptPanels.seat(claude, screen);
    keptPanels.busyReporter(claude)(true);
    showCodex(screen);
    expect(toSend()).toBeNull();
    expect(say.mock.calls).toEqual([['why', 'cutOff']]);
  });

  it('is not taken back when the panel that has gone reports late that it was not sent, even after a pick back', () => {
    const unsent = vi.fn();
    const screen = asked({ onOpeningRequestUnsent: unsent });
    const report = keptPanels.unsentReporter(claude);
    report(nonce);
    expect(unsent).toHaveBeenCalledOnce();
    pickCodex(screen);
    report(nonce);
    expect(toSend()).toBe(nonce);
    keptPanels.leave(codex);
    keptPanels.seat(claude, screen);
    report(nonce);
    expect(unsent).toHaveBeenCalledOnce();
  });
});

describe('a turn the app ends before its answer', () => {
  const [mine, tool, elsewhere] = ['project:/a:claude', 'project:/a:codex', 'map:/a:claude'];
  const say = vi.fn<(named: string, reason: string) => void>();
  const runs = (extra: Partial<AcpChatPanelProps> = {}) => {
    say.mockReset();
    keptPanels.sayThrough(say);
    keptPanels.park(document.createElement('div'));
    keptPanels.seat(mine, props('/a', extra));
    starts(mine, 'Who owns this?');
    keptPanels.busyReporter(mine)(true);
  };
  const leave = () => {
    keptPanels.leave(mine);
    keptPanels.dropLeft();
  };
  const show = (key: string) => {
    keptPanels.seat(key, props('/a', { runtimeId: key.split(':').at(-1) }));
    keptPanels.dropLeft();
  };
  const host = () => ({ withdraw: vi.fn(), started: vi.fn(), taken: vi.fn(), unsent: vi.fn() });

  it.each([
    ['the tool the person picks, which is not sent typed words', {}, () => { keptPanels.toolPicker(mine)('codex'); keptPanels.leave(mine); show(tool); }, 'cutOff'],
    ['its own screen going', { parksTurns: 'chosen' }, () => { leave(); show(elsewhere); }, 'closed'],
    ['its own screen going for another conversation at once', { parksTurns: 'chosen' }, () => { keptPanels.leave(mine); show(elsewhere); }, 'closed'],
  ] as const)('is said once to have ended for %s', (_by, extra, end, reason) => {
    runs(extra);
    end();
    expect(keys()).not.toContain(mine);
    expect(say.mock.calls).toEqual([['Who owns this?', reason]]);
  });

  it('is left to end by itself while a conversation or a request of another screen waits', () => {
    runs();
    leave();
    show(elsewhere);
    keptPanels.leave(elsewhere);
    expect(keptPanels.keepLeft(elsewhere, props('/a', { openingRequest: { text: 'find', nonce: 950 } }), host())).toBe(false);
    expect(keys()).toContain(mine);
    expect(say).not.toHaveBeenCalled();
  });

  it.each([
    ['had its answer', () => keptPanels.busyReporter(mine)(false)],
    ['was stopped', () => keptPanels.busyReporter(mine)(true, false, false, null, false, true)],
    ['only reads, so it goes on', () => keptPanels.busyReporter(mine)(true, true)],
    ['holds the folder, so it goes on', () => keptPanels.busyReporter(mine)(true, false, true)],
  ] as const)('is not said to have ended when it %s', (_how, report) => {
    runs();
    report();
    leave();
    show(elsewhere);
    expect(say).not.toHaveBeenCalled();
  });

  it('is said once to have ended when it goes on from its card with its screen gone', () => {
    runs({ parksTurns: 'chosen' });
    keptPanels.busyReporter(mine)(true, false, false, null, true);
    leave();
    expect(keys()).toContain(mine);
    expect(say).not.toHaveBeenCalled();
    keptPanels.busyReporter(mine)(true);
    expect(keys()).not.toContain(mine);
    expect(say.mock.calls).toEqual([['Who owns this?', 'closed']]);
  });

  it('is said to have ended by its screen only while that screen stands', () => {
    runs({ parksTurns: 'chosen', openingRequest: { text: 'Who owns this?', shown: 'Refresh the answer', nonce: 951, saysEnded: true } });
    leave();
    expect(say.mock.calls).toEqual([['Refresh the answer', 'closed']]);
  });

  it.each([
    ['is said to have ended', {}, false, [['Who owns this?', 'closed']]],
    ['is left to the row of its fix', { fixId: 'one' }, false, []],
    ['is said to have ended, though its turn outlives its screen', {}, true, [['Who owns this?', 'closed']]],
    ['is left to the card of the host that hears its turn outlive the screen', { onTurnEnded: () => {} }, true, []],
    ['is said to have ended to a host that hears a turn with no card', { onTurnEnded: () => {} }, false, [['Who owns this?', 'closed']]],
  ] as const)('%s when its conversation breaks out of sight', (_what, extra, outlives, said) => {
    runs(extra);
    keptPanels.busyReporter(mine)(true, false, outlives);
    leave();
    keptPanels.crashed(mine);
    expect(keys()).not.toContain(mine);
    expect(say.mock.calls).toEqual(said);
  });

  it('says nothing over the failure a screen shows when its conversation breaks there', () => {
    runs();
    keptPanels.crashed(mine);
    expect(say).not.toHaveBeenCalled();
  });

  it('goes on in a folder where no other conversation starts', () => {
    runs();
    leave();
    keptPanels.seat('map:/b:claude', props('/b'));
    expect(keys()).toContain(mine);
    expect(say).not.toHaveBeenCalled();
  });
});

describe('a door behind a turn, for a screen that comes back without it', () => {
  const door = (nonce: number, text = 'find') => ({ text, nonce, shown: `Door ${text}` });
  const host = () => ({ withdraw: vi.fn(), started: vi.fn(), taken: vi.fn(), unsent: vi.fn() });
  const comeBack = (nonce: number) => {
    keptPanels.seat('project:/a:claude', props('/a', { openingRequest: door(nonce) }));
    keptPanels.busyReporter('project:/a:claude')(true);
    keptPanels.followLeft('project:/a:claude', nonce, host());
    keptPanels.leave('project:/a:claude');
    keptPanels.dropLeft();
    keptPanels.seat('project:/a:claude', props('/a'));
    keptPanels.update('project:/a:claude', props('/a'));
  };
  const carried = () => keptPanels.read()[0]?.props.openingRequest?.nonce;

  it('stays with the conversation until it is sent, through a second time away', () => {
    comeBack(80);
    expect(carried()).toBe(80);
    expect(keptPanels.waitingRequests('project:/a:claude', null)).toMatchObject([{ kind: 'door', nonce: 80, named: 'Door find' }]);
    expect(keptPanels.followLeft('project:/a:claude', 80, host())).toBe(true);
    keptPanels.sentReporter('project:/a:claude')(80);
    keptPanels.update('project:/a:claude', props('/a'));
    expect(carried()).toBeUndefined();
  });

  it('goes with the person to the next tool of its dock, and is named when they leave that one', () => {
    comeBack(83);
    keptPanels.leave('project:/a:claude');
    keptPanels.seat('project:/a:codex', props('/a', { runtimeId: 'codex' }));
    keptPanels.dropLeft();
    keptPanels.update('project:/a:codex', props('/a', { runtimeId: 'codex' }));
    const holders = keptPanels.read().filter((panel) => panel.props.openingRequest?.nonce === 83);
    expect(holders.map(({ key }) => key)).toEqual(['project:/a:codex']);
    expect(keptPanels.waitingRequests('project:/a:codex', null)).toMatchObject([{ nonce: 83, named: 'Door find' }]);
  });

  it('stays with its conversation while another dock of the folder waits for that', () => {
    const say = vi.fn();
    keptPanels.sayThrough(say);
    comeBack(85);
    keptPanels.leave('project:/a:claude');
    keptPanels.seat('map:/a:claude', props('/a'));
    keptPanels.dropLeft();
    expect(carried()).toBe(85);
    expect(say).not.toHaveBeenCalled();
    keptPanels.sayThrough(null);
  });

  it('is said once to be unsent when its agent is gone and another dock takes the folder', () => {
    const say = vi.fn();
    keptPanels.sayThrough(say);
    comeBack(84);
    keptPanels.leave('project:/a:claude');
    keptPanels.busyReporter('project:/a:claude')(false);
    keptPanels.seat('map:/a:claude', props('/a'));
    keptPanels.dropLeft();
    expect(say.mock.calls).toEqual([['Door find', 'alone']]);
    expect(keptPanels.read().map(({ key }) => key)).toEqual(['map:/a:claude']);
    expect(carried()).toBeUndefined();
    keptPanels.seat('project:/a:claude', props('/a', { openingRequest: door(84) }));
    expect(keptPanels.read().every((panel) => !panel.props.openingRequest)).toBe(true);
    keptPanels.sayThrough(null);
  });

  it('gives way to the next request pressed there, and is said to be unsent', () => {
    const say = vi.fn();
    keptPanels.sayThrough(say);
    comeBack(81);
    keptPanels.update('project:/a:claude', props('/a', { openingRequest: door(82, 'write') }));
    expect(carried()).toBe(82);
    expect(say.mock.calls).toEqual([['Door find', 'replaced']]);
    keptPanels.sayThrough(null);
  });
});

describe('a request behind a turn that goes on without its screen', () => {
  const request = { text: 'find', nonce: 70 };
  const leftBehindATurn = (nonce: number) => {
    const host = { withdraw: vi.fn(), started: vi.fn(), taken: vi.fn(), unsent: vi.fn() };
    keptPanels.seat('project:/a:claude', props('/a', { openingRequest: { ...request, nonce } }));
    keptPanels.busyReporter('project:/a:claude')(true);
    expect(keptPanels.followLeft('project:/a:claude', nonce, host)).toBe(true);
    keptPanels.leave('project:/a:claude');
    keptPanels.dropLeft();
    keptPanels.busyReporter('project:/a:claude')(false);
    return host;
  };

  it('tells its host when the agent goes before taking it', () => {
    const host = leftBehindATurn(70);
    keptPanels.stuckReporter('project:/a:claude')(70);
    expect(host.unsent).toHaveBeenCalledOnce();
  });

  it('tells its host once it is sent', () => {
    const host = leftBehindATurn(71);
    keptPanels.sentReporter('project:/a:claude')(71);
    keptPanels.stuckReporter('project:/a:claude')(71);
    expect(host.started).toHaveBeenCalledOnce();
    expect(host.unsent).not.toHaveBeenCalled();
  });

  it('tells its host when another dock of the folder ends the turn', () => {
    const host = leftBehindATurn(72);
    keptPanels.seat('map:/a:claude', props('/a'));
    expect(host.unsent).toHaveBeenCalledOnce();
  });
});

describe('a panel that threw', () => {
  const heard = () => {
    const host = { onOpeningRequestUnsent: vi.fn(), onTurnEnded: vi.fn(), onOpeningRequestSent: vi.fn() };
    keptPanels.seat('map:a', props('/a', { ...host, openingRequest: { text: 'find', nonce: 7 } }));
    return host;
  };

  it('reports a request still waiting as unsent', () => {
    const host = heard();
    keptPanels.crashed('map:a');
    expect(host.onOpeningRequestUnsent.mock.calls).toEqual([[7, true]]);
    expect(host.onTurnEnded).not.toHaveBeenCalled();
  });

  it('ends a busy or held panel as a failed turn, not as an unsent request', () => {
    const busy = heard();
    keptPanels.busyReporter('map:a')(true);
    keptPanels.crashed('map:a');
    keptPanels.reset();
    const held = heard();
    keptPanels.hold('map:a', keptPanels.read()[0]!.props, () => {});
    keptPanels.crashed('map:a');
    for (const host of [busy, held]) {
      expect(host.onOpeningRequestUnsent).not.toHaveBeenCalled();
      expect(host.onTurnEnded).toHaveBeenCalledTimes(1);
    }
  });

  it('tells nobody anything once the request was sent and its turn ended', () => {
    const host = heard();
    keptPanels.sentReporter('map:a')(7);
    keptPanels.busyReporter('map:a')(true);
    keptPanels.busyReporter('map:a')(false);
    keptPanels.crashed('map:a');
    expect(host.onOpeningRequestSent.mock.calls).toEqual([[7]]);
    expect(host.onOpeningRequestUnsent).not.toHaveBeenCalled();
    expect(host.onTurnEnded).not.toHaveBeenCalled();
  });
});
