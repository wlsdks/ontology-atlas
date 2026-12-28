/** The files of the released Git screen's own example: an online store with one piece of work not committed yet. */

export type Sign = ' ' | '+' | '-';
/** One line of a changed file. `words` are its parts, every second one what changed inside the line. */
export interface ChangedLine {
  readonly number: number | null;
  readonly sign: Sign;
  readonly words: readonly string[];
}

export interface ChangedFile {
  readonly name: string;
  readonly folder: string;
  readonly added: number;
  readonly removed: number;
  readonly isNew: boolean;
  readonly lines: readonly ChangedLine[];
}

const line = (number: number | null, sign: Sign, ...words: string[]): ChangedLine => ({ number, sign, words });
const SAME = ' ';

/** The shop's own words in the one Markdown file, in the visitor's language; what changed stands between two bars. */
const parted = (sentence: string) => sentence.split('|');

export const changedFiles = (text: (key: string) => string): readonly ChangedFile[] => [
  {
    name: 'shipping-fee.md',
    folder: 'docs/ontology/capabilities',
    added: 1,
    removed: 1,
    isNew: false,
    lines: [
      line(18, SAME, ''),
      line(19, SAME, '## Includes'),
      line(20, SAME, ''),
      line(null, '-', ...parted(`- ${text('feeWas')}`)),
      line(21, '+', ...parted(`- ${text('feeIs')}`)),
      line(22, SAME, `- ${text('feeAgain')}`),
    ],
  },
  {
    name: 'shipping-fee.ts',
    folder: 'src/fulfillment',
    added: 4,
    removed: 2,
    isNew: false,
    lines: [
      line(3, SAME, 'const FREE_FROM: Money = 50_000;'),
      line(4, SAME, 'const FEE: Money = 3_000;'),
      line(5, '+', 'const REMOTE_AREA: Money = 2_500;'),
      line(6, SAME, ''),
      line(null, '-', 'export function shippingFee(subtotal: Money): Money {'),
      line(null, '-', '  ', 'return ', 'subtotal >= FREE_FROM ? 0 : FEE;'),
      line(8, '+', 'export function shippingFee(subtotal: Money', ', remote = false', '): Money {'),
      line(9, '+', '  ', 'const fee = ', 'subtotal >= FREE_FROM ? 0 : FEE;'),
      line(10, '+', '  return remote ? fee + REMOTE_AREA : fee;'),
      line(11, SAME, '}'),
    ],
  },
  {
    name: 'package.json',
    folder: '',
    added: 1,
    removed: 1,
    isNew: false,
    lines: [
      line(1, SAME, '{'),
      line(2, SAME, '  "name": "online-store",'),
      line(null, '-', '  "version": "1.', '7', '.0",'),
      line(3, '+', '  "version": "1.', '8', '.0",'),
      line(4, SAME, '  "private": true,'),
    ],
  },
  {
    name: 'shipping-fee.test.ts',
    folder: 'tests',
    added: 8,
    removed: 0,
    isNew: true,
    lines: [
      line(1, '+', 'import assert from "node:assert/strict";'),
      line(2, '+', 'import { test } from "node:test";'),
      line(3, '+', 'import { shippingFee } from "../src/fulfillment/shipping-fee";'),
      line(4, '+', ''),
      line(5, '+', 'test("a remote area pays the surcharge even when shipping is free", () => {'),
      line(6, '+', '  assert.equal(shippingFee(60_000), 0);'),
      line(7, '+', '  assert.equal(shippingFee(60_000, true), 2_500);'),
      line(8, '+', '});'),
    ],
  },
];

/** The earlier commits, newest first, by the keys of their subject and day. */
export const EARLIER = ['tests', 'cartTest', 'cartKept', 'refund', 'store'] as const;
