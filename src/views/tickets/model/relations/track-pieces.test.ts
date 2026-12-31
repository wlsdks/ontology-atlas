import { expect, it } from 'vitest';

import { PICTURE } from './picture-places';
import { MOST_PIECES, trackPieces } from './track-pieces';

it('draws one piece a ticket while each is 3 px wide, and the shares of all above that', () => {
  for (let of = 1; of <= 2_000; of += 1) {
    for (const changed of new Set([1, Math.ceil(of / 3), Math.floor(of / 2), of - 1, of])) {
      if (changed < 1) continue;
      const pieces = trackPieces(changed, of);
      const says = `${changed} of ${of}`;
      expect(pieces.kind, says).toBe(of <= MOST_PIECES ? 'each' : 'share');
      expect(pieces.rest, says).toBe(of - changed);
      if (pieces.kind === 'each') {
        expect(pieces.changed, says).toBe(changed);
        expect((PICTURE.trackWidth - pieces.gap * (of - 1)) / of, says).toBeGreaterThanOrEqual(3);
      } else if (changed === of) {
        expect(pieces.changedWidth, says).toBe(PICTURE.trackWidth);
      } else {
        expect(pieces.gap, `${says}: one bar`).toBe(0);
        const rest = PICTURE.trackWidth - pieces.changedWidth;
        expect(Math.min(rest, pieces.changedWidth), `${says}: neither side is lost`).toBeGreaterThanOrEqual(3);
        expect(Math.abs(pieces.changedWidth - (PICTURE.trackWidth * changed) / of), `${says}: the share is true`).toBeLessThanOrEqual(3);
      }
    }
  }
});
