import { describe, expect, it } from 'vitest';
import { comeForward, happen, STAGE, STILL, UNSEEN, whoseTurn, type ChapterId, type Scene, type SceneEvent, type Seen } from './chapters';

const after = (events: SceneEvent[], from: Scene = UNSEEN) => events.reduce(happen, from);

describe('a scene', () => {
  it('plays once by itself, beat by beat, and rests on the last', () => {
    const plays = after([{ kind: 'seen' }]);
    expect(plays).toMatchObject({ is: 'plays', beat: null, run: 1 });
    const over = after([{ kind: 'beat', beat: 0 }, { kind: 'beat', beat: 1 }, { kind: 'beat', beat: 2 }, { kind: 'over' }], plays);
    expect(over).toMatchObject({ is: 'rests', beat: 2, isAtOnce: false });
    expect(happen(over, { kind: 'seen' })).toBe(over);
  });

  it('left while it plays, stands on its last beat; left before or after, stays as it was', () => {
    expect(after([{ kind: 'seen' }, { kind: 'beat', beat: 0 }, { kind: 'left' }])).toMatchObject({ is: 'rests', beat: 2, isAtOnce: true });
    expect(happen(UNSEEN, { kind: 'left' })).toBe(UNSEEN);
    const chosen = after([{ kind: 'seen' }, { kind: 'chosen', beat: 1 }]);
    expect(happen(chosen, { kind: 'left' })).toBe(chosen);
  });

  it('stops where a press puts it, whatever its clock still says', () => {
    const chosen = after([{ kind: 'seen' }, { kind: 'chosen', beat: 1 }, { kind: 'beat', beat: 2 }, { kind: 'over' }]);
    expect(chosen).toMatchObject({ is: 'rests', beat: 1 });
  });

  it('plays anew from its first beat', () => {
    expect(happen(STILL, { kind: 'replay' })).toMatchObject({ is: 'plays', beat: 0, run: 1 });
  });
});

describe('whose turn it is', () => {
  const seen = (all: Partial<Record<ChapterId, [number, number]>>) => new Map<ChapterId, Seen>(Object.entries(all).map(([id, [share, fromMiddle]]) => [id as ChapterId, { share, fromMiddle }]));
  it('goes to the scene nearest the middle that is seen well enough', () => {
    expect(whoseTurn(seen({ tasks: [0.7, 300], waiting: [0.9, 40] }), null, false)).toBe('waiting');
    expect(whoseTurn(seen({ tasks: [0.5, 10] }), null, false)).toBeNull();
  });
  it('stays with the one that plays until it is all but gone', () => {
    expect(whoseTurn(seen({ tasks: [0.3, 500], waiting: [0.9, 40] }), 'tasks', true)).toBe('tasks');
    expect(whoseTurn(seen({ tasks: [0.1, 700], waiting: [0.9, 40] }), 'tasks', true)).toBe('waiting');
    expect(whoseTurn(seen({ tasks: [0.3, 500], waiting: [0.9, 40] }), 'tasks', false)).toBe('waiting');
  });
});

describe('a part that comes forward', () => {
  const [across, down] = [992, 533];
  const edges = (part: Parameters<typeof comeForward>[0]) => {
    const { x, y, scale } = comeForward(part, across, down);
    return { left: x, top: y, right: x + part.box[2] * scale, foot: y + part.box[3] * scale, scale };
  };
  it('stands at its true size, whole on the stage, wherever it was', () => {
    for (const box of [[0, 0, 340, 200], [STAGE[0] - 340, STAGE[1] - 200, 340, 200]] as const) {
      const at = edges({ picture: 'any', box });
      expect(at.scale).toBe(1);
      expect([at.left >= 16, at.top >= 16, at.right <= across - 16, at.foot <= down - 16]).toEqual([true, true, true, true]);
    }
  });
  it('shrinks when the stage is smaller than it', () => {
    expect(edges({ picture: 'any', box: [84, 150, 1400, 172] }).right).toBeLessThanOrEqual(across - 16);
  });
});
