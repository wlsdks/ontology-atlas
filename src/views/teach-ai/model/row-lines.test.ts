import { expect, it } from 'vitest';

import { rowLines } from './row-lines';

it.each([
  ['명함 200장 얼마예요? 로고 파일은 있어요.', '명함 200장 얼마예요?', '로고 파일은 있어요.'],
  ['안녕하세요, 사장님.\n\n다음 주 화요일이요. 장미 20송이요.', '다음 주 화요일이요.', '장미 20송이요.'],
  ['안녕하세요, 지난달에 명함 500장 했던 사람이에요.', '지난달에 명함 500장 했던 사람이에요.', null],
  ['안녕하세요~ 수고하십니다! 500장이요', '500장이요', null],
  ['안녕하세요.', '안녕하세요.', null],
  ['Hi there,\nHow much are 200 cards? I have $15.', 'How much are 200 cards?', 'I have $15.'],
  ['Dear Jordan Ellis, how much is it?', 'how much is it?', null],
  ['Hello, How much are 200 cards?', 'How much are 200 cards?', null],
  ['His order is late.', 'His order is late.', null],
  ['こんにちは。名刺200枚はいくらですか。急ぎです。', '名刺200枚はいくらですか。', '急ぎです。'],
  ['您好，老板。名片200张多少钱？很急。', '名片200张多少钱？', '很急。'],
  ['你好像没有回复。', '你好像没有回复。', null],
])('%s', (text, first, second) => {
  expect(rowLines(text)).toEqual([first, second]);
});
