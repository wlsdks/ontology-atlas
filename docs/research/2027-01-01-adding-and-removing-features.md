---
title: What makes a feature cheap to add and cheap to remove whole
doc_type: research
status: current
area: architecture
date: 2027-01-01
---

# What makes a feature cheap to add and cheap to remove whole

**Question.** From the 1970s to late 2026, what has made a feature cheap to add
to a large codebase and, above all, cheap to take out whole? What failed, which
patterns recur, and what has nobody measured?

**Answer.** The cost of removal follows the number of places that know the
feature exists, more than where its main code lies (S1, S3). One folder per
feature helps reading, but no source shows that it makes removal succeed, and
the two direct tests of slices with agents disagree (S19, S20). What is well
supported is that removal needs its own check: coding agents leave parts behind
or take too much, and passing tests do not reveal it (S15, S16, S17). We found
no published work that removes each feature of an application in turn and
records what it cost.

Sections marked "our reading" are judgements; no source judged Atlas.

## Supported, contested, missing

**Supported by measurement**

- The more classes and methods a concern touches, the more defects it has, in
  three Java programs of about 13,000 to 32,000 lines. The size of the concern
  predicts defects about as well or better, and the authors call the result
  preliminary (S3).
- Agents are weak at removal. On 145 two-round tasks the mean first-try success
  was 43.2% for removing a feature and 29.7% for removing one while adding
  another (S15). Of first clean-up patches, 56.8% removed every required
  part, and 81.6% of those that were also safe deleted more than asked (S16).
  The best of seven models solved 23% of 200 clean-up tasks (S17).
- Switches pile up. Removals lag additions by about 35% in Kubernetes and 13%
  in GitLab (S11).
- Whole-graph analysis finds more dead code than looking at one symbol at a
  time: nearly 50% more in one of Meta's largest codebases (S6).

**Contested**

- *Slices or layers for agents.* On a program of about 2,000 lines, slices cost
  10% less and changed 47% fewer files, with every task solved in both (S19). On
  a service of about 111,000 lines a preregistered test did not show the 20%
  token saving it set as its target; the estimate leaned slightly against slices
  (S20). Each main run used one agent, on small or generated code, and S19
  reports no removal task.
- *Clean structure for agents.* Across 660 trials, cleaner code left the pass
  rate unchanged, used 7 to 8% fewer tokens and went back to files 34% less
  often (S18). It saves reading; it did not add success.
- *Is scattering bad?* In almost eight years of Linux history most features came
  in unscattered and the scattered share stayed level. Developers often scatter
  on purpose, for speed or to avoid copies (S4).
- *Copy or share?* See pattern 3.

**Missing**: see "Nobody seems to have done this".

## Eight patterns that recur

**1. Adding and removing touch the same places.** In 1978 Parnas described a
system built for three languages: dropping one meant rewriting the same sections
as adding a fourth, because many parts assumed three. His remedy is that a part
should not know whether another is present, and that data revealing which parts
exist sits behind one interface (S1). Eaddy and others later defined a concern's
code as whatever must change when the concern is pruned (S3). Chromium tells new
features not to pass its central browser object around, because that makes
separate modules impossible (S8).

**2. One way of dividing the code always scatters something else.** The 1999
work on many-dimensional separation named this a tyranny of the dominant
decomposition; we know it from search results only, so it is unconfirmed (S22).
Feature-oriented work met the same wall: features interact, and in many cases
the authors saw, most of the complexity lay in the interactions, with the core
almost trivial. A module per interaction solved it on paper, and the authors
usually chose the unmodular way to avoid the effort (S2).

**3. Independence is paid for with some duplication.** Parnas prefers some
duplicated effort to a system where nothing runs until everything runs, yet
calls two similar functions a sign of faulty thinking (S1). A 2016 essay advises
copying a few times before sharing, since shared code is hard to change (S13,
opinion). Agents overpay: duplicated logic was present in 50.8% of task chains by
the fifth turn (S21).

