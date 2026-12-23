import { render } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it } from 'vitest';

import { useLibraryWorkActivity } from './use-library-work-activity';

type Agent = Parameters<typeof useLibraryWorkActivity>[0]['agent'];

const SCOPE = 'folder:a';

function agentAt(status: string): Agent {
  return {
    route: 'local',
    localCompile: { status, originVaultScope: SCOPE, toolActivity: null, turn: { id: 'turn-1' }, writtenPaths: [],
      card: { proposal: { changes: [{ files: [{ path: 'wiki/plan.md' }] }] } } },
  } as unknown as Agent;
}

/** Records what each commit showed, so a frame drawn before the report is folded in is caught. */
function Probe({ agent, seen }: { agent: Agent; seen: Array<string | null> }) {
  const { libraryWorkActivity } = useLibraryWorkActivity({
    workVaultScope: SCOPE as never, nativeVaultRootPath: '/vault', wikiRevisionStamp: new Map(), ownSaves: new Map(), agent,
  });
  useLayoutEffect(() => {
    seen.push(libraryWorkActivity.current?.workId ?? null);
  });
  return null;
}

describe('useLibraryWorkActivity', () => {
  it("shows the local agent's wait in the commit that brings its report, never a frame later", () => {
    const seen: Array<string | null> = [];
    const view = render(<Probe agent={agentAt('running')} seen={seen} />);
    seen.length = 0;
    view.rerender(<Probe agent={agentAt('waiting')} seen={seen} />);
    expect(seen[0]).toBe('local:turn-1');
  });

  it('keeps the wait in hand when the folder opens with it', () => {
    const seen: Array<string | null> = [];
    render(<Probe agent={agentAt('waiting')} seen={seen} />);
    expect(seen.at(-1)).toBe('local:turn-1');
  });
});
