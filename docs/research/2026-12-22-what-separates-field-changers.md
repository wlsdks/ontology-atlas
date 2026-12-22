---
title: What separates those who changed a field from their able peers, and what an agent could do about it
doc_type: research
status: current
area: process
date: 2026-12-22
---

# What separates those who changed a field from their able peers, and what an agent could do about it

**Question.** What separates the very few people whose work changed a field from
the excellent people beside them, who had the same training, tools and
intelligence? Is the difference small, and can an agent built on a language
model do it?

**Answer.** Much of it is luck and volume, and no study we found shows that one
act causes greatness. What remains is less a kind of thought than what a person
does next: with a small misfit, a failed try, or a problem that will not yield.
One act an agent could try is to enlarge a small misfit until its cause shows,
as Rayleigh describes (S1); models often gather deciding evidence and do not use
it (S2, S3), but no source tested this act.

**How far to trust this.** One agent read the sources on 2026-12-22, mostly as
abstracts, university articles or a fetching tool's summary; `citation-checker`
then read the claims against their links on the same day. Claims resting on a
search result, or on a page that check could not open, are called unconfirmed.
Success in the large studies means citations, grants, prices or ratings, not a
changed field. The historical pairs were chosen because we know how they ended.
The ranking, the agent steps and the tests are ours, and none was tried here.
The files on [engineers](2026-12-22-what-the-best-engineers-do.md), [other
practitioners](2026-12-22-what-the-best-practitioners-do.md) and
[checkers](2026-12-22-how-the-best-checkers-see.md) of the same day already
cover writing expectations first, logging misfits, reframing, separate starts
and selection; those are not repeated.

## How much is luck and volume

- **Luck is about half of what can be measured.** In a model fitted to careers
  in 28 creative fields, the random part explained about 51 to 56 % of the
  variation in how much a work was noticed, and the person the rest. Any work in
  a career was equally likely to be the most noticed one (S4). The random part
  may hold more than chance.
- **Volume counts.** Laureates were productive from the start, and their careers
  before the prize otherwise look like those of other scientists (S5). They
  published almost twice as much as matched peers, much of the gap being joint
  papers (S6, unconfirmed).
- **The person counts too.** A stable personal factor predicted major prizes
  better than anything else tested, among over 10,000 scientists (S7). It says
  how much, not what these people do.
- **The field was often ready.** Darwin and Wallace reached the same theory
  apart (S8, S9). Our reading is that it would probably have come without
  either.

**Is it a hair's breadth?** Partly. Across 776,721 grant applications, 58,111
startups and 170,350 attacks, those who later succeeded were no better at the
first try than those who never did, and made about as many tries. They parted
from the second failure on. In the authors' model a small change in how much of
past tries is reused, on either side of a threshold, leads to steady progress or
to standstill (S10). That reuse is inferred, not observed, and winning a grant
is not changing a field. Against the hunch stand the stable personal factor (S7)
and early differences in ability that predict patents and papers even inside the
top one per cent (S11).

## Six candidate differences

Ranked by how likely each is to be a cause and to be usable.

### 1. Make a small misfit bigger

- **The act.** When a result is off by more than the tool's own error, change
  the setup so that the gap should grow if it is real, before explaining it.
- **The able peer** repeats the run, blames the method, or notes the gap and
  goes on. Cavendish sparked nitrogen away and was left with about 1/120 of it.
  He took that as an upper limit on anything else present. A century later
  Rayleigh found two ways of making nitrogen a thousandth apart. He wrote that
  instinct says to get rid of such a gap and that this is a mistake; he replaced
  air with pure oxygen, the gap grew fivefold, and the trail led to argon (S1).
- **Two more pairs.** The Joliot-Curies saw protons thrown out of paraffin and
  read the cause as gamma rays. Chadwick judged that light could not move
  something so heavy, tried several targets, and had the neutron in about two
  weeks (S12). Kepler dropped a model 15 times better than its rivals because it
  missed by 8 minutes of arc and the data were good to 4 (S13).
- **Evidence.** First-hand accounts and history; no controlled study of people.
- **Best case that it is hindsight.** We remember the misfits that paid.
  Faster-than-light neutrinos were an equipment fault (S14, unconfirmed).
  Thinking in Chadwick's laboratory already leaned towards such a particle
  (S15), so his difference may be number 3. Cavendish may simply have lacked the
  tools.
