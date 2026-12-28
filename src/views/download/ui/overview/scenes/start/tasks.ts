import type { SceneText } from '../../../../lib/scene/scene';
import { BRANCH, EDITS, TEST_COMMAND, type FileEdit } from '../../../opening/scenes/window/example';
import { PHONE_COMMAND, REFUND_BRANCH, REFUND_FILE, REFUND_SEARCH, REFUND_TEST, STOCK_COMMAND } from '../shared/shop';
import { ASKS, LIST_SAVED, OVERLAPS, PAYER_SAVED, REFUND_SAVED, REPORTS, STOCK_SAVED, TESTED, TOTAL_SAVED } from './timeline';

export type TaskId = 'free' | 'phone' | 'stock' | 'refund';
export type Saved = Pick<FileEdit, 'added' | 'removed'> & { readonly path: string };

/** One line of a terminal and when it comes, in seconds; `BEFORE` for one that stands from the start. */
export type Line = { readonly at: number } & (
  | { readonly kind: 'asked' | 'output' | 'said' | 'passed'; readonly words: string }
  | { readonly kind: 'command'; readonly words: string }
  | { readonly kind: 'saved'; readonly file: Saved; /** The file belongs to the part another task changed too. */ readonly overlaps?: true }
);

export interface Task {
  readonly name: string;
  readonly branch: string;
  readonly lines: readonly Line[];
}

export const BEFORE = -1;

const saved = (path: string, added: number, removed: number): Saved => ({ path, added, removed });
const [COUPON, TOTAL, TOTAL_TEST] = EDITS as readonly [FileEdit, FileEdit, FileEdit];

/** The files whose part of the map lights up. */
export const FILES = {
  total: TOTAL,
  payer: saved('src/payer.mjs', 1, 1),
  list: saved('src/orders/list.mjs', 2, 1),
  stock: saved('src/stock.mjs', 6, 1),
  refund: saved(REFUND_FILE, 3, 1),
} as const;

const STOCK_TEST = 'pnpm vitest run src/stock';

/** What the four agents' terminals show: the example shop of every other scene, in the visitor's language where a person or an agent speaks. */
export function tasksOf(text: SceneText): Readonly<Record<TaskId, Task>> {
  const asked = (key: string): Line => ({ at: BEFORE, kind: 'asked', words: text(key) });
  const said = (at: number, key: string): Line => ({ at, kind: 'said', words: text(key) });
  const command = (at: number, words: string): Line => ({ at, kind: 'command', words });
  const output = (...lines: string[]): Line[] => lines.map((words) => ({ at: BEFORE, kind: 'output', words }));
  const passed = (at: number, words: string): Line => ({ at, kind: 'passed', words });
  const save = (at: number, file: Saved): Line => ({ at, kind: 'saved', file });
  const overlaps = (at: number, file: Saved): Line => ({ at, kind: 'saved', file, overlaps: true });

  return {
    free: {
      name: text('free'),
      branch: BRANCH,
      lines: [
        asked('askedFree'),
        command(BEFORE, 'rg -n shippingFee src'),
        ...output('src/total.mjs:21: const fee = shippingFee(sum)'),
        command(BEFORE, 'sed -n 19,21p src/total.mjs'),
        ...output(`  const FREE_FROM = ${text('freeFrom')}`, '  const sum = items.reduce(add, 0)', '  const fee = shippingFee(sum)'),
        said(BEFORE, 'freeFinds'),
        save(BEFORE, COUPON),
        overlaps(TOTAL_SAVED, FILES.total),
        save(3.8, TOTAL_TEST),
        command(4.4, TEST_COMMAND),
        passed(TESTED, 'Tests  214 passed (214)'),
      ],
    },
    phone: {
      name: text('phone'),
      branch: 'order-by-phone',
      lines: [
        asked('askedPhone'),
        command(BEFORE, 'rg -n byNumber src'),
        ...output('src/orders/list.mjs:12: byNumber'),
        said(BEFORE, 'phoneFinds'),
        command(BEFORE, 'ls src/orders'),
        ...output('detail.mjs  list.mjs', 'list.test.mjs'),
        save(LIST_SAVED, FILES.list),
        command(1, PHONE_COMMAND),
        passed(1.8, '✓ src/orders/list.test.mjs'),
        said(2.2, 'phonePlans'),
        overlaps(PAYER_SAVED, FILES.payer),
        command(8.1, PHONE_COMMAND),
      ],
    },
    stock: {
      name: text('stock'),
      branch: 'low-stock',
      lines: [
        asked('askedStock'),
        command(BEFORE, STOCK_COMMAND),
        ...output('src/stock.mjs:18: take(id, n)', 'src/cart.mjs:31: take(id, n)'),
        command(BEFORE, 'ls src'),
        ...output('cart.mjs  mail  orders', 'stock.mjs  total.mjs'),
        said(0.3, 'stockFinds'),
        save(STOCK_SAVED, FILES.stock),
        command(2, STOCK_TEST),
        passed(3.4, '✓ src/stock.test.mjs'),
        said(4.1, 'stockPlans'),
        save(5.8, saved('src/stock.test.mjs', 11, 0)),
        command(7.9, STOCK_TEST),
      ],
    },
    refund: {
      name: text('refund'),
      branch: REFUND_BRANCH,
      lines: [
        asked('askedRefund'),
        command(BEFORE, REFUND_SEARCH),
        ...output('src/orders/list.mjs:4: orderNo: order.id,'),
        command(BEFORE, `sed -n 6,8p ${REFUND_FILE}`),
        ...output('  export function refundMail(order) {', `    const title = \`${text('mailTitle')}\``, '    const body = render(order)'),
        said(BEFORE, 'refundFinds'),
        save(REFUND_SAVED, FILES.refund),
        command(1.6, REFUND_TEST),
        passed(2.4, '✓ src/mail/refund.test.mjs'),
        said(4.2, 'refundPlans'),
      ],
    },
  };
}

/** From when a line another task's change overlaps with is marked, and from when each front terminal's last word rises. */
export const MARKED = OVERLAPS;
export const RAISED: Partial<Record<TaskId, number>> = { free: REPORTS, refund: ASKS };
