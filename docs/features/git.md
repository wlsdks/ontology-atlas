---
title: Git
doc_type: feature
status: current
area: git
routes: [/git]
---

# Git

### Summary descriptions and committed history

The installed map compares domain/project descriptions with their committed
membership history. It reads commit/time references first, then one body at a
time, stopping when both latest change dates are established. Each body stays
bound to its listed commit even if HEAD moves. Missing-file revisions are
skipped; a failed read never finalizes a partial comparison.

Each historical body is limited to 2 MiB of complete UTF-8. Git output reads
have a 10-second deadline; the frontend starts no further reads after its
30-second traversal budget. Reference logs are limited to 64 KiB each and
retained reference strings to 2 MiB, within the existing 64-node and
40-default/200-maximum revision limits. Oversized, unreadable or timed-out
history shows that the comparison is unavailable and points to Git for
inspection. Other nodes keep independently established results. No summary
text, working file or Git history is rewritten.

Historical reads use local objects only. An unavailable object is an incomplete
comparison, not a deleted-file revision, and does not trigger a remote fetch.

Git discovery also requires the selected vault to lie within the resolved
working tree. A repository configuration cannot redirect a granted folder's
operations into an unrelated working tree.

### `/git` — Git (primary desktop destination; redesigned 2026-07-27; named "Git" in both locales since 2026-09-19)

The rail tile (`navRail.git`), the page headline (`atlasGit.title`) and the tile's title (`atlasGit.tileTitle*`) say **Git** in Korean and English; until 2026-09-19 the Korean said the plain word for "record" and the English said "History". The owner asked why the screen hid the word: Atlas keeps no history of its own — durable history, restore and discard are git's — so the plain name is the honest one. Git's trademark policy (Software Freedom Conservancy, U.S. reg. 4680534) permits factual reference to the Git software and identifying it as a component of a product; only portmanteaus, implied affiliation and the logo need permission. Sentences that describe the act (`initButton`, `scopeNotice`, `stepStart`) keep their verb.

Architecture was added without replacing this destination. Git keeps its primary
desktop rail tile, uncommitted-change badge, `G G` shortcut, and contextual
change-review, snapshot, and history links. The badge is the count the screen shows
beside Commit (`use-uncommitted-count.ts`): documents changed since the last commit.

**One sentence on what this screen does**: Verify what concept I changed and decide whether to leave it in one git commit. Therefore, the most prominent things on the screen are **the list of changed concepts and the "Commit" button** pair; everything else is either evidence for that judgment or merely the top/bottom borders of the screen.

The screen layout splits into two stages. First, **is this screen even in a state to do work** (`data-stage`) — if no vault is selected yet or it is not a Git repository, it stops here. If it can work, it then splits by **whether there is something to decide now** (`data-shape`).

#### State where work cannot start yet (`no-vault` · `not-initialized` · `loading` · `error`)
- These states (`no-vault` · `not-initialized` · `error`) are drawn as the shared feature stage (`FeatureStage`), centred in the window under the header bar: an artwork of a history rail whose top change is not recorded yet, the task as the title, the three connect steps in one row and this state's action. While the action is hovered or focused, the pending change in the artwork becomes a commit. `loading` is the centred wait every page uses, since the state after it is usually the workbench
- The header bar names the destination; from 1024px the workbench's location line stands at the bar's right; below that it is the workbench's first row. A branch too long for the bar truncates, and hovering it shows the whole branch and upstream
- Shows what to do in one line: Open app → select folder → start recording.
  Registering a remote repository is optional so it's not included in this line. No additional menus or decorative links here

