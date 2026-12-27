import { gatewayScreenLocale, type GatewayScreenLocale } from './gateway-screens';
import en from './work-pieces/en.json';
import ko from './work-pieces/ko.json';

/** A task of the example, named as its section of the Overview. */
export type ExampleTask = 'ship' | 'refund' | 'search' | 'stock';
/** The tasks whose row the list can stand on; the finished one stands above the list. */
export const LISTED_TASKS = ['refund', 'search', 'stock'] as const satisfies readonly ExampleTask[];
export type ListedTask = (typeof LISTED_TASKS)[number];
export type AnswerState = 'waits' | 'allowed' | 'denied';

/** A place in a picture, as shares of its width and height. */
export interface PieceSpot {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface WorkPieces {
  sizes: Record<string, { width: number; height: number }>;
  rows: Record<AnswerState, Record<ListedTask, Record<ExampleTask, PieceSpot>>>;
  answers: Record<'wide' | 'narrow', Record<'allow' | 'deny', PieceSpot>>;
}

/** The store's map with one part selected, as `scripts/download/gateway-capture/store-screens.mjs` frames it. */
const MAP_SIZES = {
  'store-map': { width: 538, height: 202 },
  'store-map-narrow': { width: 282, height: 190 },
} as const;

export type PieceName = keyof typeof en.sizes | keyof typeof MAP_SIZES;

/** Written by the run that shoots the pictures, so a place here is a place in the picture. */
const PIECES: Record<GatewayScreenLocale, WorkPieces> = {
  en: { ...en, sizes: { ...en.sizes, ...MAP_SIZES } },
  ko: { ...ko, sizes: { ...ko.sizes, ...MAP_SIZES } },
};

export function workPieces(locale: string): WorkPieces {
  return PIECES[gatewayScreenLocale(locale)];
}

export function pieceSrc(name: PieceName, locale: string): string {
  return `/gateway/${name}.${gatewayScreenLocale(locale)}.webp`;
}
