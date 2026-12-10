---
id: 6ee8e29e-171b-472a-bc8c-745a29af8710
date: 2026-12-10
category: Fixed
---
An Excel row written as an empty self-closing row (`<row r="3"/>`, as some writers do for a styled row) no longer takes the cells of the row after it, so those cells are now cited under their own row number (`s1r4`) rather than the empty row above (`s1r3`); a citation written against the old anchor points one row up.
