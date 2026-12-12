import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OFF_VECTOR_STATUS, type VectorStatus } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { runStage, type RunStage } from './run-stage';
import { useFinishedInView } from './use-finished-in-view';

const status = (fields: Partial<VectorStatus>): VectorStatus => ({ ...OFF_VECTOR_STATUS, ...fields });
const preparing = status({ phase: 'preparing', filesDone: 312, filesTotal: 2000, passagesDone: 1500, passagesTotal: 9800 });
const ready = status({ phase: 'ready', filesDone: 2000, filesTotal: 2000, passagesDone: 9800, passagesTotal: 9800 });
const stage = runStage(preparing, { kind: 'builtin' });

type Props = { running: RunStage | null; status: VectorStatus | null };

function follow(first: Props) {
  return renderHook((props: Props) => useFinishedInView(props.running, props.status), { initialProps: first });
}

describe('the finished stage of a first preparation', () => {
  it('says what is ready when a first preparation ends in view', () => {
    const view = follow({ running: stage, status: preparing });
    view.rerender({ running: null, status: ready });
    expect(view.result.current).toMatchObject({ passages: 9800, files: 2000 });
  });

  it('does not celebrate a folder found ready', () => {
    const view = follow({ running: null, status: null });
    view.rerender({ running: null, status: ready });
    expect(view.result.current).toBeNull();
  });

  it('does not celebrate a resumed update that first read as a preparation', () => {
    const view = follow({ running: stage, status: { ...preparing, updating: false } });
    view.rerender({ running: stage, status: { ...preparing, updating: true } });
    view.rerender({ running: null, status: ready });
    expect(view.result.current).toBeNull();
  });
});
