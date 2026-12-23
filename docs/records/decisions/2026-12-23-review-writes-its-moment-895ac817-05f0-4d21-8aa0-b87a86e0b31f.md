---
id: 895ac817-05f0-4d21-8aa0-b87a86e0b31f
date: 2026-12-23
---
## 2026-12-23 — A review writes its moment, not only its day

**Why**: `reviewed_at` held a plain day, so a review made on the day its code moved could not be told from one made before it. The app remembered the time only while it ran: after a restart, or after another folder was opened, every part reviewed that day was listed again.

**Prior**: `reviewed_at` stays a mark only a person sets, as recorded on 2026-09-02; the review digest already leaves the review keys out, so the new value moves no approval.

**Decision**: A review pressed in the app writes `reviewed_at` as the person's local time with its offset, to the second, for example `2026-12-23T14:05:12+09:00`. Where a time is written it is compared with the moment the code changed. A plain day stays valid and keeps its rule: it counts from the next day on, and on the same day only for a deleted file. A value that is no real day or time, or lies in the future, counts for nothing. Whether an approval still describes its document is answered by Rust alone, which now names those documents beside the review queue. Every reader was checked: the schema and validation, the digest, the MCP answer, Documents, the map, Domains and Review accept both forms, and a Rust test holds the validation, the digest and the MCP reading to it.

**Dissent**: An older version of the app compares the value as text, so it can count a same-day review made before the change as one made after it. A time also tells readers of the file when in the day the person worked, which a day did not.

**Falsifier**: A reader of the vault that refuses or misreads a full time, or a person who does not want the hour of a review in a shared file.

**Owner**: Ontology Atlas owner