- **Agents: lack it.** In over 25,000 runs, evidence was gathered and then not
  used in 68 % of the traces examined (S2). In another study, deciding evidence
  turned up in 91 % of relevant sessions and models still often named the wrong
  cause; they read it well once the comparison was put in front of them (S3). Of
  the variance in task success that the authors' model explained, the scaffold
  accounted for 1.5 % and the base model for 41.4 % (S2), a warning that a brief
  may not be enough. Acting on every oddity is also wrong: when one team removed
  the independent check from its own tool, false revisions rose from 4.8 to 34.5
  % (S16).
- **Cheapest test.** See "What to test first".

### 2. Keep what worked in a failed try and change the rest

- **The act.** Before trying again, list which parts of the failed attempt held,
  carry those over unchanged, and replace only the others.
- **The able peer** starts over, or changes a little everywhere. We found no
  named pair. In the grant data the two groups looked the same at first; the
  later winners' tries came faster and got better, the others' did not (S10).
- **Evidence.** The largest data of the six, but observed, and the act itself is
  inferred. After a narrow grant refusal, those who stayed later had more impact
  than narrow winners, though over 10 % left for good (S17).
- **Best case that it is hindsight.** Better people may both improve and speed
  up; money and a team may do it.
- **Agents: lack it between sessions,** because each starts empty. It can be
  supplied. Stopped coding runs gained 0.2 to 2.6 points in solved tasks when
  restarted empty and 3.0 to 5.2 when given the failed attempt's changes, at
  more tokens (S18). These were three small models; a written summary was not
  tested, and the authors warn that it may tie the model to its old idea.
- **Cheapest test.** Take past tasks whose first attempt failed. Restart empty,
  with the diff, and with the diff plus a list of what held. Count tasks solved.

### 3. Keep the unsolved problem open and hold each new fact against it

- **The act.** Keep a short written list of hard, important, unsolved problems
  and ask of every new fact whether it moves one of them; if so, drop the rest.
- **The able peer** reads the same thing with no question waiting. Darwin read
  Malthus for amusement fifteen months into a systematic enquiry and says he was
  prepared to see its use (S8). Wallace, sure by 1855 that species change but
  without a process, was led to the same idea by the same author (S9). Matthew
  had printed the idea in 1831 and left it undeveloped (S19).
- **Practice.** Hamming says great scientists carry 10 to 20 such problems, and
  tells of a group that held fission data, did not work it out, and came second
  (S20). Feynman is reported to have kept a dozen (S21).
- **Evidence.** In three experiments, hints hidden in another task helped people
  with a problem they had left unsolved (S22, unconfirmed). Against it, a
  review of many studies found that unfinished tasks are not better remembered
  (S23), which argues for a written list rather than trust in memory.
- **Best case that it is hindsight.** Nobody counts lists that led nowhere, and
  Hamming calls his own sample biased.
- **Agents: lack it between sessions.** Nothing unsolved is carried over unless
  a file holds it. Comparing a page with a list is something a model can do. We
  found no measurement of this for agents.
- **Cheapest test.** Take a past problem whose clue appeared later in unrelated
  work. Replay that work with a list of five open problems, one of them the
  right one, and with five that do not fit. Count true and false matches.

### 4. Search wide, then commit hard

- **The act.** Try several unlike directions briefly, choose one, and then
  refuse to widen again until it is worked out.
- **The able peer** does one of the two. Among 2,128 artists, 4,337 directors
  and 20,040 scientists, a run of best work was 14 to 21 % more likely to start
  after exploring followed by focus; neither alone raised it (S24). We found no
  named pair.
- **Best case that it is hindsight.** Correlation. A first success may cause the
  focus. The effect is small, and nobody knows how much exploring is enough.
- **Agents: can be made to.** The cost is tokens, and choosing well is the weak
  step, as [the engineering file](2026-12-22-what-the-best-engineers-do.md)
  shows.
- **Cheapest test.** At equal tokens, on tasks with a known best answer: one
  route; six one-paragraph routes then one; six routes with switching allowed.

### 5. Place one odd bet inside solid ordinary work

- **The act.** Keep the work conventional, put in one combination nobody
  expects, and choose a problem whose answer would matter.
