import { afterEach, describe, expect, it, vi } from 'vitest';

import { awayProps, folderHolder, keptAwayRuntimeId, keptPanels } from './kept-panels';
import type { AcpChatPanelProps } from '../ui/chat-panel/chat-panel-props';

const props = (vaultRoot: string, extra: Partial<AcpChatPanelProps> = {}): AcpChatPanelProps => ({
  runtimeId: 'claude',
  runtimeLabel: 'Claude',
  vaultRoot,
  resumeLatest: false,
  ...extra,
});

const keys = () => keptPanels.read().map((panel) => panel.key);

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

  it('ends a kept answer when the agent is opened elsewhere for the same folder', () => {
    vi.useFakeTimers();
    keptPanels.seat('map:a', props('/a'));
    keptPanels.busyReporter('map:a')(true);
    keptPanels.leave('map:a');
    keptPanels.dropLeft();
    keptPanels.seat('library:a', props('/a'));
    expect(keys()).toEqual(['library:a']);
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

  it('still ends a turn that may write when a dock opens for the same folder', () => {
    vi.useFakeTimers();
    keptPanels.seat('library:a', props('/a'));
    keptPanels.busyReporter('library:a')(true, false);
    keptPanels.leave('library:a');
    keptPanels.dropLeft();
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['map:a']);
  });

  it('keeps a writing turn chosen to outlive its screen, and makes a dock for the same folder wait on it', () => {
    vi.useFakeTimers();
    const stop = vi.fn();
    keptPanels.seat('library:a:claude', props('/a', { parksTurns: 'chosen' }));
    keptPanels.busyReporter('library:a:claude')(true, false, true, stop);
    keptPanels.leave('library:a:claude');
    keptPanels.dropLeft();
    expect(folderHolder('map:a', '/a')?.stop).toBe(stop);
    expect(folderHolder('map:b', '/b')).toBeNull();
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['library:a:claude', 'map:a']);
    keptPanels.busyReporter('library:a:claude')(false);
    expect(folderHolder('map:a', '/a')).toBeNull();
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
    expect(folderHolder('library:a', '/a')?.key).toBe('map:a');
    expect(folderHolder('map:b', '/b')).toBeNull();

    // Answered from another screen: it runs on, and still nothing else may start in its folder.
    keptPanels.busyReporter('map:a')(true);
    keptPanels.update('library:a', props('/a'));
    expect(folderHolder('library:a', '/a')?.key).toBe('map:a');

    keptPanels.busyReporter('map:a')(false);
    expect(folderHolder('library:a', '/a')).toBeNull();
    keptPanels.update('library:a', props('/a'));
    expect(keys()).toEqual(['project:a', 'library:a']);
  });

  it('starts the next turn of a conversation that once waited without the hold', () => {
    parkWaiting('map:a');
    keptPanels.busyReporter('map:a')(false);
    keptPanels.busyReporter('map:a')(true);
    expect(folderHolder('library:a', '/a')).toBeNull();
  });

  it('lets a read-only turn wait on its card without holding the folder', () => {
    parkWaiting('library:a', {}, true);
    keptPanels.seat('map:a', props('/a'));
    expect(keys()).toEqual(['library:a', 'map:a']);
    expect(folderHolder('map:a', '/a')).toBeNull();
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
    const away = awayProps(props('/a', { onMapIntent, onWorkReceipt, onTurnActivityChange, noticeActions: { openPage: vi.fn(), askNext: vi.fn() } }));
    expect(away.putAway).toBe(true);
    expect(away.onMapIntent).toBeUndefined();
    expect(away.noticeActions).toBeUndefined();
    expect(away.onWorkReceipt).toBe(onWorkReceipt);
    expect(away.onTurnActivityChange).toBe(onTurnActivityChange);
  });

  it('names the tool of the answer left running, so a returning screen reopens that one', () => {
    vi.useFakeTimers();
    expect(keptAwayRuntimeId()).toBeNull();
    keptPanels.seat('map:a:codex', props('/a', { runtimeId: 'codex' }));
    expect(keptAwayRuntimeId()).toBeNull();
    keptPanels.busyReporter('map:a:codex')(true);
    keptPanels.leave('map:a:codex');
    keptPanels.dropLeft();
    expect(keptAwayRuntimeId()).toBe('codex');
  });
});

describe('a typed request', () => {
  const held = { text: 'Tidy', lead: 'Tidy', seatedDetail: null, runtimeId: 'claude', vaultRoot: '/a' };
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
    expect(handed('project:/a:codex')).toEqual([held]);
    expect(keptPanels.handedTaker('project:/a:codex')()).toEqual([held]);
    expect(keptPanels.handedTaker('project:/a:codex')()).toEqual([]);
  });

  it('waits for the dock to open again when its panel went with the dock', () => {
    seated('map:/a:claude');
    keptPanels.typedReporter('map:/a:claude')(held);
    keptPanels.leave('map:/a:claude');
    keptPanels.dropLeft();
    expect(keys()).toEqual([]);
    expect(keptPanels.waitingRequests('map:/a:claude', null)).toMatchObject([{ kind: 'words', text: 'Tidy' }]);
    seated('map:/a:claude');
    expect(handed('map:/a:claude')).toEqual([]);
  });

  it('is nothing to give back once it was sent', () => {
    seated('map:/a:claude');
    keptPanels.typedReporter('map:/a:claude')(held);
    keptPanels.typedSentReporter('map:/a:claude')();
    keptPanels.typedReporter('map:/a:claude')(null);
    keptPanels.leave('map:/a:claude');
    keptPanels.dropLeft();
    expect(keptPanels.waitingRequests('map:/a:claude', null)).toEqual([]);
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
