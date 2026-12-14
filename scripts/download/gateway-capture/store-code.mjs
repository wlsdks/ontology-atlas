// The example store's code, as two commits hold it: `STORE_CODE_FIRST` is every file of the first
// commit, `STORE_CODE_PARTIAL_REFUND` every file the second one adds or changes, whole. The order of
// the second map is the order the Overview lists the files in. Text only: nothing here runs.

const MONEY_FIRST = `/** An amount in the currency's smallest unit, so no sum is ever rounded. */
export type Money = number;

export function sum(amounts: readonly Money[]): Money {
  return amounts.reduce((total, amount) => total + amount, 0);
}
`;

const MONEY_PARTIAL = `${MONEY_FIRST}
/**
 * Splits \`total\` over \`weights\` so the parts always add up to it: each part is
 * rounded down and the last one takes what is left.
 */
export function splitByWeight(total: Money, weights: readonly Money[]): Money[] {
  const whole = sum(weights);
  if (whole === 0) return weights.map(() => 0);
  const parts = weights.map((weight) => Math.floor((total * weight) / whole));
  const left = total - sum(parts);
  return parts.map((part, index) => (index === parts.length - 1 ? part + left : part));
}
`;

const packageJson = (version) => `{
  "name": "online-store",
  "version": "${version}",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx src/server.ts",
    "test": "tsx --test tests/*.test.ts"
  }
}
`;

