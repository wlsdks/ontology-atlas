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

export type PieceName = keyof typeof en.sizes;

/** Written by the run that shoots the pictures, so a place here is a place in the picture. */
const PIECES: Record<GatewayScreenLocale, WorkPieces> = { en, ko };

export function workPieces(locale: string): WorkPieces {
  return PIECES[gatewayScreenLocale(locale)];
}

export function pieceSrc(name: PieceName | 'store-map', locale: string): string {
  return `/gateway/${name}.${gatewayScreenLocale(locale)}.webp`;
}
