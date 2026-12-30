import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../../../messages/en.json';
import { momentAt, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { TalkSeat } from './TalkSeat';

const answered = talkOf({ stands: 'answered', turns: [turnOf('one', { endedAt: momentAt(9), ended: { kind: 'whole' } })] });
const draw = (talk: typeof answered, isAskedInTerminal: boolean, onOpenTerminal = vi.fn()) => {
  render(<IntlProvider locale="en" messages={en}><TalkSeat talk={talk} isAskedInTerminal={isAskedInTerminal} nowMs={0} onOpenTerminal={onOpenTerminal} /></IntlProvider>);
  return onOpenTerminal;
};

it('says that a dialog of the program waits in the terminal, with the way there, though the talk is answered', () => {
  const opened = draw(answered, true);
  expect(screen.getByTestId('talk-seat')).toHaveTextContent(en.workStatus.conversation.inTerminal);
  expect(screen.getByRole('status')).toHaveTextContent(en.workStatus.conversation.inTerminal);
  fireEvent.click(screen.getByTestId('talk-open-terminal'));
  expect(opened).toHaveBeenCalledOnce();
});

it.each([['nothing waits there', answered, false], ['the agent is at work', talkOf({ stands: 'works' }), true]] as const)('says nothing of it where %s', (_, talk, isAsked) => {
  draw(talk, isAsked);
  expect(screen.queryByTestId('talk-seat')).toBeNull();
});
