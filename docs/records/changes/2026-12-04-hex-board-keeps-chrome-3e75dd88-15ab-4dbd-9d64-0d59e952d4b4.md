---
id: 3e75dd88-15ab-4dbd-9d64-0d59e952d4b4
date: 2026-12-04
category: Fixed
---
The hex board keeps its measured surroundings when its layout or size changes with nothing selected. It used to drop them and measure the whole document again 450 ms later, and once more on the next hover, after every vault edit or window resize, and for about a second after the board first appeared.
