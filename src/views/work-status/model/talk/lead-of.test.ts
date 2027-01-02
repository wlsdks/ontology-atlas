import { expect, it } from 'vitest';

import { leadOf } from './lead-of';

const LONG = 'The cart total now updates as soon as a coupon is entered, and only one coupon stays.';

it.each([
  ['The cart total now updates as soon as a coupon is entered, and only one coupon stays.', 'The cart total now updates as soon as a coupon is entered, and only one coupon stays.', ''],
  ['쿠폰을 넣으면 장바구니 합계가 바로 바뀌고, 쿠폰은 하나만 남아요. 다음.\n\n- 하나', '쿠폰을 넣으면 장바구니 합계가 바로 바뀌고, 쿠폰은 하나만 남아요.', '다음.\n\n- 하나'],
  ['쿠폰 규칙은 `src/coupon/rules.ts` v2.1에 모았고, 합계는 0보다 작아지지 않아요. 끝.', '쿠폰 규칙은 `src/coupon/rules.ts` v2.1에 모았고, 합계는 0보다 작아지지 않아요.', '끝.'],
  ['The **coupon** total now updates at once\nand only one coupon stays in the cart.\n\nMore.', 'The **coupon** total now updates at once and only one coupon stays in the cart.', 'More.'],
])('finds the sentence that says what came of it: %s', (text, lead, rest) => {
  expect(leadOf(text)).toEqual({ lead, rest });
});

it.each([
  ['says only that it is done', '완료했습니다.\n\n바꾼 것은 세 가지예요.'],
  ['says only that it is done, in English', 'I have successfully completed the requested changes. Here is a summary.'],
  ['is a heading', '## 요약\n\n바꿨어요'],
  ['is an underlined heading', `${'The cart total now updates as soon as a coupon is entered now.'}\n---\n\nMore.`],
  ['runs into code', LONG + ' Run this:\n```bash\npnpm a\n\npnpm b\n```\n\nMore.'],
  ['runs into a table', `${LONG}\nName | Cost\n--- | ---\nTea | 2`],
  ['runs into a table of one column', `${LONG}\n| a |\n|---|\n| 1 |`],
  ['breaks its lines', `${LONG}  \nMore.`],
  ['is a list', '- 하나\n- 둘'],
  ['is code', '```ts\nx\n```'],
  ['leads to a list', '다음을 바꿨습니다:\n- 하나'],
  ['is longer than two lines', `${'가'.repeat(180)}.`],
  ['does not end', '쿠폰을 넣으면 장바구니 합계가 바로 바뀌고, 쿠폰은 하나만 남아요'],
  ['ends within a strong passage', '**쿠폰을 넣으면 장바구니 합계가 바로 바뀌고, 쿠폰은 하나만 남아요. 그리고** 끝.'],
  ['would turn what follows into a list', '쿠폰을 넣으면 장바구니 합계가 바로 바뀌고, 쿠폰은 하나만 남아요. 2. 다음'],
])('leaves an answer as it is whose beginning %s', (_, text) => {
  expect(leadOf(text)).toBeNull();
});