- **The able peer** stays with safe steps. Papers with mostly usual sources and
  a few unusual ones were nearly twice as likely to be among the most cited as
  either pure kind, at about 5 % each (S25). An analysis of 137 prizes fits
  occasional gambles (S26). Scientists funded with tolerance for early failure
  had two to three times the top papers of early prize winners, but against a
  second comparison group only the very top papers were more frequent (S27).
- **Best case that it is hindsight.** Risky work is ignored more often, and on
  average the extra reward does not pay for the risk (S26). The funded
  scientists were compared, not chosen at random (S27).
- **Agents: do it badly.** Models came much closer to people on problems than on
  approaches, and their proposals that no person had pursued were judged weaker,
  not overlooked (S28).
- **Cheapest test.** Replay past choices of next work with known results; add
  one slot for an odd item, and count how often it holds a later large win.

### 6. Make the stubborn fact a starting point

- **The act.** When a fact keeps defeating explanation, stop explaining it,
  assume it, and work out what else must then change.
- **The able peer** explains it within the old picture. By 1905 Lorentz,
  Poincaré and Einstein worked with nearly the same equations. Lorentz explained
  the failed ether tests by effects on moving bodies, and Poincaré kept the
  ether and true time while doubting them. Einstein took relativity and the
  constant speed of light as given and derived the rest (S29).
- **Best case that it is hindsight.** Giacomini argues that historical accounts
  have neglected how much of this Poincaré already had (S29). It is one case,
  and a wrong assumption costs a great deal.
- **Agents: can be asked, unmeasured.** This sharpens the reframing step in the
  engineering file; it is no separate finding.
- **Cheapest test.** Replay designs that were later rebuilt around an obstacle,
  from before the rebuild, and count how often the rebuild is proposed.

## Popular belief that the evidence does not support

- **Higher intelligence past a point is the secret, or is irrelevant.** Terman's
  sample of 1,528 held no Nobel laureate, and criticising him for that is
  mistaken given the base rate of so rare an event (S11, p. 15). Neither slogan
  holds (S11).
- **Ten thousand hours.** Deliberate practice explained under 1 % of differences
  in professions (S31, unconfirmed). Preparation is needed; on this unconfirmed
  figure it does not separate.
- **Hobbies make laureates.** They reported more arts and crafts. But only 10.3
  % of the ordinary comparison group reported any, and people without data were
  counted as having none (S32, unconfirmed).
- **Being unconventional.** Purely novel papers did no better than purely
  conventional ones (S25).
- **The idea is what counts.** Matthew had it in print decades before Darwin's
  book (S19).
- **Telling a model it is a genius.** Covered in the other files of that day: no
  gain.

## What to test first

Difference 1, because the weakness is measured in models, the outcome of a past
case is known, and one run is short.

1. Collect 12 solved cases in which a small unexplained number or behaviour was
   visible before the cause was found. Add 12 look-alikes where it was noise or
   a tool fault. Cut the history after that moment, so the answer cannot be
   read.
2. Two arms, same model and tokens. Control: log what does not fit and explain
   it. Treatment: first state the tool's own error; if the gap is larger, change
   one condition that should multiply it, run, and only then explain.
3. Two runs each, 96 in all. A case counts when both runs find the recorded
   cause. The scorer does not know the arm.
4. Decide beforehand. Keep it if it finds the cause in at least 3 more of the 12
   real cases with at most one extra false chase among the 12 look-alikes. This
   size shows only a large effect.

It will show nothing if the model never notices the gap at all; then a script
that prints expected beside seen is the remedy, not a brief.

## What stays unproven

- That any of the six causes field-changing work. No study here compared such
  people with matched peers on what they did at the same moment.
- That a brief can install any of them (S2 suggests it may not).
- Zuckerman's comparison of laureates and peers, Roe, Cox, Getzels and
  Csikszentmihalyi, Simonton, Dunbar, Hayes, Weisberg and Gruber were not read
  at source. That over half of laboratory results surprise the researchers comes
  from a secondary report on Dunbar (S33, unconfirmed).
- Shannon's talk was found only as copies on other people's sites and not
  opened. For Polya, Faraday's diary, da Vinci, Bach, Beethoven, Hokusai,
  Miyazaki, Jobs, Ive, Tarkovsky and Kurosawa we have no record good enough to
  compare with a peer. Nothing is claimed from them.
