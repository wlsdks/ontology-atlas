import { describe, expect, it } from 'vitest';

import { splitAppRequest } from '../../request-parts';
import type { SeatedRequest } from '@/shared/lib/agent-chat/message-box';
import type { HeldRequest } from '../chat-panel-props';
import { filesInLine, heldRequestStillMeant, planSubmit, seatedRequestText } from './outgoing-request';

const seated: SeatedRequest = { lead: 'Check refunds', detail: 'Look at the billing module.', full: 'Check refunds\n\nLook at the billing module.' };

describe('seatedRequestText', () => {
  it('sends the lead alone when nothing is seated', () => {
    expect(seatedRequestText('hello', null)).toBe('hello');
  });

  it('sends the whole request while the seated lead is untouched', () => {
    expect(seatedRequestText('Check refunds', seated)).toBe(seated.full);
  });

  it('keeps the seated detail behind an edited lead', () => {
    expect(seatedRequestText('Check refunds today', seated)).toBe('Check refunds today\n\nLook at the billing module.');
  });
});

describe('planSubmit', () => {
  const ready = { draft: '  hello  ', status: 'ready' as const, connecting: false, request: null };

  it('sends a trimmed draft to a ready agent', () => {
    expect(planSubmit(ready)).toEqual({ lead: 'hello', text: 'hello', hold: false, tellsUndone: false });
  });

  it('holds the request while the agent is starting', () => {
    expect(planSubmit({ ...ready, status: 'starting', connecting: true })).toEqual({ lead: 'hello', text: 'hello', hold: true, tellsUndone: false });
    expect(planSubmit({ ...ready, mustWait: true })).toEqual({ lead: 'hello', text: 'hello', hold: true, tellsUndone: false });
  });

  it('does nothing for a slash without a name, which the program would take for the first command of its list', () => {
    expect(planSubmit({ ...ready, draft: ' / ' })).toBeNull();
  });

  it('does nothing for a blank draft or an agent that cannot take it', () => {
    expect(planSubmit({ ...ready, draft: '   ' })).toBeNull();
    expect(planSubmit({ ...ready, status: 'thinking' })).toBeNull();
    expect(planSubmit({ ...ready, status: 'starting', connecting: false })).toBeNull();
  });

  it('tells the agent the concept the box names, in a part the bubble folds, and keeps the lead as typed', () => {
    const selected = { slug: 'capabilities/refund', label: 'Refund a payment' };
    const plan = planSubmit({ ...ready, selected })!;
    expect(plan.lead).toBe('hello');
    expect(splitAppRequest(plan.text)).toEqual({ lead: 'hello', detail: 'Selected on the map: `Refund a payment` (`capabilities/refund`)' });
  });

  it('tells of undone files in sight, before the concept, and leaves a command and a request of the app alone', () => {
    const undone = 'I undid `a.md`.';
    const plan = planSubmit({ ...ready, undone, selected: { slug: 'x', label: 'X' } })!;
    expect(splitAppRequest(plan.text).lead).toBe(`hello\n\n${undone}`);
    expect(plan).toMatchObject({ lead: 'hello', tellsUndone: true });
    expect(planSubmit({ ...ready, draft: '/compact', undone })).toMatchObject({ text: '/compact', tellsUndone: false });
    expect(planSubmit({ ...ready, draft: seated.lead, request: seated, undone })).toMatchObject({ text: seated.full, tellsUndone: false });
  });

  it('names five files and counts the others', () => {
    expect(filesInLine(['1', '2', '3', '4', '5', '6', '7'])).toEqual({ files: '`1`, `2`, `3`, `4`, `5`', more: 2 });
  });

  it('keeps the selected concept with words that wait for the folder', () => {
    const plan = planSubmit({ ...ready, mustWait: true, selected: { slug: 'capabilities/refund', label: 'Refund a payment' } });
    expect(plan).toMatchObject({ lead: 'hello', hold: true, tellsUndone: false });
    expect(plan?.text).toContain('capabilities/refund');
  });

  it('adds no selected concept to a request the app wrote or to an agent command', () => {
    const selected = { slug: 'a', label: 'A' };
    expect(planSubmit({ ...ready, draft: 'Check refunds', request: seated, selected })?.text).toBe(seated.full);
    expect(planSubmit({ ...ready, draft: '/compact', selected })?.text).toBe('/compact');
  });

  it('sends the seated request as a whole', () => {
    expect(planSubmit({ ...ready, draft: 'Check refunds', request: seated })?.text).toBe(seated.full);
  });
});

describe('heldRequestStillMeant', () => {
  const held: HeldRequest = { text: 't', lead: 'l', request: null, runtimeId: 'claude', vaultRoot: '/vault' };
  const now = { runtimeId: 'claude', vaultRoot: '/vault', connectStopped: false, status: 'starting' as const };

  it('stays meant for the same agent and folder while it is on its way', () => {
    expect(heldRequestStillMeant(held, now)).toBe(true);
    expect(heldRequestStillMeant(held, { ...now, status: 'ready' })).toBe(true);
    expect(heldRequestStillMeant(held, { ...now, status: 'idle' })).toBe(true);
  });

  it('is dropped for another agent or folder, a stopped connection, or a settled state', () => {
    expect(heldRequestStillMeant(null, now)).toBe(false);
    expect(heldRequestStillMeant(held, { ...now, runtimeId: 'codex' })).toBe(false);
    expect(heldRequestStillMeant(held, { ...now, vaultRoot: '/other' })).toBe(false);
    expect(heldRequestStillMeant(held, { ...now, connectStopped: true })).toBe(false);
    expect(heldRequestStillMeant(held, { ...now, status: 'thinking' })).toBe(false);
    expect(heldRequestStillMeant(held, { ...now, status: 'error' as never })).toBe(false);
  });
});