export const STORE_CODE_FIRST = {
  "src/payment/refund.ts": `import type { Money } from "../shared/money";
import { saveRefundRecord, type RefundRecord } from "./refund-record";
import type { SettledPayment } from "./settled-payment";

/** Sends a settled payment back, whole, the way it was paid. */
export async function refundPayment(payment: SettledPayment): Promise<RefundRecord> {
  if (payment.refundedAt) throw new Error("this payment was already refunded");
  const amount: Money = payment.amount;
  await payment.gateway.refund(payment.id, amount);
  return saveRefundRecord({ paymentId: payment.id, amount });
}
`,
  "src/payment/refund-record.ts": `import type { Money } from "../shared/money";

export interface RefundRecord {
  paymentId: string;
  amount: Money;
}

const records: RefundRecord[] = [];

export function saveRefundRecord(record: RefundRecord): RefundRecord {
  records.push(record);
  return record;
}
`,
  "src/payment/settled-payment.ts": `import type { Money } from "../shared/money";

export interface PaymentGateway {
  refund(paymentId: string, amount: Money): Promise<void>;
}

export interface SettledPayment {
  id: string;
  amount: Money;
  gateway: PaymentGateway;
  refundedAt?: string;
}
`,
  "src/order/partial-cancel.ts": `import { openLines, type Order } from "./order-lines";

/** Takes the named items off an order; the others still ship. */
export function cancelLines(order: Order, lineIds: readonly string[]): Order {
  const cancelled = new Set(lineIds);
  const lines = order.lines.map((line) =>
    cancelled.has(line.id) ? { ...line, cancelled: true } : line,
  );
  if (openLines({ ...order, lines }).length === 0) {
    throw new Error("cancel the whole order instead");
  }
  return { ...order, lines };
}
`,
  "src/order/order-lines.ts": `import type { Money } from "../shared/money";

export interface OrderLine {
  id: string;
  price: Money;
  quantity: number;
  cancelled: boolean;
}

export interface Order {
  id: string;
  paymentId: string;
  couponId: string | null;
  lines: readonly OrderLine[];
}

export function openLines(order: Order): OrderLine[] {
  return order.lines.filter((line) => !line.cancelled);
}
`,
  "src/order/cart.ts": `import type { OrderLine } from "./order-lines";

/** Keeps what a shopper means to buy. No stock is held until payment begins. */
export class Cart {
  #lines = new Map<string, OrderLine>();

  put(line: OrderLine): void {
    this.#lines.set(line.id, line);
  }

  lines(): OrderLine[] {
    return [...this.#lines.values()];
  }
}
`,
  "src/order/order-lookup.ts": `import { openLines, type Order } from "./order-lines";

/** What a shopper sees of an order: its number and how many items still ship. */
export function orderSummary(order: Order): { orderId: string; items: number } {
  return { orderId: order.id, items: openLines(order).length };
}
`,
  "src/marketing/coupon-redeem.ts": `import type { Money } from "../shared/money";
import { findCoupon, markUsed } from "./coupon-wallet";

/** The discount a coupon gives on a cart. It is spent when the order is placed. */
export function redeemCoupon(couponId: string, subtotal: Money): Money {
  const coupon = findCoupon(couponId);
  if (coupon.usedAt) throw new Error("this coupon was already used");
  if (subtotal < coupon.minimum) return 0;
  markUsed(couponId);
  return coupon.discount;
}
`,
  "src/marketing/coupon-wallet.ts": `import type { Money } from "../shared/money";

export interface Coupon {
  id: string;
  minimum: Money;
  discount: Money;
  usedAt: string | null;
}

const wallet = new Map<string, Coupon>();

export function addCoupon(coupon: Coupon): void {
  wallet.set(coupon.id, coupon);
}

export function findCoupon(couponId: string): Coupon {
  const coupon = wallet.get(couponId);
  if (!coupon) throw new Error("no such coupon");
  return coupon;
}

export function markUsed(couponId: string): void {
  wallet.set(couponId, { ...findCoupon(couponId), usedAt: new Date().toISOString() });
}
`,
  "src/marketing/coupon-issue.ts": `import type { Money } from "../shared/money";
import { addCoupon } from "./coupon-wallet";

/** Gives one shopper the right to a discount over a minimum amount. */
export function issueCoupon(id: string, minimum: Money, discount: Money): void {
  addCoupon({ id, minimum, discount, usedAt: null });
}
`,
  "src/fulfillment/shipping-fee.ts": `import type { Money } from "../shared/money";

const FREE_FROM: Money = 50_000;
const FEE: Money = 3_000;

/** Who pays for the parcel: the store from the free-shipping amount, the shopper below it. */
export function shippingFee(subtotal: Money): Money {
  return subtotal >= FREE_FROM ? 0 : FEE;
}
`,
  "src/fulfillment/shipment-tracking.ts": `export type ShipmentStep = "ready" | "collected" | "moving" | "delivered";

const STEPS: Record<string, ShipmentStep> = {
  "11": "collected",
  "21": "moving",
  "91": "delivered",
};

/** A carrier's own code in the store's words; an unknown code changes nothing. */
export function shipmentStep(carrierCode: string, last: ShipmentStep): ShipmentStep {
  return STEPS[carrierCode] ?? last;
}
`,
  "src/api/orders.ts": `import { cancelLines } from "../order/partial-cancel";
import type { Order } from "../order/order-lines";

export interface OrderStore {
  load(orderId: string): Promise<Order>;
  save(order: Order): Promise<void>;
}

/** POST /orders/:id/cancel-lines */
export async function postCancelLines(store: OrderStore, orderId: string, lineIds: string[]) {
  const order = cancelLines(await store.load(orderId), lineIds);
  await store.save(order);
  return { status: 200, body: { orderId: order.id } };
}
`,
  "src/notifications/refund-email.ts": `import type { RefundRecord } from "../payment/refund-record";

export function refundEmail(record: RefundRecord): { subject: string; body: string } {
  return {
    subject: "Your refund is on its way",
    body: \`We sent back \${record.amount} for payment \${record.paymentId}.\`,
  };
}
`,
  "src/shared/money.ts": MONEY_FIRST,
  "tests/refund.test.ts": `import assert from "node:assert/strict";
import { test } from "node:test";
import { refundPayment } from "../src/payment/refund";

test("a refund sends back the whole amount", async () => {
  const sent: number[] = [];
  const gateway = {
    refund: async (_id: string, amount: number) => void sent.push(amount),
  };
  await refundPayment({ id: "pay-1", amount: 42_000, gateway });
  assert.deepEqual(sent, [42_000]);
});
`,
  "package.json": packageJson("1.6.0"),
  "README.md": "# Online store\n\nAn example, not a real company.\n",
};