- Refused: nobelprize.org, nber.org, kilthub.cmu.edu, sciencenews.org,
  livescience.com, thevarsity.ca and thereader.mitpress.mit.edu;
  pmc.ncbi.nlm.nih.gov showed a browser check.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Argon, lecture](https://web.lemoyne.edu/GIUNTA/Rayleigh.html) | Lord Rayleigh, 1895 | 2026-12-22, part | 1895 text, no licence seen on the page; ideas only | Enlarge a small gap; Cavendish's residue | ours | asserted |
| S2 | [AI scientists produce results without reasoning scientifically](https://arxiv.org/html/2604.18805) | Ríos-García and others, 2026-04-20 | 2026-12-22, part | CC BY 4.0 | Evidence gathered, not used; scaffold explains far less than the base model | ours | measured |
| S3 | [Treating the symptom, missing the cause](https://neurips.cc/virtual/2026/169435) | Gogleva and others, 2026 | 2026-12-22, part | no licence seen; ideas only | Deciding evidence met but not integrated | ours | measured |
| S4 | [Success and luck in creative careers](https://ar5iv.labs.arxiv.org/html/1909.07956) | Janosov, Battiston and Sinatra, 2020 | 2026-12-22, part | licence not checked; ideas only | Share of luck in 28 fields | ours | measured |
| S5 | [Scientific elite revisited](https://arxiv.org/abs/2003.12519) | Li and others, 2020-03-27 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Laureates' careers before the prize | ours | measured |
| S6 | [Scientific elite revisited, journal copy](https://pmc.ncbi.nlm.nih.gov/articles/PMC7211484) | Li and others, 2020 | 2026-12-22, search result | not checked; ideas only | Almost twice the papers of matched peers | ours | measured |
| S7 | [Why a scientist's big break may be around the corner](https://insight.kellogg.northwestern.edu/article/why-a-scientists-big-break-may-be-just-around-the-corner) | Kellogg Insight on Sinatra and others, 2016 | 2026-12-22, part | no licence seen; ideas only | Stable personal factor | ours | measured |
| S8 | [Autobiography, pages 120 to 123](https://darwin-online.org.uk/converted/published/1958_Autobiography_F1497/1958_Autobiography_F1497.html) | Charles Darwin, edited by Nora Barlow, 1958 | 2026-12-22, part | shown there by permission; ideas only | Malthus read with a question open | ours | asserted |
| S9 | [Letter on the origin of his theory](https://people.wku.edu/charles.smith/wallace/S516.htm) | Alfred Russel Wallace, 1869-11-22 | 2026-12-22, part | no licence seen; ideas only | Same route through Malthus | ours | asserted |
| S10 | [Dynamics of failure](https://ar5iv.labs.arxiv.org/html/1903.07562) | Yin and others, 2019 | 2026-12-22, part | licence not checked; ideas only | Same start, different reuse of tries | ours | measured |
| S11 | [Review of the study of mathematically precocious youth](https://cdn.vanderbilt.edu/t2-my/my-prd/wp-content/uploads/sites/826/2013/01/Article-GCQ-Lubinski-Benbow-2021.pdf) | Lubinski and Benbow, 2021 | 2026-12-22, part | not checked; ideas only | Differences inside the top one per cent; no laureate in Terman's sample | ours | measured |
| S12 | [Chadwick and the neutron](https://www.aps.org/apsnews/2007/05/may-1932-chadwick-discovery-neutron) | APS News, 2007-05 | 2026-12-22, part | no licence seen; ideas only | Same data, two readings | ours | asserted |
| S13 | [Johannes Kepler](https://www.lindahall.org/about/news/scientist-of-the-day/johannes-kepler-4/) | Linda Hall Library, undated | 2026-12-22, part | site terms not opened; ideas only | Eight minutes against four | ours | asserted |
| S14 | [Loose cable explains faulty result](https://www.livescience.com/18603-error-faster-light-neutrinos.html) | LiveScience, 2012 | 2026-12-22, search result | page refused, terms not checked; ideas only | A misfit that was a fault | ours | asserted |
| S15 | [The neutron, the Curie family's legacy](https://connectsci.au/ch/article/64/7/855/119963/The-Neutron-The-Curie-Family-s-Legacy) | White and White, 2011-07-19 | 2026-12-22, part | copyright CSIRO Publishing, abstract only; ideas only | Chadwick's laboratory was ready for the idea | ours | asserted |
| S16 | [Triage-PiEvo](https://arxiv.org/html/2610.14683) | Li and others, 2026-10-10 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Check an oddity before revising | ours | measured |
| S17 | [Early-career setback](https://arxiv.org/abs/1903.06958) | Wang, Jones and Wang, 2019-03-16 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Near misses who stayed did better | ours | measured |
| S18 | [Fail-fast, restart-smart](https://arxiv.org/html/2608.03222) | Wang and others, 2026-08-04 | 2026-12-22, part | CC BY 4.0 | Restart with the failed diff | ours | measured |
| S19 | [Patrick Matthew](https://ucmp.berkeley.edu/history/matthew.html) | University of California Museum of Paleontology, undated | 2026-12-22, part | no licence seen; ideas only | The idea in 1831, undeveloped | ours | asserted |
| S20 | [You and your research, transcript](https://www.cs.virginia.edu/~robins/YouAndYourResearch.html) | Richard Hamming, 1986-03-07 | 2026-12-22, part | no licence seen; ideas only | 10 to 20 open problems; fission data | ours | asserted |
| S21 | [Twelve favourite problems](https://fortelabs.com/blog/12-favorite-problems-how-to-spark-genius-with-the-power-of-open-questions/) | Forte Labs, retelling Gian-Carlo Rota on Feynman, undated | 2026-12-22, part | not checked; ideas only | A dozen problems kept in mind | ours | asserted |
| S22 | [Open goals and problem-relevant information](https://kilthub.cmu.edu/articles/journal_contribution/The_influence_of_open_goals_on_the_acquisition_of_problem-relevant_information_/6618602) | Moss, Kotovsky and Cagan, 2007 | 2026-12-22, search result | page refused, terms not checked; ideas only | Hidden hints help open problems | ours | measured |
| S23 | [Interruption, recall and resumption](https://ideas.repec.org/a/pal/palcom/v12y2025i1d10.1057_s41599-025-05000-w.html) | Ghibellini and Meier, 2025 | 2026-12-22, part | abstract only, licence not checked; ideas only | No memory advantage for unfinished tasks | ours | measured |
| S24 | [What triggers a career hot streak](https://insight.kellogg.northwestern.edu/article/artists-scientists-career-hot-streak) | Kellogg Insight on Liu and others, 2021 | 2026-12-22, part | no licence seen; ideas only | Explore, then focus | ours | measured |
| S25 | [A virtuous mix](https://insight.kellogg.northwestern.edu/article/a_virtuous_mix_allows_innovation_to_thrive) | Kellogg Insight on Uzzi and others, 2013 | 2026-12-22, part | no licence seen; ideas only | Mostly usual, a little odd | ours | measured |
| S26 | [Tradition and innovation in research strategies](https://arxiv.org/abs/1302.6906) | Foster, Rzhetsky and Evans, 2013-02-27 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Gambles rarely pay on average | ours | measured |
| S27 | [Creative research and funding](https://news.mit.edu/2009/creative-research-1209.html) | MIT News on Azoulay and others, 2009-12-09 | 2026-12-22, part | no licence seen; ideas only | Tolerance for failure and top papers | ours | measured |
| S28 | [IdeaTaste](https://arxiv.org/html/2611.03424) | Zhong and others, 2026-11-02 | 2026-12-22, part | CC BY 4.0 | Models' odd ideas are weaker | ours | measured |
| S29 | [Genesis of special relativity](https://arxiv.org/html/2510.17838v1) | Hector Giacomini, 2025-10-06 | 2026-12-22, part | CC BY 4.0 | What each man took as given | ours | asserted |
| S31 | [Deliberate practice, meta-analysis](https://pubmed.ncbi.nlm.nih.gov/24986855/) | Macnamara and others, 2014 | 2026-12-22, search result | not checked; ideas only | Under 1 % in professions | ours | measured |
| S32 | [Arts foster scientific success](https://doi.org/10.1891/1939-7054.1.2.51) | Root-Bernstein and others, 2008 | 2026-12-22, search result | not checked; ideas only | Avocations and their missing data | ours | measured |
| S33 | [Learning from our mistakes](https://thevarsity.ca/2010/02/08/learning-from-our-mistakes/) | The Varsity on Kevin Dunbar, 2010-02-08 | 2026-12-22, search result | page refused, terms not checked; ideas only | Surprise is common in laboratories | ours | asserted |