**4. Silence is not proof of absence.** Meta joins static analysis, run-time
logs and text search, because names in strings and dispatch tables hide use; it
still had wrong deletions reach production (S6). In one clean-up benchmark the
authors warn that passing tests do not show that obsolete code is gone (S17).
Knight Capital shows the other side: a function unused since 2003 stayed
callable, its switch was reused in 2012, one of eight servers missed the update,
and the loss passed 460 million dollars. Taking the new code back out woke the
old code on the other seven (S5).

**5. Things leave only when something forces them.** Google found that advice to
move off an old system, without a deadline or an owner, seldom moves existing
users (S12). Chromium's flags carry an expiry version and a script expires them
(S9). Uber treats a flag untouched for a set time, such as eight weeks, as stale
and sends its author a ready removal (S10).

**6. A central list survives if a machine reads it.** Linux kept a list of
features due for removal. It was deleted, all 586 lines, as something written to
and hardly read, and a steady source of merge conflicts (S14). Lists that a
check consumes fare better: Chromium's flag data (S9), and a project template
whose table of removal rules is tested so that each listed path is kept by some
supported combination (S24). That the reader makes the difference is our
reading.

**7. Convenience folds a separate feature back in.** Firefox's Pocket code stood
mostly in its own folder and added itself at start-up. For Firefox 66 its
styles, page action and preferences moved into core files, for good reasons:
start-up disk reads, boilerplate and auditing (S23). Interfaces leak outward too:
44% of 512 Eclipse plug-ins were reported to depend on interfaces they were told
not to use (S25, unconfirmed).

**8. History shows links the code hides, but only as a hint.** Given one changed
file, mining past commits predicted 26% of the other files, and one of the top
three suggestions was right 64% of the time (S26). Joint changes across modules
go with defects more than those inside one (S27). The known flaw is mixed
commits: 7% to 20% of bug fixes in five Java projects held unrelated changes
(S28).

## Why the older answers were not taken up

- **Feature modules.** In 2011 three researchers of the field called the
  evidence for and against them shaky. When a feature makes many tiny changes,
  the interface it needs can outgrow the feature (S2).
- **Aspects.** One critic argued that they work against separate development and
  understanding, which modularity exists to give (S29, opinion).
- **Product lines.** A study of twelve industrial cases is reported to find that
  research tools seldom fit what industry needs (S30, unconfirmed).
- **Finding a feature's code later.** A 2026 paper says decades of automatic
  feature location have not solved it. In its simulation on three systems, marks
  written in the code cost little and paid back when features were copied or
  merged; removal was not among the gains named in the abstract (S31).

## Removal in practice

- Meta's tool for retiring a product has people draw the boundary at each
  dependency, then removes callers before what they call: app, server
  definitions, logic, schemas, data. Shared parts and light remaining traffic
  need a human decision (S7).
- Chrome warns first, then turns a feature off by default with a way back, and
  deletes the code last (S32).
- Google's dead-code project is reported to send over a thousand deletions a
  week and to have removed almost 5% of its C++ code. The article's text did not
  load for us, so this is unconfirmed (S33).
- One small project ran its server tests once per plug-in with that plug-in
  removed. This used 361 of about 470 weekly minutes of the jobs still left on
  its hosted runner. It became one run with every plug-in gone plus, for each
  plug-in, the tests that can notice its absence, about 12% on average (S34).
- Of 141 surveyed developers, 77.3% said they often or always plan for deleting
  functions (S35).

## Nobody seems to have done this

Absence after a few searches is weak evidence. The words searched are given.

1. **Removing every feature of an app in turn and recording the cost.** The
   study closest to it named this way of measuring in 2008 and found it too
   laborious by hand (S3); S34 checks plug-ins, pass or fail, and counts no
   places. Searched: removability or deletability metric; feature removal test;
   delete the feature folder; removal drill; remove each feature.
2. **The same feature removed by agents from two structures.** S15 reports no
   link between structure and success. S16 found clean-ups over several files
   left incomplete more often (41.8% against 22.8%) but warns that they also had
   more targets. Searched: agents with feature removal, modularity, vertical
   slice.
3. **How often declared extension points stay unused, or registries become
   overloaded files.** Searched: unused extension points in VS Code, Eclipse and
   IntelliJ; speculative generality; registry, god file, merge conflict. We
   found mechanisms and no counts.
