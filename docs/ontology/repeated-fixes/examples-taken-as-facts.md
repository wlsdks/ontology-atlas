---
repeated_fixes_schema: repeated-fixes/v1
title: "The MCP tool server takes an example or a comment in a document for a real statement"
fixes:
  - "973fab2e1ee7251c43f8b2cb0414454b73eab185"
  - "a2cf7789a37ef765164b9568265962529bb69c4b"
  - "cd9cd8e389824722fc6cf95ba06b1ee617e3c8c0"
  - "acd7b9bea74fb3dcfdbe9457e004c010e96fa17e"
---
## What went wrong
Documents often hold examples, quotes and hidden comments. The MCP tool server read documents line by line and did not see that a line stood inside an example. It then told the agent something the document never claimed.

In Task navigation evidence, a file named only in an example could be handed over as the place to start work. In the Task agent brief, an example could choose the wrong ability or cancel a real limit of the task. In Repository structure analysis, a product could be described by text from a code sample. The person sees an agent that starts in the wrong place with full confidence.

## Why nothing stopped it
The tests used tidy documents in which every line meant what it said. None had an example that looked like a real statement. Three places read the same kind of document in their own way, so each had to be repaired separately.

They now share one reader that understands the layout of a document, with tests that plant misleading examples. The check on how deeply a project was read still finds its headings line by line, so it is the place I would look at next. I did not see it fail.

## Each time
- 973fab2e1ee7251c43f8b2cb0414454b73eab185 Places in the code that stood only in examples or hidden comments were given to agents as where to work.
- a2cf7789a37ef765164b9568265962529bb69c4b Code samples, comments and quotes could supply the first description of a product.
- cd9cd8e389824722fc6cf95ba06b1ee617e3c8c0 Examples under a concept's "Includes" and "Excludes" could choose an unrelated ability or remove a real limit.
- acd7b9bea74fb3dcfdbe9457e004c010e96fa17e A code name in a sentence, such as "default", was taken for a stated rule, so a quality report said that an agent had lost a rule it never removed.
