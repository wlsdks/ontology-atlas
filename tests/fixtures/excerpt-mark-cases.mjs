/** Both excerpt builders (the app's and the generator's) read these the same way. */
export const excerptMarkCases = [
  ['Call `validate_vault` first.', 'Call validate_vault first.'],
  ['Call validate_vault, then get_concept.', 'Call validate_vault, then get_concept.'],
  ['An _emphasised_ word and __two strong__ ones.', 'An emphasised word and two strong ones.'],
  ['_A whole sentence._ Then more.', 'A whole sentence. Then more.'],
  ['Reads `docs/*.md`, __init__ and _private.', 'Reads docs/*.md, __init__ and _private.'],
  ['**검증**은 `vault_agent`가 한다.', '검증은 vault_agent가 한다.'],
];