4. **Change history used to predict the cost of removal** rather than of the
   next edit. None appeared in the searches on co-change; we did not search for
   it by name.
5. **An expiry date on a whole feature**, not only on its switch. None appeared
   in the searches on flags and deprecation; we did not search for it by name.

## What this suggests for Atlas (our reading)

1. **Measure removal by doing it.** An agent takes one feature out in a
   throwaway worktree, and we record every place touched outside its folder. The
   labour that stopped S3 may now be cheap. Risk: agents miss and overreach
   (S16), so the count needs a check. Cost: start with all listed features gone
   at once, then a few alone (S34).
2. **Gate the number of places that name a feature,** not the folder it is in
   (S1, S3). Places include settings keys, text, commands, stored data and
   documents. Risk: a name search misses indirect use (S6).
3. **Let some features stay spread.** If the seats a feature needs outgrow the
   feature, a seat is the wrong tool (S2). Mark its places instead (S31). Risk:
   marks that no check reads will rot, as in pattern 6.
4. **End each removal with a search for what stayed,** besides the tests (S17),
   and never reuse an old key or switch (S5).
5. **Tell the agent where the parts are.** File paths raised one model's success
   from 15.0% to 27.5% and did not help another (S17).
6. **Use change history to choose what to look at,** not as a gate (S26, S28).
   Large mixed commits would distort it.

## What stays unproven

- That one folder and one line lowers the cost of removal. A paired trial on a
  few of our own features, in both forms, would settle it for Atlas.
- All agent results on removal date from November and December 2026, are
  preprints, and two of the three cover Python only (S16, S17).
- How well change coupling predicts defects: the best-known study refused us
  (S36).
- The page of the industrial study denied access, so S30 rests on a search
  result alone.
- The 1972 Parnas paper was not read; S1 is the 1978 conference text of the
  paper usually cited as 1979.
