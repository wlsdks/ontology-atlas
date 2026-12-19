---
repeated_fixes_schema: repeated-fixes/v1
title: "The same thing is counted differently on two screens"
stopped: past-cases
could_stop_at: pull-request
fixes:
  - "532765fc06e093d05816b3e92e9721713b2124ce"
  - "ad47c62cda3a8d658f9a774d9e15e87af3d8170e"
  - "63d39751ba41c764dd885f01c4d1e6767c846c7a"
---
## What went wrong

A number on one screen disagreed with the same number on another. One folder of 99 notes showed as 92, 97, 98 and 99 in different places.

## Why nothing stopped it

Each screen's test checked its own number and never put two screens side by side.

## The smallest check

Widen the browser test that every screen change already runs on the map. It opens one folder and reads the number of concepts from the folder chooser, the list and the map. All must be equal.

## Each time

- 532765fc06e093d05816b3e92e9721713b2124ce The list gave a project the number 3 while the map gave it 16.
- ad47c62cda3a8d658f9a774d9e15e87af3d8170e One folder showed several different totals across the list, the map and the full page.
- 63d39751ba41c764dd885f01c4d1e6767c846c7a The folder chooser and Settings said 98 concepts where the map said 97.