#### State with uncommitted changes (`decide`)
- Left: the timeline — the "now" row for uncommitted changes, then the past steps. Clicking the "now" row opens the uncommitted changes on the right
- Right, **read as documents** (owner direction B, 2026-09-19 — "the design itself is poor", chosen from three sketched directions): one line of totals (`1 added · 2 edited`), then a chip per changed document named by its concept with its status mark and kind glyph (non-concept files such as `.gitignore` are chips too, in the file face, after the documents), then the chosen document **whole, in the reading face**, with the changed lines marked where they are — an added line on the success tint, a removed line on the danger tint and struck through, still readable. The leading `---` block is kept apart as the front matter box (`atlasGit.docReaderInfoBox`) in the mono face; headings and list items keep their shape. No `+`, no `-`, no terminal face for prose, no kind label over a single row, no header repeating the left row. The whole document comes from `git_document_diff` (the file with every line as context; an untracked file is all added lines); when that read is unavailable the hunk diff from `git_diff` is drawn instead and the header says so
- The document with changed lines opens by default; a newly created document opens on its own chip. The document's one destructive door, discard, sits at the foot of the document
- Bottom fixed bar (left column): Indigo-filled `Leave N items` button → confirmation step (editable commit title, whether to push, default off). Text explaining what is being recorded is also here — because files are actually written here
- The body wears the page box (2026-12-12): the track and the columns start at the title bar's folder name and end at its right edge (104 at 1440, 232 at 1920), and a wider window adds equal margins instead of wider columns. Two columns from `lg`, the timeline at `--git-timeline-w` (330 to 400px, one whole concept name per row at the 1040 window). The third context column (the concept's neighbours, the document's commits) is built only where it fits beside the timeline and a 540px reader, from about 1560px; at 1920 the three are 400, 620 and 500px, and the Commit and Push presses sit about 900px apart instead of 1150

#### State with nothing to leave (`recall`)
- Does not split into 2 columns. A single-screen view where **the previous commit list is the body**
- What's in one commit line: how recent · simple summary (`Added 3 · Modified 2`) · author · short hash. Expanding shows full hash · ISO format time · **original commit title** (record needed for later tracking)
- The primary button position remains inactive (`All left`). If the button disappears entirely based on state, users have to figure out what to press next every time
- The list is one tab stop; arrows, Page Up/Down, Home and End move between its rows and Enter presses one (2026-09-19, the Library lists' roving hook). Doors that could only open on a refusal are not drawn: no restore door on a file the commit deleted, no discard door on a never-committed or renamed document.
- The list reads ten steps at a time and **ends with a fact, never a blank** (2026-09-19): while git holds older steps, the last row is `Show older steps` and fetches the next ten in place; once the first step is on screen, a quiet last line says so. Before this, ten were read and the column simply stopped, so a folder with forty steps kept thirty out of reach with nothing on screen to say it. The depth a person opened is remembered with the read, so returning to the folder keeps it
- **The rail's Git dot follows the folder too** (2026-09-19): it used to re-read only on mount and on window focus, so after a commit or a restore the Git screen could say "Everything committed" while the rail still showed the dot until the window lost and regained focus. It now also re-reads once per `vault-changed` the watcher reports (coalesced, still no polling).
- **The screen follows the folder while it is open** (2026-09-19): the app's file watcher already emits `vault-changed` for the loaded vault; this screen now listens and re-reads status, diff and history (read-only, debounced) so the count on the commit button and the preview line describe the folder as it is now, not as it was on arrival. While this screen is itself writing (a commit, `git init`, a remote action) the watcher's echo of that write is skipped because each of those paths re-reads when it finishes

#### Only simple language on screen
- Commit titles automatically created by Atlas (`ontology snapshot: +3 concepts, …`) are converted to human language when shown on screen. Conversely, manually written commits or those made by other tools are left as-is since the original text is already human language (`describeSnapshotSubject`). This holds in every place the title is drawn (2026-09-19): the row's third column says `automatic title · 1 edited` for such a step, since an automatic title carries no *why*, and the commit detail's headline is the same human wording with the raw title kept one line down as the audit trail. Until then the rule held only for rows without a concept to name; on the real screen, where the name column holds the concept, every automatic step read `ontology snapshot: ~1 u…`
- Git's internal notation (`diff --git` · `index <sha>..<sha>` ·
  `@@ -a,b +c,d @@`) is not exposed on screen. However, a dashed line is **left** for skipped sections — hiding the fact that it was skipped makes that diff a lie