export const STORE_CODE_PARTIAL_REFUND = {
  "src/payment/refund.ts": `import type { Money } from "../shared/money";
import { refundedSoFar, saveRefundRecord, type RefundRecord } from "./refund-record";
import type { SettledPayment } from "./settled-payment";

export interface RefundRequest {
  payment: SettledPayment;
  /** What to send back; the whole payment when absent. */
  amount?: Money;
  /** The order lines this refund is for. */
  lineIds?: readonly string[];
}

/** Sends back part of a settled payment, or what is left of it, the way it was paid. */
export async function refundPayment(request: RefundRequest): Promise<RefundRecord> {
  const { payment, lineIds = [] } = request;
  const left = payment.amount - refundedSoFar(payment.id);
  const amount = request.amount ?? left;
  if (amount <= 0) throw new Error("there is nothing left to refund");
  if (amount > left) throw new Error("a refund cannot be more than what is left of the payment");
  await payment.gateway.refund(payment.id, amount);
  return saveRefundRecord({
    paymentId: payment.id,
    amount,
    remaining: left - amount,
    lineIds: [...lineIds],
  });
}
`,
  "src/order/partial-cancel.ts": `import { discountAfterCancel } from "../marketing/coupon-redeem";
import type { Money } from "../shared/money";
import { linesTotal, openLines, shareOfDiscount, type Order } from "./order-lines";

export interface PartialCancel {
  order: Order;
  /** What goes back to the shopper for the cancelled items. */
  refund: Money;
  /** The discount taken back because the rest no longer reaches the coupon's minimum. */
  discountTakenBack: Money;
}

/** Takes the named items off an order and works out what to refund; the others still ship. */
export function cancelLines(order: Order, lineIds: readonly string[]): PartialCancel {
  const chosen = new Set(lineIds);
  const open = openLines(order);
  const cancelled = open.filter((line) => chosen.has(line.id));
  const kept = open.filter((line) => !chosen.has(line.id));
  if (cancelled.length === 0) throw new Error("none of these items can be cancelled");
  if (kept.length === 0) throw new Error("cancel the whole order instead");

  const discount = discountAfterCancel(order.couponId, order.discount, linesTotal(kept));
  const discountTakenBack = order.discount - discount;
  const paidForCancelled = linesTotal(cancelled) - shareOfDiscount(order, cancelled);
  const refund = Math.max(0, paidForCancelled - discountTakenBack);

  const lines = order.lines.map((line) =>
    chosen.has(line.id) ? { ...line, cancelled: true } : line,
  );
  return { order: { ...order, lines, discount }, refund, discountTakenBack };
}
`,
  "src/marketing/coupon-redeem.ts": `import type { Money } from "../shared/money";
import { findCoupon, markUsed } from "./coupon-wallet";

/** The discount a coupon gives on a cart. It is spent when the order is placed. */
export function redeemCoupon(couponId: string, subtotal: Money): Money {
  const coupon = findCoupon(couponId);
  if (coupon.usedAt) throw new Error("this coupon was already used");
  if (subtotal < coupon.minimum) return 0;
  markUsed(couponId);
  return coupon.discount;
}

/** The discount an order keeps once some items are cancelled: none below the coupon's minimum. */
export function discountAfterCancel(
  couponId: string | null,
  discount: Money,
  keptSubtotal: Money,
): Money {
  if (!couponId) return discount;
  return keptSubtotal < findCoupon(couponId).minimum ? 0 : discount;
}
`,
  "src/payment/refund-record.ts": `import { sum, type Money } from "../shared/money";

export interface RefundRecord {
  paymentId: string;
  amount: Money;
  /** What the store still holds of the payment after this refund. */
  remaining: Money;
  lineIds: string[];
}

const records: RefundRecord[] = [];

export function saveRefundRecord(record: RefundRecord): RefundRecord {
  records.push(record);
  return record;
}

export function refundedSoFar(paymentId: string): Money {
  return sum(records.filter((record) => record.paymentId === paymentId).map((record) => record.amount));
}
`,
  "src/order/order-lines.ts": `import { splitByWeight, sum, type Money } from "../shared/money";

export interface OrderLine {
  id: string;
  price: Money;
  quantity: number;
  cancelled: boolean;
}

export interface Order {
  id: string;
  paymentId: string;
  couponId: string | null;
  /** What the coupon took off the order. */
  discount: Money;
  lines: readonly OrderLine[];
}

export function openLines(order: Order): OrderLine[] {
  return order.lines.filter((line) => !line.cancelled);
}

export function linesTotal(lines: readonly OrderLine[]): Money {
  return sum(lines.map((line) => line.price * line.quantity));
}

/** The part of the order's discount that fell on \`lines\`, by price. */
export function shareOfDiscount(order: Order, lines: readonly OrderLine[]): Money {
  const open = openLines(order);
  const shares = splitByWeight(order.discount, open.map((line) => line.price * line.quantity));
  const wanted = new Set(lines.map((line) => line.id));
  return sum(shares.filter((_, index) => wanted.has(open[index]!.id)));
}
`,
  "src/marketing/coupon-wallet.ts": `import type { Money } from "../shared/money";

export interface Coupon {
  id: string;
  minimum: Money;
  discount: Money;
  usedAt: string | null;
}

const wallet = new Map<string, Coupon>();

export function addCoupon(coupon: Coupon): void {
  wallet.set(coupon.id, coupon);
}

export function findCoupon(couponId: string): Coupon {
  const coupon = wallet.get(couponId);
  if (!coupon) throw new Error("no such coupon");
  return coupon;
}

export function markUsed(couponId: string): void {
  wallet.set(couponId, { ...findCoupon(couponId), usedAt: new Date().toISOString() });
}

/** Gives a coupon back, unused, when nothing it was spent on is left. */
export function giveBack(couponId: string): void {
  wallet.set(couponId, { ...findCoupon(couponId), usedAt: null });
}
`,
  "src/api/orders.ts": `import { giveBack } from "../marketing/coupon-wallet";
import { cancelLines } from "../order/partial-cancel";
import type { Order } from "../order/order-lines";
import { refundPayment } from "../payment/refund";
import type { SettledPayment } from "../payment/settled-payment";

export interface OrderStore {
  load(orderId: string): Promise<Order>;
  save(order: Order): Promise<void>;
  payment(paymentId: string): Promise<SettledPayment>;
}

/** POST /orders/:id/cancel-lines */
export async function postCancelLines(store: OrderStore, orderId: string, lineIds: string[]) {
  const before = await store.load(orderId);
  const { order, refund, discountTakenBack } = cancelLines(before, lineIds);
  if (refund > 0) {
    const payment = await store.payment(order.paymentId);
    await refundPayment({ payment, amount: refund, lineIds });
  }
  if (order.couponId && discountTakenBack > 0) giveBack(order.couponId);
  await store.save(order);
  return { status: 200, body: { orderId: order.id, refund, discountTakenBack } };
}
`,
  "src/api/refunds.ts": `import { refundPayment } from "../payment/refund";
import type { SettledPayment } from "../payment/settled-payment";
import type { Money } from "../shared/money";

/** POST /payments/:id/refunds */
export async function postRefund(payment: SettledPayment, amount?: Money, lineIds?: string[]) {
  const record = await refundPayment({ payment, amount, lineIds });
  return { status: 201, body: record };
}
`,
  "src/notifications/refund-email.ts": `import type { RefundRecord } from "../payment/refund-record";

export function refundEmail(record: RefundRecord): { subject: string; body: string } {
  const partial = record.remaining > 0;
  return {
    subject: partial ? "Part of your order was refunded" : "Your refund is on its way",
    body: partial
      ? \`We sent back \${record.amount} for \${record.lineIds.length} item(s). The rest still ships.\`
      : \`We sent back \${record.amount} for payment \${record.paymentId}.\`,
  };
}
`,
  "src/shared/money.ts": MONEY_PARTIAL,
  "db/migrations/0007_partial_refund.sql": `ALTER TABLE refunds ADD COLUMN remaining integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN discount integer NOT NULL DEFAULT 0;

CREATE TABLE refund_lines (
  refund_id text NOT NULL REFERENCES refunds (id),
  order_line_id text NOT NULL REFERENCES order_lines (id),
  PRIMARY KEY (refund_id, order_line_id)
);
`,
  "tests/refund.test.ts": `import assert from "node:assert/strict";
import { test } from "node:test";
import { refundPayment } from "../src/payment/refund";

function payment(id: string, sent: number[]) {
  const gateway = {
    refund: async (_id: string, amount: number) => void sent.push(amount),
  };
  return { id, amount: 42_000, gateway };
}

test("a refund sends back the whole amount", async () => {
  const sent: number[] = [];
  await refundPayment({ payment: payment("pay-1", sent) });
  assert.deepEqual(sent, [42_000]);
});

test("two partial refunds never send back more than was paid", async () => {
  const sent: number[] = [];
  const paid = payment("pay-2", sent);
  const first = await refundPayment({ payment: paid, amount: 12_000, lineIds: ["shirt"] });
  assert.equal(first.remaining, 30_000);
  await assert.rejects(refundPayment({ payment: paid, amount: 30_001 }));
  assert.deepEqual(sent, [12_000]);
});
`,
  "tests/partial-cancel.test.ts": `import assert from "node:assert/strict";
import { test } from "node:test";
import { addCoupon } from "../src/marketing/coupon-wallet";
import { cancelLines } from "../src/order/partial-cancel";

const line = (id: string, price: number) => ({ id, price, quantity: 1, cancelled: false });

test("the discount is taken back when the rest is below the coupon's minimum", () => {
  addCoupon({ id: "spring", minimum: 50_000, discount: 5_000, usedAt: null });
  const order = {
    id: "order-1",
    paymentId: "pay-1",
    couponId: "spring",
    discount: 5_000,
    lines: [line("shirt", 30_000), line("lamp", 30_000)],
  };
  const result = cancelLines(order, ["shirt"]);
  assert.equal(result.discountTakenBack, 5_000);
  assert.equal(result.order.discount, 0);
});
`,
  "package.json": packageJson("1.7.0"),
};
