/**
 * The repository of the example: an invented online shop, laid out in map units. `y` runs away from
 * the reader. Its names are code, the same in every language.
 */

export interface Place {
  readonly kind: 'part' | 'file' | 'dust';
  readonly x: number;
  readonly y: number;
  /** How high it stands over the ground, which is also what gives it a shadow. */
  readonly height: number;
  readonly radius: number;
  /** The index of the part it belongs to; a part names itself. */
  readonly part: number;
  readonly name: string;
}

/** Each part of the shop, where it lies and the files it holds. */
const PARTS: readonly (readonly [x: number, y: number, files: string])[] = [
  [120, -30, 'checkout payment coupon-apply receipt retry fee summary currency'],
  [405, 160, 'orders cancel list detail reorder export status search print'],
  [10, 215, 'coupon coupon.test rules expiry stack code issue'],
  [560, -120, 'shipping zones carrier track label address fee-table'],
  [190, 400, 'member login profile grade address-book points leave'],
  [760, 330, 'stock reserve restock alert count move audit supplier'],
  [-300, 420, 'product option gallery price tag review related sort'],
  [980, 20, 'support ticket faq chat refund-ask macro survey'],
  [480, 560, 'points earn spend expire history-log rule'],
  [-420, 60, 'cart merge quantity save-later total-bar guest'],
  [-190, -190, 'total total.test round tax discount bundle'],
  [330, -300, 'pay-key gateway webhook capture void ledger settle'],
  [860, -260, 'returns pickup inspect exchange reason label-return'],
  [-560, 330, 'search index suggest filter synonym rank'],
  [60, 680, 'event banner popup schedule target entry draw'],
  [800, 640, 'admin role log menu session access report'],
  [1180, 420, 'mail template queue bounce sender digest'],
  [-420, 740, 'category tree breadcrumb slug merge-cat hide'],
  [1240, -120, 'analytics funnel cohort visit export-csv goal'],
  [330, 860, 'theme layout font color icon dark'],
  [1120, 760, 'batch cron retry-job lock clean archive'],
  [-760, 120, 'wish share notify folder limit'],
  [-820, 620, 'seller contract payout fee-seller shop'],
  [640, 980, 'locale format plural date unit'],
  [-80, 960, 'image resize cdn alt upload'],
];

/** The files the example speaks of: the file nearest to each point takes the name, in this order. */
const TOLD = {
  round: [-20, -90, 'round.mjs'],
  total: [70, -80, 'total.mjs'],
  totalTest: [165, 20, 'total.test.mjs'],
  rules: [25, 140, 'rules.mjs'],
  coupon: [-60, 235, 'coupon.mjs'],
  history: [455, 225, 'history.mjs'],
  payment: [205, -105, null],
  earlierOrders: [410, 55, null],
} as const;

/** The turn from one grain of dust to the next that never lines them up in rows. */
const GOLDEN_ANGLE = 2.39996;
const FULL_TURN = 6.283;

export interface Repository {
  readonly places: readonly Place[];
  /** Each file joined to its part, as two indexes into `places`. */
  readonly links: readonly (readonly [part: number, file: number])[];
  /** The files the example speaks of, as indexes into `places`. */
  readonly told: Readonly<Record<keyof typeof TOLD, number>>;
}

/** Lays out the same repository every time: the scatter comes from a fixed seed. */
export function layRepository(): Repository {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const places: Place[] = [];
  const links: [number, number][] = [];
  for (const [x, y, names] of PARTS) {
    const files = names.split(' ');
    const part = places.push({ kind: 'part', x, y, height: 24, radius: 8.5, part: places.length, name: '' }) - 1;
    const firstAngle = random() * 6;
    files.forEach((file, index) => {
      const angle = firstAngle + (index / files.length) * FULL_TURN + (random() - 0.5) * 0.35;
      const distance = 52 + random() * 46;
      const fileX = x + Math.cos(angle) * distance;
      const fileY = y + Math.sin(angle) * distance;
      const radius = 3.6 + random() * 2;
      links.push([part, places.push({ kind: 'file', x: fileX, y: fileY, height: 12, radius, part, name: `${file}.mjs` }) - 1]);
      const grains = 7 + Math.floor(random() * 16);
      const firstGrain = random() * 6;
      for (let grain = 0; grain < grains; grain += 1) {
        const around = firstGrain + grain * GOLDEN_ANGLE;
        const away = 10 + 5.3 * Math.sqrt(grain + 0.6) + (random() - 0.5) * 3;
        places.push({
          kind: 'dust',
          x: fileX + Math.cos(around) * away,
          y: fileY + Math.sin(around) * away,
          height: 2.5,
          radius: 0.85 + random() * 0.75,
          part,
          name: '',
        });
      }
    });
  }

  const taken = new Set<number>();
  const told = Object.fromEntries(
    Object.entries(TOLD).map(([role, [x, y, name]]) => {
      const index = nearestFile(places, x, y, taken);
      taken.add(index);
      const place = places[index]!;
      // What was left out lies flat on the ground until it rises, so it throws no shadow of its own.
      places[index] = { ...place, name: name ?? place.name, height: role === 'history' ? 0 : place.height };
      return [role, index];
    }),
  ) as Repository['told'];
  return { places, links, told };
}

function nearestFile(places: readonly Place[], x: number, y: number, taken: ReadonlySet<number>): number {
  let nearest = 0;
  let least = Infinity;
  places.forEach((place, index) => {
    if (place.kind !== 'file' || taken.has(index)) return;
    const distance = (place.x - x) ** 2 + (place.y - y) ** 2;
    if (distance < least) {
      least = distance;
      nearest = index;
    }
  });
  return nearest;
}
