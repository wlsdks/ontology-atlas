import { useEffect, useRef, useState } from 'react';

import { createJudge } from '@/shared/lib/work-status/late-read';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { afterRest, holdFor, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { readField, readFieldLights, type FieldLight, type FieldLightsRead, type FieldRead } from '@/shared/lib/work-status/tauri-work-status-field';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

const LIGHTS_INTERVAL_MS = 5000;
/** A pane being resized is laid out once it is still this long. */
const RESIZE_REST_MS = 150;
/** Rust forgets the names this long after the last ask, and the page forgets the lit ones with it. */
const NAMES_HELD_MS = 10_000;

export interface FieldLights {
  /** `null`: the next ask is for all of them. */
  serial: number | null;
  /** By path from the repository's top. */
  byPath: ReadonlyMap<string, FieldLight>;
  /** Lit files past those sent. */
  more: number;
  /** Worktrees that are not lit: too many uncommitted files, or past the 64 read. */
  leftOut: readonly string[];
}

export interface FieldState {
  /** The newest layout, kept while another is asked for; `null` until the first answer. */
  field: FieldRead | null;
  lights: FieldLights;
}

export interface FieldAsk {
  /** `null`: nothing is asked. */
  root: string | null;
  worktreeIds: readonly string[];
  width: number;
  height: number;
}

export const NO_LIGHTS: FieldLights = { serial: null, byPath: new Map(), more: 0, leftOut: [] };
const NOTHING: FieldState = { field: null, lights: NO_LIGHTS };

/** `held` with one answer worked in: all of it when it is whole, else only what changed since; itself when nothing did. */
export function withLights(held: FieldLights, answer: FieldLightsRead): FieldLights {
  if (!answer.whole && answer.serial === held.serial && answer.more === held.more && answer.leftOut.join() === held.leftOut.join()) return held;
  const byPath = new Map(answer.whole ? [] : held.byPath);
  for (const path of answer.gone) byPath.delete(path);
  for (const light of answer.lights) byPath.set(light.path, light);
  return { serial: answer.serial, byPath, more: answer.more, leftOut: answer.leftOut };
}

const keyOf = ({ worktreeIds, width, height }: FieldAsk) => `${width}x${height}:${worktreeIds.join()}`;
const isShown = () => document.visibilityState === 'visible';

/**
 * The files of `ask.worktreeIds` laid out in the pane, and every five seconds the lit ones, while
 * the page is shown. An answer that is not there yet leaves what is held; a field Git could not list
 * is asked for again once the lights name a newer generation.
 */
export function useField(ask: FieldAsk): FieldState {
  const [state, setState] = useState<{ root: string | null; read: FieldState }>({ root: null, read: NOTHING });
  const wanted = useLatestRef(ask);
  const askAgain = useRef<() => void>(() => undefined);
  const { root, width, height } = ask;
  const isMeasured = width > 0 && height > 0;

  useEffect(() => {
    if (!root || !isMeasured) return undefined;
    let isOver = false;
    let isBusy = false;
    let isFieldDue = true;
    /** Something else was asked for while a round was under way. */
    let isAskedAgain = false;
    let laidOutFor = '';
    let held = NOTHING;
    const judgeField = createJudge(LIGHTS_INTERVAL_MS);
    const judgeLights = createJudge(LIGHTS_INTERVAL_MS);
    let next: CancelDelay | undefined;
    let forgetting: CancelDelay | undefined;

    const hold = (read: FieldState) => {
      held = read;
      setState({ root, read });
    };
    const layOut = async () => {
      isFieldDue = false;
      const { worktreeIds, width: across, height: down } = wanted.current;
      laidOutFor = keyOf(wanted.current);
      const reply = judgeField(await readField(root, worktreeIds, across, down));
      if (isOver) return;
      // eslint-disable-next-line no-restricted-syntax -- the field held stays and is asked for again; the app log holds the code
      const field = reply.kind === 'ok' ? reply.value : null;
      if (field === null) isFieldDue = true;
      else hold({ field, lights: field.generation === held.field?.generation ? held.lights : NO_LIGHTS });
    };
    /** Whether the lights named a newer field, whose dots mean other files. */
    const light = async () => {
      if (held.field === null || isFieldDue) return false;
      const { generation } = held.field;
      const reply = judgeLights(await readFieldLights(root, generation, held.lights.serial));
      // Git had no time to list a worktree again within the lights' deadline; the field has more.
      if (reply.kind === 'late') isFieldDue = true;
      // eslint-disable-next-line no-restricted-syntax -- the lights held stay and are asked for again; the app log holds the code
      const answer = reply.kind === 'ok' ? reply.value : null;
      if (isOver || answer === null || !isShown()) return false;
      if (answer.generation !== generation) return true;
      const lights = withLights(held.lights, answer);
      if (lights !== held.lights) hold({ field: held.field, lights });
      return false;
    };
    const round = async () => {
      if (isBusy) return;
      next?.();
      isBusy = true;
      isAskedAgain = false;
      try {
        if (isFieldDue) await layOut();
        if (await light()) {
          await layOut();
          await light();
        }
      } catch (error) {
        reportWebviewError('unhandledrejection', error);
      } finally {
        isBusy = false;
        if (!isOver && isShown()) next = pollAgain(() => void round(), isAskedAgain ? 0 : LIGHTS_INTERVAL_MS);
      }
    };
    askAgain.current = () => {
      if (laidOutFor === keyOf(wanted.current)) return;
      isFieldDue = true;
      isAskedAgain = true;
      if (isShown()) void round();
    };
    const onVisibility = () => {
      next?.();
      forgetting?.();
      if (isShown()) void round();
      else forgetting = holdFor(() => hold({ field: held.field, lights: NO_LIGHTS }), NAMES_HELD_MS);
    };
    if (isShown()) void round();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      isOver = true;
      next?.();
      forgetting?.();
      askAgain.current = () => undefined;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [root, isMeasured, wanted]);

  const asked = keyOf(ask);
  useEffect(() => afterRest(() => askAgain.current(), RESIZE_REST_MS), [asked]);

  return state.root === root ? state.read : NOTHING;
}
