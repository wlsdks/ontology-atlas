---
repeated_fixes_schema: repeated-fixes/v1
title: "Words on the screen break in some languages, or a code name stands in their place"
fixes:
  - "5cca02d42dfe35e6c999b8a2bd7ee060e3aa9e46"
  - "27d03fcf449bda027ec9df1430925db1005f687d"
  - "2c27d0c280d42988bd2e2ded053b5573ddb7757e"
  - "74a11d945e6ea2b9f7d24a8293c2cd3f6897c878"
  - "4390a828478c8516c01c621d71a29719b9709283"
  - "3b70617c364faccb7bb6b85451a6adc8bfb831f3"
  - "38fbfedd4101f125cd8b7090bd75784e943ab613"
  - "a76e7a652d3aef9bbd074025bf25ed246c7ba993"
  - "d09e88f360f9b5804f9e09a32fc5cfbb20368c3e"
  - "48878b7a5e1e6882b0fbe43c88718f64bc03dfbb"
---
## What went wrong
New sentences came in with wrong spaces in Japanese or Chinese, or with a Korean ending that does not fit the word before it. In three cases the words were missing, and the screen showed an internal code name instead of a sentence, or could have.

Nothing is lost, but the app looks unfinished to people who do not use it in English. It also stopped the work of others, because the main branch stayed red until someone corrected the words.

## Why nothing stopped it
Checks for this exist. One refuses wrong spaces in Japanese and Chinese, another compares the words that a screen uses with the words it loads. They found most of these cases, but only after the merge. Two repairs say why: the checks chosen for a small change had left them out.

Today a change to the words does name the full set of rule checks. A part of a screen that begins to use new words does not always do so. Most repairs changed only the words, so nothing about the choice of checks got better with them. There are checks for Korean endings too, but they did not catch those sentences.

## Each time
- 5cca02d42dfe35e6c999b8a2bd7ee060e3aa9e46 The Japanese text of the usage display had spaces that Japanese does not use.
- 27d03fcf449bda027ec9df1430925db1005f687d A Korean count in the Library was written with a space, unlike all the others.
- 2c27d0c280d42988bd2e2ded053b5573ddb7757e The Measures screen used words that it did not load.
- 74a11d945e6ea2b9f7d24a8293c2cd3f6897c878 Nine Chinese sentences on the Today screen lacked the space before a name or a number.
- 4390a828478c8516c01c621d71a29719b9709283 A Japanese note in the Harness screen had spaces that Japanese does not use.
- 3b70617c364faccb7bb6b85451a6adc8bfb831f3 The Japanese and Chinese text about sessions working side by side broke the same rules and held up a release.
- 38fbfedd4101f125cd8b7090bd75784e943ab613 When Git could not be started, the Merged screen showed a code name instead of the reason.
- a76e7a652d3aef9bbd074025bf25ed246c7ba993 A Chinese sentence about changes lacked the space before the names of concepts.
- d09e88f360f9b5804f9e09a32fc5cfbb20368c3e A heading in the Harness screen showed a code name, because its words had been deleted as unused in another change.
- 48878b7a5e1e6882b0fbe43c88718f64bc03dfbb Korean endings after a filled-in name or number were wrong in several sentences.
