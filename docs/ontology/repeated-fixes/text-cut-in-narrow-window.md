---
repeated_fixes_schema: repeated-fixes/v1
title: "Text is cut off in a narrow window or panel"
fixes:
  - "80c42dc29b8be8b24000ba99fc9565f57576d4fc"
  - "c0a4edd59db3fbccc4b3949d842e19e2b9f681e6"
  - "8ea71d2f21c045155c662ebdb7bfeb6175e512ee"
  - "f23a4b1aafe4a5f10ab0bf07e221592ac4f8d3f4"
  - "84c7ac1f19b4e83eb200cbb6e33adc44623fe2ec"
  - "6f136c85ec7e16cad75ab184c6132155c33d65f9"
  - "b4861858f8fb7ec3d04eafe614981a2c54b8798f"
  - "a50b80a57a95b4ce20c74e9c969f060411278f92"
  - "fc1b46b48d612c7277067d56e6bcfd94a058339f"
---
## What went wrong
At the smallest window the app allows, or in a narrow side panel, text ended in three dots or ran out of its box. Often the missing part was the one people needed: the end of a file path, the name of the setting to correct, the command to copy. It was worse in Japanese and Chinese and where letters are wider.

It happened on the Git, Agents and Harness screens, in the agent panel, in the Library workspace and on the download pages.

## Why nothing stopped it
Two browser tests open the main screens at the smallest size. They look for parts that stick out of the window. Text that is cut inside its own box does not stick out, and neither test opens every panel or every language.

They are also rarely run. The list names them when shared styles or the side bar change, not when a screen itself changes, and the daily full browser run leaves them out. I asked the list about two of the repaired screens, and it named neither test. Four of the nine repairs changed no test; one of them, on the download page, says that an existing sweep had already failed on the main branch.

## Each time
- 80c42dc29b8be8b24000ba99fc9565f57576d4fc On the Library's Sources page the share "100%" did not fit its space where letters are wider.
- c0a4edd59db3fbccc4b3949d842e19e2b9f681e6 The line under the agent panel's title lost its last words.
- 8ea71d2f21c045155c662ebdb7bfeb6175e512ee In the Harness screen the note beside a file name broke inside its words.
- f23a4b1aafe4a5f10ab0bf07e221592ac4f8d3f4 On the Overview page up to four file paths ended in three dots.
- 84c7ac1f19b4e83eb200cbb6e33adc44623fe2ec A Git error was cut to one line, so the name of the setting to correct was never shown.
- 6f136c85ec7e16cad75ab184c6132155c33d65f9 On the Japanese and Chinese download pages a command was cut before the name it needs.
- b4861858f8fb7ec3d04eafe614981a2c54b8798f The connection text to copy on the Agents screen hid its end behind a sideways scroll.
- a50b80a57a95b4ce20c74e9c969f060411278f92 In a narrow window not all tabs of the Harness screen could be seen.
- fc1b46b48d612c7277067d56e6bcfd94a058339f Two file paths were shortened so much that they could not be told apart.