#### Restoring one document (2026-09-19)
The screen's own copy had promised that earlier content can be brought back (`atlasGit.notInitializedHint`) while no restore existed. Now one Tauri command, `git_restore_file(vault, path, source)`, puts **exactly one document** back to its content at `source` with `git restore --source --worktree --staged -- <path>`, and two doors on screen open it:
- **Discard** (`source = HEAD`): on the chosen document in the uncommitted list, when it has ever been committed. The confirm says how many added and removed lines go away, that git holds no copy of them so this cannot be undone, and that the other N uncommitted documents stay as they are. A never-committed document gets no door, because discarding it would be deleting it; the Rust side refuses that too (`restore-untracked`).
- **Restore this version** (`source = <hash>`): in a commit's detail, under the file list for the active file, and in the default concept lens for the focused concept's own document. The door reads "Restore this version"; the file it puts back is named in its tooltip, its accessible name and the confirm step, so which document it acts on is known before anything changes (2026-12-10, one statement per fact). The confirm names the document and the commit's time, says when the document's own uncommitted lines would go with it, that the result stays an uncommitted change the person can read line by line and discard, and which of the commit's other documents stay untouched.
- Both doors replace only what the page showed: a document another program wrote to since the page read it is left as it is, the message says so, and the page reads it again (`RestoreOver` in `src-tauri/src/git/document.rs`).
- After a restore from a commit the screen shows the result: the "now" row is selected with that document chosen, so the restored lines are what the right column reads, the same rule as after a commit. After a discard the document simply leaves the list.
- While Git is stopped in a merge, rebase, cherry-pick or revert, both doors are refused (`restore-during-operation`): the index holds both sides, and `git restore --staged` would keep one without saying so. A document in conflict is refused the same way when no operation is named (a squash merge, a stash pop). A document Git was told not to look at (ignored, assume-unchanged, skip-worktree) is refused while it is on disk (`restore-hidden-change`), because status cannot say it holds text no commit has. A restore over uncommitted lines says before the press that Discard cannot bring those lines back (`restoreConfirmLandsOver`).
- The command refuses a path outside the vault (`restore-path-invalid`), a source without the document (`restore-source-missing`), and a source whose frontmatter identity, read by the vault's own reader (a key's last value; only text declares a `uid` or `slug`, so a number, a boolean, a list, a map or empty text is none), differs from the file on disk in `uid` or `slug`, or drops any uid the file's `merged_uids` lists (each trimmed, as the graph resolves them) (`restore-identity-mismatch`), because neighbours link to the current identity and `git restore` is identity-blind. Every refusal on screen ends with the sentence that the document was not changed (`atlasGit.restoreFailedSafe`). Decision record: `docs/records/decisions/2026-09-19-record-screen-restores-one-document-*.md`.

