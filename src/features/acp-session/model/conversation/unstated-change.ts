import { nextEventId, type AcpEvent } from './acp-events';

/**
 * `events` with a line saying Atlas refused a change the agent did not describe. An agent can try the
 * same change many times in one turn, so one line stands for all of them after a request.
 */
export function withUnstatedChangeNotice(events: readonly AcpEvent[]): AcpEvent[] {
  for (let index = events.length - 1; index >= 0 && events[index]!.kind !== 'user'; index -= 1) {
    const event = events[index]!;
    if (event.kind === 'notice' && event.text === 'unstated-change') return [...events];
  }
  return [...events, { kind: 'notice', id: nextEventId(), text: 'unstated-change' }];
}
