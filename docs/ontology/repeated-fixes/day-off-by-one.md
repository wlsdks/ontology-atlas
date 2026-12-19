---
repeated_fixes_schema: repeated-fixes/v1
title: "A day or a date is off by one"
fixes:
  - "22e61b0600d94bffda171177d35c7919510bec51"
  - "d4bd5d0d950dae9cc46560ce6f6fe6524bb67702"
  - "0e03303f615412dded018074d7bdbe0e0ff67434"
  - "ca7e5d11744afe10652a4e29d8c90ef4be15205e"
---
## What went wrong
Atlas said "today" for something from yesterday, or gave a saved answer yesterday's date. It depends on the hour and on where the person lives. An answer saved at 8 in the morning in Seoul was filed under the day before.

The damage is small, but a saved answer keeps its wrong date. It was in the Library workspace, in the map's panel, in Work status and in the usage display.

## Why nothing stopped it
Some places counted blocks of 24 hours instead of calendar days. Others took the date in world time (UTC), or decided the day by one time zone and showed the hour in another. All of that agrees with the truth for most of the day.

The tests used a time in the middle of the day. The repairs added times around midnight, and there is now one shared way to count days. Tests now always run in world time, which makes them steady but also hides a mix-up of time zones unless a test sets another zone. I found no check that stops a screen from counting days in its own way.

## Each time
- 22e61b0600d94bffda171177d35c7919510bec51 Work status showed only an hour, so a session left from yesterday looked like one from this evening.
- d4bd5d0d950dae9cc46560ce6f6fe6524bb67702 The map's panel and the quick document view counted 24 hours, so late last night still read "today".
- 0e03303f615412dded018074d7bdbe0e0ff67434 In the Library, answers and reports saved in the morning in Asia got the date of the day before.
- ca7e5d11744afe10652a4e29d8c90ef4be15205e The usage display could leave out the weekday of a reset that falls after midnight, or add one that was not needed.
