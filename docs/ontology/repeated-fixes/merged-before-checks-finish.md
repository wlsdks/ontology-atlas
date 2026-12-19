---
repeated_fixes_schema: repeated-fixes/v1
title: "The merge tool misreads whether the checks have finished"
fixes:
  - "f944a258ebaeca961cb8082ba304f35d60d8c8a8"
  - "c309bc958d8b6dbcb32ece1c6f72d88c9d2ebbc4"
  - "584e549d2dae54798cb1293b85bf824318b8608d"
  - "0263dc718bff6b202f558585a965d35ff992a5f1"
  - "f4bc62496abdbe7e63c1245f5f4d0ce8015d7ba4"
  - "f77064a1696c14708f2b09ced6052fde6baeb069"
  - "fda845dc1e43d7965937918c1889271388cd484b"
  - "544bea85e755ffe8bbd1e97e89355edbe8992553"
---
## What went wrong
A tool merges finished changes into the main branch when their checks are green. It sometimes took "still running" or "started again" for green, and the main branch got a fault that showed minutes later. At other times it took "no computer was free" for a failure, and sent good work back to the end of the line.

Those who met it are the people who build Atlas. One repair counted 16 halted merges that later went in unchanged; 11 of them had only lacked a free computer.

## Why nothing stopped it
GitHub reports a check in many ways: waiting, cancelled, started again, never begun, never listed. The tool knew some of them and guessed the others. Its tests use a made-up GitHub that could only give the answers someone had already thought of.

The repairs added the new answers to that made-up GitHub, and real recorded answers are now among the tests. A kind of answer that nobody has seen yet can still be misread, because the tests cannot know it.

## Each time
- f944a258ebaeca961cb8082ba304f35d60d8c8a8 A cancelled check that had already been started again under another name was still read as missing.
- c309bc958d8b6dbcb32ece1c6f72d88c9d2ebbc4 A change was merged while its Windows check was still running, and that check failed five minutes later.
- 584e549d2dae54798cb1293b85bf824318b8608d When a check could never start, the tool waited the full 90 minutes.
- 0263dc718bff6b202f558585a965d35ff992a5f1 A correction pushed while the checks ran was ignored, and the old version was tested on.
- f4bc62496abdbe7e63c1245f5f4d0ce8015d7ba4 Checks that no computer had picked up were counted as failures, so good changes lost their place.
- f77064a1696c14708f2b09ced6052fde6baeb069 If the newest main branch could not be fetched, the tool went on with an old picture of it and could merge over a change it never saw.
- fda845dc1e43d7965937918c1889271388cd484b Mac checks that no computer had picked up turned the whole result red.
- 544bea85e755ffe8bbd1e97e89355edbe8992553 A change was merged seconds after its Windows and Mac checks had been started again, and Windows failed 16 minutes later.
