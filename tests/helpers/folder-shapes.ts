/**
 * Small folders that each hold one thing a real one may hold and a tidy sample does not: a concept
 * two others claim, one nested in its own kind, one only named. Where several surfaces work out the
 * same fact, these are the folders they part ways in.
 */

const note = (kind: string, title: string, fields: Record<string, string | string[]> = {}): string =>
  `---\n${Object.entries({ kind, title, ...fields }).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n\nText.\n`;

const SHOP: Readonly<Record<string, string>> = {
  'shop.md': note('project', 'Shop', { domains: ['domains/pay', 'domains/order'] }),
  'domains/pay.md': note('domain', 'Pay', { capabilities: ['capabilities/refund', 'capabilities/charge'] }),
  'domains/order.md': note('domain', 'Order', { capabilities: ['capabilities/cart'] }),
  'capabilities/refund.md': note('capability', 'Refund', { domain: 'domains/pay', elements: ['elements/ledger'] }),
  'capabilities/charge.md': note('capability', 'Charge', { domain: 'domains/pay', elements: ['elements/card'] }),
  'capabilities/cart.md': note('capability', 'Cart', { domain: 'domains/order' }),
  'elements/ledger.md': note('element', 'Ledger'),
  'elements/card.md': note('element', 'Card'),
};

const { 'shop.md': _project, ...WITHOUT_PROJECT } = SHOP;
void _project;

export const FOLDER_SHAPES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'every concept sits in one place': SHOP,
  'capabilities of two domains share an element': {
    ...SHOP,
    'capabilities/cart.md': note('capability', 'Cart', { domain: 'domains/order', elements: ['elements/ledger', 'elements/card'] }),
  },
  'two domains list one capability': {
    ...SHOP,
    'domains/order.md': note('domain', 'Order', { capabilities: ['capabilities/cart', 'capabilities/refund'] }),
  },
  'two domains list a capability that states none': {
    ...SHOP,
    'domains/order.md': note('domain', 'Order', { capabilities: ['capabilities/cart', 'capabilities/refund'] }),
    'capabilities/refund.md': note('capability', 'Refund', { elements: ['elements/ledger'] }),
  },
  'a domain read first lists a capability of another': {
    ...Object.fromEntries(Object.entries(SHOP).filter(([path]) => path !== 'domains/order.md')),
    'areas/order.md': note('domain', 'Order', { capabilities: ['capabilities/cart', 'capabilities/refund'] }),
  },
  'a capability lists an element of another domain': {
    ...SHOP,
    'elements/ledger.md': note('element', 'Ledger', { domain: 'domains/order' }),
  },
  'a capability holds a capability': {
    ...SHOP,
    'capabilities/refund.md': note('capability', 'Refund', { domain: 'domains/pay', contains: ['capabilities/partial'], elements: ['elements/ledger'] }),
    'capabilities/partial.md': note('capability', 'Partial refund', { elements: ['elements/split'] }),
    'elements/split.md': note('element', 'Split'),
  },
  'a domain holds a domain': {
    ...SHOP,
    'domains/pay.md': note('domain', 'Pay', { capabilities: ['capabilities/refund', 'capabilities/charge'], contains: ['domains/fees'] }),
    'domains/fees.md': note('domain', 'Fees', { capabilities: ['capabilities/fee'] }),
    'capabilities/fee.md': note('capability', 'Fee', { domain: 'domains/fees' }),
  },
  'an element holds an element': {
    ...SHOP,
    'elements/ledger.md': note('element', 'Ledger', { elements: ['elements/row'] }),
    'elements/row.md': note('element', 'Row'),
  },
  'both ends state their relation': {
    ...SHOP,
    'capabilities/refund.md': note('capability', 'Refund', { domain: 'domains/pay', dependencies: ['capabilities/charge'], relates: ['capabilities/cart'] }),
    'capabilities/charge.md': note('capability', 'Charge', { domain: 'domains/pay', dependencies: ['capabilities/refund'], relates: ['capabilities/refund'] }),
    'capabilities/cart.md': note('capability', 'Cart', { domain: 'domains/order', relates: ['capabilities/refund'] }),
  },
  'one pair is joined in several ways': {
    ...SHOP,
    'capabilities/refund.md': note('capability', 'Refund', {
      domain: 'domains/pay',
      dependencies: ['capabilities/charge'],
      broader: ['capabilities/charge', 'capabilities/cart'],
      relates: ['capabilities/charge'],
    }),
  },
  'elements state relations of their own': {
    ...SHOP,
    'elements/ledger.md': note('element', 'Ledger', { dependencies: ['elements/card', 'capabilities/cart'], relates: ['capabilities/charge'] }),
    'elements/card.md': note('element', 'Card', { dependencies: ['capabilities/refund'] }),
  },
  'a domain holds elements itself': {
    ...SHOP,
    'domains/order.md': note('domain', 'Order', { capabilities: ['capabilities/cart'], elements: ['elements/loose', 'elements/card'] }),
    'elements/loose.md': note('element', 'Loose', { dependencies: ['capabilities/refund'] }),
  },
  'concepts sit in no domain': {
    ...SHOP,
    'capabilities/alone.md': note('capability', 'Alone', { dependencies: ['capabilities/cart'], elements: ['elements/own'] }),
    'elements/own.md': note('element', 'Own'),
    'elements/stray.md': note('element', 'Stray', { dependencies: ['elements/own'] }),
  },
  'relations name concepts nobody wrote': {
    ...SHOP,
    'capabilities/cart.md': note('capability', 'Cart', { domain: 'domains/order', dependencies: ['capabilities/stock'], elements: ['elements/basket'] }),
  },
  'domains state relations to concepts of other domains': {
    ...SHOP,
    'domains/order.md': note('domain', 'Order', { capabilities: ['capabilities/cart'], dependencies: ['domains/pay', 'capabilities/refund', 'capabilities/alone'] }),
    'capabilities/alone.md': note('capability', 'Alone'),
    'capabilities/charge.md': note('capability', 'Charge', { domain: 'domains/pay', dependencies: ['domains/order'], relates: ['domains/pay'] }),
  },
  'documents are about concepts': {
    ...SHOP,
    'docs/refunds.md': note('document', 'How refunds work', { describes: ['capabilities/refund', 'domains/pay'], dependencies: ['capabilities/charge'] }),
    'capabilities/cart.md': note('capability', 'Cart', { domain: 'domains/order', relates: ['docs/refunds'] }),
  },
  'no project is written': WITHOUT_PROJECT,
  'two projects share a domain': {
    ...SHOP,
    'shop.md': note('project', 'Shop', { domains: ['domains/pay'] }),
    'desk.md': note('project', 'Desk', { domains: ['domains/order', 'domains/pay'] }),
  },
  'concepts have a name per language': {
    ...SHOP,
    'domains/pay.md': note('domain', 'Pay', { display: 'Payments', display_ko: '결제', capabilities: ['capabilities/refund'] }),
    'domains/order.md': note('domain', 'Order', { display: 'Orders', capabilities: ['capabilities/cart'] }),
  },
};