#### Documents a repository's own filter covers (2026-12-22)
Git can pass a file through a program when it stores it and again when it writes it (a filter, chosen in `.gitattributes`). A tool that encrypts files in Git registers that program in the repository's own config when the person unlocks the repository. Atlas starts no program that only a repository names, since a planted one could name anything, so it cannot store or write such a document as the person's own Git does. It then does neither:
- **Commit, Restore, Discard and Pull are refused whole** with `git-repository-filter` and the documents' names, before anything changes: no file, no index entry, no branch. A commit does not leave the document out and record the rest, because that is a step nobody asked for. A filter on a document the press does not touch refuses nothing. A pull is refused when it would write such a document, or when it is a merge over an unsaved edit of one, which Git would first store in a commit of its own; the commits it received stay.
- **Status does not call one changed when it cannot know.** Git compares content only through the filter. A document whose file times differ from Git's record is named in `uncompared`, one line under the sync track says so, and it is in no count and no diff. A new, staged or deleted one is still a change, since Git knows that without the content.
- The same holds for a scheduled recheck and its undo (held before any document is rewritten), a workaround fix (no worktree is made; its commit refuses a file with any filter, the person's own too, since it stores bytes as they are) and Workshop's cleanup (a worktree holding such a file is kept, since Put back could not make it again).
- A filter in the person's own global Git config runs as in a terminal, and Push sends what is already committed. The check is one place, `hardened-git/src/replaced_filters.rs`: every Git run Atlas starts passes through it, and a verb it does not know is refused over any such file.

#### A commit that would record what the person did not mean to, and one that does not end (2026-12-22)
- **A file taken out of Git and kept on this computer** (`git rm --cached .env`) refuses the whole commit with `commit-removed-kept` and the names, before anything changes. A commit of a folder reads each file of the last commit from the disk again, ignored or not, so it would record the text the person had just taken out. A terminal's `git commit` records the removal. A rename that changes only letter case is not one of these.
- **An edit Git was told not to show** (`git update-index --assume-unchanged .env`, then a change) refuses the commit the same way, with `commit-unseen-edits`. Status leaves such an edit out, and a commit of the folder would record it. A marked file without an edit refuses nothing, and one marked `--skip-worktree` is left out by the commit itself (`src-tauri/src/git/unseen_edits.rs`).
- **A commit that does not finish** within five minutes, a hook that waits for example, is ended with every process it started. Git is told to end and has five seconds, in which it takes its own lock files away; what is left is then killed. Before, it was killed at once, and the `index.lock` it left made every later Git command fail, a terminal's too. Atlas removes no lock itself. On Windows the run's job ends at once, so a lock can stay there.

#### One document's own timeline (2026-09-19)
A commit's detail lists **the other steps that changed the focused document** — under the restore door in the concept lens and under the file list in the files lens — read from `git_history` scoped to that path (its optional `path` argument, bounded to the vault like every path the screen hands back). Twelve are read plus one more, so the list can say when older steps exist. Pressing a row jumps to that step; when the step lies below the depth the list has read, the list reads on a page at a time until the row exists, then selects it and scrolls it into view. Before this, "when else did this concept change" meant scanning every row for the concept's name.

**The jump keeps the document** (2026-09-25). The step opens on the same document, in the lens it was read in — the same concept pressed, or the same file open — and that chip or row is brought into view. A step that deleted the document opens it in the files lens, where the missing restore door is explained. A step whose file list does not hold the document (git lists a merge that resolved a conflict in the document's history, but prints no files for a merge) says so in the reader and selects nothing in its place: no other document is chosen for the person, no restore door is drawn, and the document's own steps stay listed beneath. Only a press on another chip or file, or a plain press on a step in the list, moves the selection. Before this the jump cleared the focus, so the older step opened on its first document — the vault guide in a first commit — and the restore door beneath it put back `README.md` instead of the document being followed (found with the real-bridge QA harness on a real git vault).

#### What a step changed, read in its default lens (2026-09-25)
- "Concepts changed" counts concepts by the census rule (`isCanonicalConcept`): the vault README (`vault-readme`) is a file of the step, listed under "Files changed", never a concept chip, a row's name or a document's "Other commits that changed this document" title. A real vault's founding step read 99 over 98 concept documents. A kind the map does not draw (`document`, `vault-readme`, an unknown kind) wears the vault tree's page mark, never the element's glyph.
- The concepts lens reads what the step wrote in the focused concept's document first, in the same whole-document reader as the files lens, then the document's other steps, then the selected concept's facts as a plain list: domain, project, belongs to, contains, depends on, used by, and the name an agent uses. Each neighbour is a press that selects it. The small neighbour drawing is gone (2026-12-10): it restated the list as a picture.

#### Where the steps can go (2026-09-25)
The header's location line and the dock's last line say which of four states the branch is in, read from `git_status` without contacting any remote (`hasOrigin` comes from `git remote get-url origin`, plus `detached` and `headShortHash`):
- **Tracking** — the branch has an upstream: `main → origin/main` with Fetch, Pull and Push.
  The three action buttons, Commit, Push and Pull, read Git's own verbs in Latin script in every
  language (2026-12-14), as a developer types them; the prose around them keeps each language's
  own word.
- **No remote** — no `origin` at all: "No remote repository yet" and the address form that registers one. This is the only state that form appears in; anywhere else it would have rewritten a real `origin` with `git remote set-url`, which is what it did before for every branch without an upstream.
- **Never sent** — `origin` exists and this branch was never pushed: the line offers one press to send it and record `origin/<branch>` as its upstream. With uncommitted changes the press opens the commit confirm first, like Push, and its hint names the first send.
- **Detached HEAD** — a commit is checked out: the badge shows its short hash instead of `HEAD`, and both lines say sending needs a branch. No button.
A bridge that does not report `hasOrigin` is read as unknown, never as "no remote": the line says only that no destination is set, and offers nothing. Push with nothing to commit uses `git_push_only`: it never records files, refuses changes detected before sending or a branch, commit or upstream that differs from the status read, and sends the recorded commit to the one upstream branch. It refuses, as Commit and push does, a branch whose upstream has another name (`push-other-branch`): a branch made from `origin/main` tracks `main`, and sending there would land it. Both name the commit, remote and branch outright, so no push refspec, `push.default`, `pushRemote` or mirror setting picks another destination. It refuses multiple push URLs, an unverified existing upstream, and repository-local SSH commands, Git proxies, receive-pack commands, remote helpers or credential helpers, including in config includes. It ignores matching push refspecs, follow-tags, push options and recursive submodule settings. The first send sets tracking after the push succeeds and reports if that second step fails. This guard does not bind files reviewed in the separate commit confirmation to their later contents, or guard a concurrent change to Git configuration between inspection and execution.

Pull runs at the repository root, so it can change files outside the selected vault. Pull's caption says so under the press when this folder sits inside a larger repository, and the remote-only history row says so before activation. Counts describe the last remote check; they do not prove the remote is unchanged now. After a pull the notice says how many files it changed in the repository, counted from the two commits, or that there was nothing to pull.

A pull is a fetch and then a merge of the commits received, never a rebase, so what the merge would write is known before it starts (2026-12-22). **It stops there over a file no commit holds.** Git's own merge replaces an ignored file without a word, and `.env` is one. When a file, folder or link stands where the merge would write one and Git does not hold it, ignored or untracked, nothing is merged and every byte stands. This covers the new name of an incoming rename, a folder where a file would come and the reverse, a link that stands for a folder above any file the merge writes, and a name that differs only in letter case on a disk that folds it. Two kinds of file stop nothing: an ignored one that already is, byte for byte, what the merge would write, and one the sparse-checkout patterns keep off the disk. The commits received stay, so the next pull starts from them. `git_pull` answers `{ ok: false, inWay }` with every such name, and the header says "Not pulled" and lists them all (`src-tauri/src/git/remote/in_way.rs`). Into a branch without a commit Git itself replaces nothing, so that pull is Git's own. A file another program writes between the check and the merge is not seen.

The check asks Git for the merge's own result (`git merge-tree`), with the rename settings and the `-X` options the merge will have, so both put a file in the same place. Where that cannot be repeated, nothing is merged and the answer is `pull-not-foreseeable`: another strategy (`-s` or `pull.twohead`), an option Atlas does not know in `branch.<name>.mergeOptions`, several branches at once, or a rename or an `-X` option with a Git older than 2.38. A fast-forward needs none of this and is always pulled (`src-tauri/src/git/remote/merge_terms.rs`).

Git gives up a merge of two sides over unsaved edits, and on the way out puts every tracked file back as the last commit has it. That takes an ignored file standing where a tracked folder was, and an edit it was told not to show. The pull stops before such a merge and names those files; without them, it is Git that refuses, as before.

Registering a remote stores an address; only the first send creates the upstream Fetch, Pull and Push work from. The connect button stops reading "Connecting…" when git answers, and the header reads "This branch was never pushed to origin" from that same frame, before the status read lands. A remote action's result is announced with the screen it describes, and a first send's result takes the focus of the button that left. A commit that was pushed is said once ("Committed 1 and pushed to …"); a failed send says git's reason.

#### Nothing is written until the user clicks
When the screen first opens, only read-only tools are called (`git_status` / `git_diff` / `git_history`). Tools that change something (`git_init` · `git_set_remote` · `git_snapshot` · `git_push_only` · `git_restore_file`) are executed only when the user presses their button (`onClick`).