- Most pages were read through a fetching tool's summary, marked `part`.
- A second reader checked 17 claims against their links: 12 stood, and five were
  put right here. From the abstracts that reader could not confirm three that stay:
  41.8% against 22.8% (S16), and the file paths and the warning about tests (S17).

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Designing software for ease of extension and contraction](https://ocw.mit.edu/courses/16-355j-software-engineering-concepts-fall-2005/1c68d0f98909a126ec5eb6a0ff358ec7_parnas_ease.pdf) | David L. Parnas, 1978 | 2027-01-01, full | hosted by MIT OpenCourseWare; no notice seen in the file, site terms not read; ideas only | Spread knowledge blocks adding and removing alike; hide presence; limit use | ours | asserted |
| S2 | [The road to feature modularity?](https://www.cs.cmu.edu/~ckaestne/pdf/FOSD11-modularity.pdf) | Christian Kästner, Sven Apel, Klaus Ostermann, 2011 | 2027-01-01, full | author's copy, copyright ACM; ideas only | Interactions, interface size and shaky evidence | ours | asserted |
| S3 | [Do crosscutting concerns cause defects?](https://thomas-zimmermann.com/publications/files/eaddy-tse-2008.pdf) | Marc Eaddy and others, 2008 | 2027-01-01, full | author's copy, copyright IEEE; ideas only | Scattering goes with defects; the prune rule and why it was not run | ours | measured |
| S4 | [Feature scattering in the Linux kernel](https://research.chalmers.se/en/publication/522053) | Leonardo Passos and others, 2021 | 2027-01-01, part | no licence seen; ideas only | Scattered share level; scattering often deliberate; abstract only | ours | measured |
| S5 | [Order on Knight Capital, 34-70694](https://www.sec.gov/litigation/admin/2013/34-70694.pdf) | U.S. Securities and Exchange Commission, 2013-10-16 | 2027-01-01, full | work of the federal government, public domain | Unused callable code, reused switch, taking back the new code made it worse | ours | rule |
| S6 | [Automating dead code cleanup](https://engineering.fb.com/2023/10/24/data-infrastructure/automating-dead-code-cleanup/) | Will Shackleton and others, 2023-10-24 | 2027-01-01, part | no licence seen; ideas only | Graph, logs and text search together; wrong deletions happened | ours | measured |
| S7 | [Automating product deprecation](https://engineering.fb.com/2023/10/17/data-infrastructure/automating-product-deprecation-meta/) | Will Shackleton and others, 2023-10-17 | 2027-01-01, part | no licence seen; ideas only | People draw the boundary; order of removal | ours | asserted |
| S8 | [Chrome browser design principles](https://chromium.googlesource.com/chromium/src/+/main/docs/chrome_browser_design_principles.md) | Chromium project, undated | 2027-01-01, part | licence not checked; ideas only | No central object passed to features; one folder and build target | ours | rule |
| S9 | [Chromium flag expiry](https://chromium.googlesource.com/chromium/src/+/main/docs/flag_expiry.md) | Chromium project, undated | 2027-01-01, part | licence not checked; ideas only | Expiry version per flag, run by a script | ours | rule |
| S10 | [Introducing Piranha](https://www.uber.com/blog/piranha/) | Manu Sridharan and others, 2020-03-17 | 2027-01-01, part | no licence seen; ideas only | Stale after a set time; author gets a ready removal | ours | asserted |
| S11 | [Feature toggle dynamics](https://arxiv.org/abs/2604.15872) | Xhevahire Tërnava, 2026-04-17 | 2027-01-01, part | CC BY 4.0 | Removals lag additions in two large projects; abstract only | ours | measured |
| S12 | [Deprecation, chapter 15](https://abseil.io/resources/swe-book/html/ch15.html) | Software Engineering at Google, undated | 2027-01-01, part | CC BY-NC-ND 4.0; ideas only | Advice without deadline or owner rarely works | ours | asserted |
| S13 | [Write code that is easy to delete](https://programmingisterrible.com/post/139222674273/write-code-that-is-easy-to-delete-not-easy-to) | tef, 2016-02-13 | 2027-01-01, part | no licence seen; ideas only | Copy a few times before sharing | ours | asserted |
| S14 | [Commit removing the kernel's removal list](https://github.com/torvalds/linux/commit/9c0ece069b32e8e122aea71aa47181c10eb85ba7) | Linus Torvalds, 2012-10-01 | 2027-01-01, part | licence not shown on the page; ideas only | A list rarely read, often in conflict, 586 lines deleted; the date is from a search result | ours | asserted |
| S15 | [SWE-Unship](https://arxiv.org/abs/2612.50871) | Leqi Zheng and others, 2026-12-31 | 2027-01-01, part | CC BY 4.0 | Success at removing features; no analysis by structure | ours | measured |
| S16 | [Coding agents can write code. Can they delete it?](https://arxiv.org/abs/2612.39207) | Bowen Qin, Yi Xie, 2026-12 | 2027-01-01, part | CC BY 4.0 | Missed and excess deletions; effect of several files | ours | measured |
| S17 | [RepoClean](https://arxiv.org/abs/2611.30350) | Hongyixuan Yuan and others, 2026-11-23 | 2027-01-01, part | arXiv default licence; ideas only | 23% solved; paths help one model; tests do not prove removal | ours | measured |
| S18 | [Does code cleanliness affect coding agents?](https://arxiv.org/abs/2605.20049) | Priyansh Trivedi, Olivier Schmitt, 2026-05-19 | 2027-01-01, part | arXiv default licence; ideas only | Same pass rate, less reading; authors work for a code-quality vendor | ours | measured |
| S19 | [Clean against vertical slice benchmark](https://github.com/m-jovanovic/ca-vs-vsa-agent-benchmark) | m-jovanovic, undated | 2027-01-01, part | no licence seen; ideas only | Slices cheaper on a small program, 50 sessions | ours | measured |
| S20 | [Do vertical slices save tokens?](https://github.com/clickbytes/llm-architectures) | clickbytes, 2026-12-28 | 2027-01-01, part | CC0 1.0 | No saving shown at about 111,000 lines; analysis written by models | ours | measured |
| S21 | [Do coding agents reuse existing code?](https://arxiv.org/abs/2609.35357) | Dongsheng Ma and others, 2026-09-28 | 2027-01-01, part | CC BY 4.0 | Duplicated logic in half the chains by turn five; abstract only | ours | measured |
| S22 | [N degrees of separation](https://researchr.org/publication/TarrOHS99) | Peri Tarr and others, 1999 | 2027-01-01, search result | no licence seen; ideas only | The term for one decomposition crowding out others | ours | asserted |
| S23 | [Bug 1514724, Pocket](https://bugzilla.mozilla.org/show_bug.cgi?id=1514724) | Mozilla, undated | 2027-01-01, part | no licence seen; facts only | A separate feature folded into core files | ours | asserted |
| S24 | [Removal rules and the build matrix](https://github.com/matsakelarsson/moldordie/issues/99) | matsakelarsson, 2026 | 2027-01-01, part | no licence seen; ideas only | A tested table of what each choice removes | ours | asserted |
| S25 | [Eclipse API usage](https://nru.uncst.go.ug/handle/123456789/7549) | Businge and others, 2015 | 2027-01-01, search result | no licence seen; facts only | 44% of plug-ins on discouraged interfaces | ours | measured |
| S26 | [Mining version histories](https://www.st.cs.uni-saarland.de/papers/icse2004/) | Thomas Zimmermann and others, 2004 | 2027-01-01, part | no licence seen; ideas only | How well past commits predict the next file; abstract only | ours | measured |
| S27 | [Architecture and evolving quality](https://seal.ics.uci.edu/projects/archevolution/index.html) | Kouroshfar and others, 2015 | 2027-01-01, part | no licence seen; ideas only | Changes across modules go with defects | ours | measured |
| S28 | [Impact of tangled code changes](https://www.microsoft.com/en-us/research/publication/the-impact-of-tangled-code-changes-on-defect-prediction-models/) | Kim Herzig, 2015-04 | 2027-01-01, part | no licence seen; ideas only | Share of mixed bug fixes; abstract only | ours | measured |
| S29 | [Paradoxical success of aspects](https://www.fernuni-hagen.de/ps/forschung/veroeffentlichungen/konferenz_46724.shtml) | Friedrich Steimann, 2006 | 2027-01-01, part | no licence seen; ideas only | The case against aspects; abstract only | ours | asserted |
| S30 | [Variability in twelve industrial cases](https://hal.sorbonne-universite.fr/hal-02400963v1/document) | authors not checked, 2020 | 2027-01-01, search result | page denied access; terms not seen; ideas only | Research and industry needs differ | ours | measured |
| S31 | [Tracing features with embedded annotations](https://research.chalmers.se/en/publication/551768) | Thorsten Berger and others, 2026 | 2027-01-01, part | no licence seen; ideas only | Marks in code are cheap and pay back; abstract only | ours | measured |
| S32 | [Feature deprecation in Chrome](https://developer.chrome.com/docs/web-platform/chrome-deprecation) | Google, undated | 2027-01-01, part | licence not seen on the page; ideas only | Warn, turn off with a way back, delete | ours | rule |
| S33 | [Sensenmann](https://testing.googleblog.com/2023/04/sensenmann-code-deletion-at-scale.html) | Phil Norman, 2023-04-28 | 2027-01-01, search result | no licence seen; facts only | Scale of automatic deletion | ours | measured |
| S34 | [Plug-in removal matrix](https://github.com/adn-dev-adrien/guestFlow/pull/1348) | adn-dev-adrien, 2026-12 | 2027-01-01, part | no licence seen; ideas only | Cost of testing each removal, and the cheaper form | ours | measured |
| S35 | [User-driven functionality deletion](https://arxiv.org/abs/2410.07370) | Maleknaz Nayebi and others, 2024-10-09 | 2027-01-01, part | CC BY 4.0 | Share of developers who plan deletions; abstract only | ours | measured |
| S36 | [Change coupling and defects](https://inf.usi.ch/lanza/Downloads/DAmb2009e.pdf) | D'Ambros and others, 2009 | 2027-01-01, refused | not seen | nothing | none | none |
