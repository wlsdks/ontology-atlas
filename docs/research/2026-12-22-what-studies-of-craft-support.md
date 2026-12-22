---
title: What studies and practitioners support, and what an agent can copy as a checkable step
doc_type: research
status: current
area: process
date: 2026-12-22
---

# What studies and practitioners support, and what an agent can copy as a checkable step

**Question.** What do studies and practitioners' accounts support, step by step,
for designing a screen, naming things in English and Korean, recording an
experiment and ranking the next work? How is taste got and used, and how do
teams beat their best member? Which of it helps an agent built on a language
model?

**Answer.** Studies of models and designers, and one studio's account, support
starting from several separate places, selecting against evidence, editing the
work and letting one owner decide; none compares the best practitioners with
good ones (S4, S5, S11, S12, S17). A model does not have a reliable eye: against
a designers' majority, model judges sit near chance (S1); against crowdworkers,
two stronger models reached about 60 %, only slightly above chance where the
ratings were close (S2). So its brief must ask for many separate starts,
measured facts and direct edits, not for confidence. Calling it a star does not
help (S5, S46).

**How far to trust this.** One agent read the sources on 2026-12-22, mostly as
abstracts or through a fetching tool's summary; `citation-checker` then read the claims against their links on the same day. Many model studies are preprints, and none tested a brief like ours. The
grouping, the ranking and every "leaves behind" column are ours. *Practitioner*
means an account by people who did the work. Claims resting on a search result, or on a page that check could not open, are called unconfirmed. Comparing directions, separate critics and planners'
forecasts are covered in
[the collaboration file](2026-12-20-planner-designer-collaboration-for-agent-teams.md)
and [the planner file](2026-12-22-how-top-product-planners-decide.md).

## 1. Taste

| Practice | Rests on, strength | Models or people | When it fails | Leaves behind |
|---|---|---|---|---|
| 1a. Start from many separate places, then reject most. Ideas from one model with ordinary-person starting points and step-by-step reasoning formed 248 different combinations against 83 by default; people formed 197. | S5, measured. | Models. | It measures variety, not quality. Starting from a person's first idea did not help. | A list of one-line concepts, each from its own fresh context and a different ordinary user, grouped by structure, each rejection with its reason. |
| 1b. Make many edits and let a separate, trained selector choose. Nine professional writers ranked the pick of 20 edits at 1.58, a random edit at 2.09 and the first draft at 2.26, lower being better. | S4, measured. | Models. | The selector was trained on experts' edits. Untrained models judging the same kind of text were mostly near chance, so a model choosing its own best is not shown to work. | The candidates, the reason for the choice, and who or what chose. |
| 1c. Treat the model's eye as weak evidence. Six open-weight models agreed with a designers' majority 51 to 54 % of the time, with 50 % being chance; visual hierarchy was among the worst. Elsewhere, against crowdworkers' ratings, two stronger models were right about 60 % of the time, and about 90 % when people saw a large gap. | S1, S2, measured. | Models. | Designers also differ: two agreed on the winner in 62 % of pairs (S3). | A comparison in both orders. Agreement on a clear loser rejects it; anything else is marked undecided and goes to a measurement or the owner. |
| 1d. Study great examples early and again between drafts, not at the end. That raised rated creativity; late examples only raised likeness. | S7, measured, 81 people drawing. | People. | Examples made work more alike in every case. | Per example, the relation that makes it work, as a measured ratio; never its look. |
| 1e. Do not expect examples in a prompt to give taste. Trained writers strongly rejected prompted imitations of authors; training on the authors' works reversed it. Retrieving eight of the same designer's own most relevant past choices, instead of eight pooled ones, moved one model from 57.6 to 58.9 % (57.7 % with none). | S6, S3, measured. | Models. | General readers preferred the prompted text on quality, not on fidelity (S6). | Nothing new: past refusals are kept as checks, not as proof of taste. |
| 1f. Read words aloud. People found more errors aloud than silently, and did not notice that it had helped; a hard-to-read font did not help. One product team uses reading aloud as its test for stiff wording. | S8, measured, read through a summary; S9, practitioner. | People. | A model cannot hear itself; no equivalent was found tested. | A list of phrases a person would not say, each with its spoken form. |

**Not found.** No study compared a model's work made beside a named best example
with work made without one, or measured rest or a fresh look for a model.

A team that ran a copy-editing agent reports that unreviewed corrections mixed
into its example store made the output unsteady, so cases requested by people
outside the team now wait for approval (S53, practitioner, no figures).

## 2. A team better than its best member

| Practice | Rests on, strength | Models or people | When it fails | Leaves behind |
|---|---|---|---|---|
| 2a. One owner decides; nobody averages. Model teams fell 8 to 38 % short of the level reached when any member's right answer counts, across five knowledge tests. In the ranking tasks, middle-ground proposals went with larger losses and yielding to the expert with smaller ones. Saying who the expert was did not close the gap, and larger teams lost more. | S12, measured. | Models. | The tasks had right answers. The same habit of agreeing protected teams from one saboteur. | Per point raised: accepted or refused by the owner, with the evidence. No merged version. |
| 2b. Critics diagnose and hold no power. A film studio's review group gives candid notes and cannot order the director. Copies of it for technical groups worked less well, which its president traced to who held authority. | S17, practitioner. | People. | One studio's account, no comparison. | Notes that name the problem and its place, separate from any proposed fix. |
| 2c. Work alone first, then meet. Groups that did so had more ideas, better ideas and better judgment of them; building on each other's ideas gave no gain. | S15, measured. | People. | A model study points the other way for one weaker model: rounds of revision raised rated creativity from 0.212 to 0.308. For a stronger reasoning model discussion added 0.023 (S14). | Drafts finished before anyone reads another's. |
| 2d. Turn a dispute into something checkable. In 20 tasks with 1,231 people, groups ranged from three times worse than the best person to 60 % better. A verifiable answer was the stronger predictor, and open creative choices went badly. | S16, measured, read through the university's article. | People. | Some choices cannot be checked. | For each open dispute, the observation that would settle it, or the owner's name. |
| 2e. Add one critic, not many. Revision with one peer gave nearly the gain of 29, and voting realised almost none of the extra right answers in the group. | S13, measured. S14 found six members no better than three. | Models. | Mixing model families helped estimates, not tasks where one right answer is enough. | One named critic per piece of work. |

**The legends.** We found no measurement separating method from talent, money or
selection at Apple, Bell Labs or in wartime projects. The aircraft workshop's
rules limit how many people are connected to a project (S51). They are accounts,
not evidence.

## 3. Designing a screen

| Practice | Rests on, strength | Models or people | When it fails | Leaves behind |
|---|---|---|---|---|
| 3a. Measure small differences; do not look for them. Shown two near-identical web screens, the best of 13 models found 40.7 % of changes; the median model found 4 % of line-height and 13.3 % of corner-radius changes. Ten models scored about 20 % on overflowing text and 31 % on overlapping boxes. | S18, S19, measured. | Models: the weakness. The remedy is ours. | Even spacing can still be the wrong screen. | A script's table from the rendered page: distinct left edges, gaps, line heights, radii, greys, overlaps and cut text, each value a token or explained. |
| 3b. Criticise by changing the drawing. Researchers agreed with designers on 76.1 % of pairs built from revisions, 63.6 % from sketches and 49.2 % from rankings. A model trained on 181 sketches was preferred to a leading commercial model. | S11, measured. | Both; for models through training, not prompting. | Few samples; the gain came from training, so a brief may not get it. | Each criticism as a before and after picture of the changed region. |
| 3c. Settle the forces and the kind of thing before the layout. Karri Saarinen, writing for Linear, writes the problem as they understand it, asks what happens if nothing is done, and compares what the thing could be, such as a label, a large issue or its own object, before any screen. | S21, S22, practitioner. Problem-led designers had the best balance of quality and creativity among nine (S24, unconfirmed). | People. | It can delay learning; they build to test the concept. | A list of forces, each with the element that settles it. An element that settles none leaves; an unsettled force is stated. |
| 3d. Quiet whatever has done its job. The same team dimmed the sidebar, cut icons and softened dividers, so the work leads once the person has arrived. | S23, practitioner, no figures. | People. | Too little contrast hides controls. | Measured contrast in order: work, then controls, then navigation and dividers. |

**Generated or inevitable.** No study measured "inevitable". Our reading of S21
to S23 is that a screen feels generated when its form came before its reasons.
Three signs can be checked: every element names the force it settles, every
repeated relation uses one value, and nothing that has finished its job is
louder than the work.

Also useful: people who saw one design rated it higher and criticised it less
than people who saw it beside two others (S25), so critics should see rivals
together. Screenshot measures of clutter, contrast and symmetry explained up to
51 % of first impressions of beauty (S20). A model critic looking at rendered
pages raised scores by up to 17.8 % over three rounds, but the page we read does
not say who scored them (S26). Over a quarter of the design reasons that tools
gave were missing from the screens they made (S50).

## 4. Names and words

| Practice | Rests on, strength | Models or people | When it fails | Leaves behind |
|---|---|---|---|---|
| 4a. Name in three steps: choose the ideas the name must hold, choose a word for each, then join them. Two judges preferred such names two to one. Asking only for longer names did not help. | S27, S28, measured, repeated by the same group. | People naming code, not menus. | It tends to make names longer, and a menu slot is short. | A table: ideas kept and dropped, words considered per idea, the joined name. |
| 4b. Let losing names find the thing. Two people chose the same word less than 20 % of the time, and one designer's word failed for 80 to 90 % of tries. | S29, measured. For code names the median match was 6.9 % (S27). | People. | A search word can lead to the wrong thing when it fits two. | Rejected and commonly guessed names, en and ko, as search words for the feature. |
| 4c. Cut Korean in three passes: idle words, then sentences that repeat the title, then facts the moment does not need. Then turn stacked nouns into verbs, prefer the active voice, keep one polite ending, and make a button tell what comes next. | S9, S10, practitioner. The team says its rules came from its own tests (S52), without giving results. | People. | Written for a consumer finance app. Its rule to say "close" instead of "cancel" fits only where nothing is really cancelled. | The words removed in each pass, and a search for stacked nouns, passives and mixed endings. |
| 4d. Cut, structure and stay factual. Shorter text scored 58 % better, scannable 47 %, factual 27 %, all three 124 %. | S30, measured, 51 people, web pages, 1997. | People. | Old, and pages rather than labels. | One claim per sentence, with no clause inside another. Plain versions raised non-lawyers' recall of legal documents from about 38 % to 45-50 % (S31). |

## 5. The record of an experiment

| Practice | Rests on, strength | Models or people | When it fails | Leaves behind |
|---|---|---|---|---|
| 5a. Tie every number to its run, its measure and its condition. About four in five unsupported numbers in papers by research agents were real values from the wrong run, measure or experiment. A fixed-rule checker was right on 78 of 85; a model given the same evidence accepted about three times as many wrong matches. | S32, measured. | Models. | The checker covers only part of the claims. | A table: figure, file, field, condition; a script compares them. |
| 5b. Leave room for "undecided", and run a change that does nothing. When the goal was improvement and an answer was forced, one model's false claims on useless changes rose from 16 to 96 %. Choosing the best of 32 runs produced a gain 2.7 times the threshold set beforehand. | S33, S34, measured. | Models. | Always answering "undecided" also looks honest. | How many variants were tried, the result of the empty change, and a verdict that may be undecided. |
| 5c. Say when the record stops being true. In 90.1 % of choices agents followed an outdated instruction file over the code; one noticed the conflict in 79 of 80 runs and still followed it. One sentence giving the code precedence raised choices that follow the code from 4.2 to 91.4 %. | S35, measured. | Models, on instruction files, not experiment posts. | A second study found a clear cost for only one of three kinds of stale instruction (S36). | "Holds while", the command that rechecks it, and a line that the present code wins. |
| 5d. Check the opening for spin before anyone concludes from it. Models were swayed more than experts by favourable wording; naming the spin first cut the effect from 3.38 to 1.14 points. Model summaries were nearly five times as likely as people's to contain broad generalisations; most models still generalised beyond the source when asked to be accurate. | S37, S38, measured, medical and scientific texts. | Models. | With the model's own labels, one of two data sets showed no gain. | The planned measure's result first, in the past tense, with its scope; then the decision a fresh reader draws from it. |

For people, showing how much single outcomes vary beside the certainty of the
average gave experts a more accurate view (S39). Incident reviews that lead to
action name an owner, a priority and an end that can be measured; the
evidence is one repeated incident (S40).

## 6. Ranking what to build next

| Practice | Rests on, strength | Models or people | When it fails | Leaves behind |
|---|---|---|---|---|
| 6a. Rank in several orders and report how firm the order is. Changing only the order of the scoring options changed a model's top choice on 15 to 41 % of prompts; three balanced orders recovered about 70 % of the gain, five about 87 %. | S43, measured. | Models scoring text, not backlogs. | It removes the effect of order, not a shared mistake. | Five shuffled rankings, each item's range, and "tie" where items trade places. |
| 6b. Start from how often such work paid off before. Only one of five models beat the plain base rate on 300 real questions, and all were too sure. Under an hour of training, base rates included, made people 6 to 11 % more accurate. | S41, S42, measured. The figures inside S41 do not all agree. | The weakness in models, the remedy in people. | A young product has few past cases. | Per item: similar past work, how many reached their aim, a probability, a date and who looks. |
| 6c. Keep a place for the rare large win and buy a cheap test of it. When a few ideas bring most of the gain, trying more ideas with smaller tests beats a few large ones. | S44, measured and modelled at a search engine. | Companies. | With few users, a small test sees nothing; use a different kind of evidence. | One item marked "could be very large", its reason, and the cheapest observation that would rule it out. |

Scoring each factor before allowing an overall view is well argued, but its
authors say that its quantitative effects will take years to assess (S49).

## 7. Famous, not supported

1. **Telling the agent it is a genius.** Roles in the prompt did not improve
   accuracy over 2,410 questions (S46). Creative-entrepreneur roles did not reduce
   repetition and gave less variety than ordinary people (S5). Roles in a team
   did not change overall creativity (S14).
2. **Multiplying guessed scores.** The article that introduced the best-known
   formula reports no comparison with what happened later (S45). A guess times a
   guess looks like a measurement.

Weaker too: five whys, criticised as too simple for finding causes (S47), and
the golden ratio, for which a study of art pictures found no clear preference
(S48, unconfirmed; this point rests on it alone).

## What the four briefs should change

- **`product-designer`**, "Look at it as a person does": asks the model to see
  uneven gaps, baselines and neighbouring greys. Move those to a script (3a).
  Return criticism as changed regions (3b) and add the list of forces (3c).
- **`content-designer`**, steps 4 and 5: three candidates written in one context
  are likely to be alike (1a). Add the idea table (4a), search words (4b) and
  the Korean passes (4c).
- **`tech-writer`**, "Numbers": naming a source is not enough; the run, measure
  and condition must match (5a). Add the empty change (5b) and "Holds while" (5c).
- **`product-manager`**, "Rank the next work": has no stability check, base rate
  or scored forecast (6a, 6b), and nothing for a rare large win (6c).
- **All four:** replace praise with separate starts, one owner and one critic.

## What stays unproven

- Whether any of this improves our agents. Replaying past tasks with the old and
  new brief, judged blind by the owner, would tell.
- Whether separate starts help screens and Korean names; S5 measured product
  ideas.
- Whether a model's work improves beside a named best example. A run with and
  without the example, with likeness also measured, would tell.
- Rams, Ive, Tufte and Andersson: no page read here describes their steps well
  enough to cite. Apple's demo practice was found only as a teaser page.
- Refused: oro.open.ac.uk, iris.unitn.it, research.tue.nl, ndorms.ox.ac.uk,
  openaccess.thecvf.com, pubsonline.informs.org, fastcompany.com,
  qualitysafety.bmj.com, researchnow.flinders.edu.au, kops.uni-konstanz.de;
  review.firstround.com for the article on taste (paywall). Several PDFs could
  not be read by our tools.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [TASTE](https://arxiv.org/html/2605.20731) | Haonan Zhu and others, 2026-09-21 | 2026-12-22, part | CC BY 4.0 | Model judges near chance against designers | ours | measured |
| S2 | [MLLM as a UI judge](https://arxiv.org/html/2510.08783v1) | Reuben Luera and others, 2025-10-09 | 2026-12-22, part | CC BY-NC-SA 4.0 | About 60 % on pairs, about 90 % on large gaps | ours | measured |
| S3 | [DesignPref](https://arxiv.org/html/2511.20513v1) | Yi-Hao Peng, Jeffrey Bigham, Jason Wu, 2025-11-25 | 2026-12-22, part | CC BY 4.0 | Designers agree on 62 %; past choices help slightly | ours | measured |
| S4 | [AI-slop to AI-polish?](https://arxiv.org/html/2504.07532v3) | Tuhin Chakrabarty, Philippe Laban, Chien-Sheng Wu, 2025-08-12 | 2026-12-22, part | CC BY 4.0 | Best of 20 edits with a trained selector | ours | measured |
| S5 | [Barriers to diversity in LLM-generated ideas](https://arxiv.org/html/2602.20408v1) | Deng, Brucks and Toubia, 2026-02-23 | 2026-12-22, part | CC BY 4.0 | Ordinary personas and reasoning widen ideas | ours | measured |
| S6 | [Readers prefer outputs of AI trained on copyrighted books](https://arxiv.org/abs/2510.13939v4) | Tuhin Chakrabarty, Jane Ginsburg, Paramveer Dhillon, 2026-03-17 | 2026-12-22, part | CC BY 4.0 | Prompted imitation rejected by trained readers | ours | measured |
| S7 | [Early and repeated exposure to examples](https://ideas.repec.org/h/spr/undchp/978-3-319-01303-9_4.html) | Chinmay Kulkarni, Steven Dow, Scott Klemmer, 2014 | 2026-12-22, part | not checked; ideas only | Early and repeated examples help, all raise likeness | ours | measured |
| S8 | [When revising, read out loud](https://learningscientists.org/blog/2022/10/20-1) | Cindy Nebel on Cushing and Bodner, 2022-10-20 | 2026-12-22, part | not checked; ideas only | Aloud beats silent; readers do not notice | ours | measured |
| S9 | [Eight writing principles of Toss](https://toss.tech/article/8-writing-principles-of-toss) | Kim Ja-yu, 2022-11-15 | 2026-12-22, part | no licence seen; ideas only | Three kinds of cutting; reading aloud; next-screen hint | ours | asserted |
| S10 | [Consumer UX guide](https://developers-apps-in-toss.toss.im/design/consumer-ux-guide.md) | Toss, undated | 2026-12-22, part | no licence seen; ideas only | Korean rules on endings, voice, nouns, buttons | ours | rule |
| S11 | [Improving UI generation from designer feedback](https://arxiv.org/html/2509.16779v2) | Jason Wu and others, 2026-02-16 | 2026-12-22, part | CC BY-NC-ND 4.0 | Revisions reliable, rankings near chance | ours | measured |
| S12 | [Multi-agent teams hold experts back](https://arxiv.org/html/2602.01011v3) | Aneesh Pappu and others, 2026-02 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Compromise loses the expert's knowledge | ours | measured |
| S13 | [Multi-agent scaling](https://arxiv.org/abs/2609.31563) | Carolina Fortuna, Blaz Bertalanic, 2026-12-11 | 2026-12-22, part | CC BY 4.0 | One peer gives most of the gain | ours | measured |
| S14 | [Multi-agent AI systems and creativity](https://arxiv.org/html/2605.17885) | Tiancheng Hu and others, 2026-05-18 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Revision helps weaker models; size and roles do not | ours | measured |
| S15 | [Idea generation and the quality of the best idea](https://ideas.repec.org/a/inm/ormnsc/v56y2010i4p591-605.html) | Karan Girotra, Christian Terwiesch, Karl Ulrich, 2010-04 | 2026-12-22, part | not checked; ideas only | Alone first, then together | ours | measured |
| S16 | [When do teams outperform individuals?](https://knowledge.wharton.upenn.edu/article/when-do-teams-outperform-individuals/) | Wharton, on Xinlan Emily Hu and others, 2026-08-03 | 2026-12-22, part | not checked; ideas only | Verifiable answers decide when teams win | ours | measured |
| S17 | [Tips from Pixar's president](https://review.firstround.com/spark-creativity-with-these-tips-from-pixars-president/) | First Round Review, on Ed Catmull, 2015-01-28 | 2026-12-22, part | no licence seen; ideas only | A review group without authority | ours | asserted |
| S18 | [DiffSpot](https://arxiv.org/html/2605.29615) | Linhao Zhang and others, 2026-05-28 | 2026-12-22, part | CC BY 4.0 | Models miss most small visual changes | ours | measured |
| S19 | [UI-Lens](https://cvpr.thecvf.com/virtual/2026/poster/38861) | Wei Xiang and others, 2026 | 2026-12-22, part | not checked; ideas only | Overflow and overlap mostly missed | ours | measured |
| S20 | [Quantification of interface visual complexity](https://bia.unibz.it/esploro/outputs/conferenceProceeding/Quantification-of-interface-visual-complexity/991006493492201241) | Aliaksei Miniukovich, Antonella De Angeli, 2014-05 | 2026-12-22, part | not checked; ideas only | Up to 51 % of beauty ratings explained | ours | measured |
| S21 | [Design is more than code](https://linear.app/now/design-is-more-than-code) | Karri Saarinen, 2025-12-19 | 2026-12-22, part | no licence seen; ideas only | Problem, then concept, then build | ours | asserted |
| S22 | [Output isn't design](https://linear.app/now/output-isn-t-design) | Karri Saarinen, 2026-04-17 | 2026-12-22, part | no licence seen; ideas only | Form must fit unresolved forces | ours | asserted |
| S23 | [Behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh) | Charlie Aufmann, Maxime Heckel, 2026-03-12 | 2026-12-22, part | no licence seen; ideas only | Navigation and dividers recede | ours | asserted |
| S24 | [Solution driven versus problem driven design](https://oro.open.ac.uk/7423) | Kruger and Cross, 2006 | 2026-12-22, search result | not checked; ideas only | Problem-led work had the best balance | ours | measured |
| S25 | [Testing many is better than one](https://www.microsoft.com/en-us/research/?p=151922) | Maryam Tohidi and others, 2006 | 2026-12-22, part | not checked; ideas only | A lone design is rated higher | ours | measured |
| S26 | [Vision-guided iterative refinement](https://arxiv.org/abs/2604.05839) | Hannah Sansford and others, 2026-04-07 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Up to 17.8 % over three rounds | ours | measured |
| S27 | [How developers choose names](https://arxiv.org/abs/2103.07487) | Dror Feitelson and others, 2021-03-12 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Three steps; 6.9 % median match | ours | measured |
| S28 | [Reproducing naming experiments](https://arxiv.org/abs/2402.10022) | Rachel Alpern and others, 2024-02-15 | 2026-12-22, part | CC BY 4.0 | The steps help; asking for length does not | ours | measured |
| S29 | [The vocabulary problem](https://bibbase.org/network/publication/furnas-landauer-gomez-dumais-thevocabularyprobleminhumansystemcommunication-1987) | George Furnas and others, 1987-11 | 2026-12-22, part | not checked; ideas only | People rarely pick the same word | ours | measured |
| S30 | [Concise, scannable and objective](https://www.nngroup.com/articles/concise-scannable-and-objective-how-to-write-for-the-web/) | John Morkes, Jakob Nielsen, 1997-01-01 | 2026-12-22, part | all rights reserved; ideas only | Gains per kind of rewrite | ours | measured |
| S31 | [Even lawyers do not like legalese](https://news.mit.edu/2023/new-study-lawyers-legalese-0529) | MIT News, on Eric Martínez and others, 2023-05-29 | 2026-12-22, part | not checked; ideas only | Plain versions are recalled better | ours | measured |
| S32 | [Misattributed numbers in papers by AI agents](https://arxiv.org/abs/2610.38691) | Mosab Alfaqeeh and others, 2026-10-31 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | Real numbers, wrong run | ours | measured |
| S33 | [The placebo improvement](https://arxiv.org/abs/2612.02507) | Marek Šuppa, Jaroslav Kopčan, 2026-11-30 | 2026-12-22, part | CC BY-NC-SA 4.0 | Forced verdicts create false claims | ours | measured |
| S34 | [Real improvements and lucky runs](https://neurips.cc/virtual/2026/157611) | Pratham Grover, 2026 | 2026-12-22, part | not checked; ideas only | Best of 32 runs looks like a gain | ours | measured |
| S35 | [Stale instruction files override the code](https://arxiv.org/abs/2610.30571) | Xiaonan Xu, Wenjing Wu, 2026-10-22 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | One sentence of precedence fixes most | ours | measured |
| S36 | [When instruction files go stale](https://arxiv.org/abs/2611.09802) | Tural Mehtiyev and others, 2026-11-06 | 2026-12-22, part | arXiv non-exclusive licence; ideas only | A cost in one of three kinds | ours | measured |
| S37 | [Do LLMs fall for spin?](https://arxiv.org/html/2502.07963) | Hye Sun Yun and others, 2026-04-22 | 2026-12-22, part | CC BY 4.0 | Detecting spin first weakens it | ours | measured |
| S38 | [Generalization bias in LLM summaries](https://arxiv.org/abs/2504.00025) | Uwe Peters, Benjamin Chin-Yee, 2025-03-28 | 2026-12-22, part | CC BY 4.0 | Nearly five times the overreach | ours | measured |
| S39 | [An illusion of predictability](https://microsoft.com/en-us/research/?p=959307) | Sam Zhang and others, 2023-08 | 2026-12-22, part | not checked; ideas only | Show the spread of outcomes too | ours | measured |
| S40 | [Postmortem culture](https://sre.google/workbook/postmortem-culture/) | Google, 2018 | 2026-12-22, part | CC BY-NC-ND 4.0 | What makes a review lead to action | ours | asserted |
| S41 | [KalshiBench](https://arxiv.org/html/2512.16030) | Lukas Nel, 2025-12-17 | 2026-12-22, part | CC BY 4.0 | Most models lose to the base rate | ours | measured |
| S42 | [Developing expert political judgment](https://www.cambridge.org/core/product/123EB18425391D05FA6581FDBB3F309F/core-reader) | Welton Chang and others, 2016-09 | 2026-12-22, part | CC BY 3.0 | Short training improves forecasts | ours | measured |
| S43 | [Position bias in rubric-based judges](https://arxiv.org/html/2602.02219) | Yuzheng Xu and others, 2026-09-09 | 2026-12-22, part | CC BY 4.0 | Order changes the winner | ours | measured |
| S44 | [A/B testing with fat tails](https://ideas.repec.org/a/ucp/jpolec/doi10.1086-710607.html) | Eduardo Azevedo and others, 2020 | 2026-12-22, part | not checked; ideas only | Many small tests when wins are rare and large | ours | measured |
| S45 | [RICE](https://www.intercom.com/blog/rice-simple-prioritization-for-product-managers/) | Sean McBride, 2018-01-05 | 2026-12-22, part | no licence seen; ideas only | No comparison with outcomes reported | ours | asserted |
| S46 | [Personas in system prompts](https://arxiv.org/abs/2311.10054) | Mingqian Zheng and others, 2024-10-09 | 2026-12-22, part | CC BY 4.0 | Roles do not raise accuracy | ours | measured |
| S47 | [The problem with the 5 whys](https://psnet.ahrq.gov/issue/problem-5-whys) | PSNet, on Alan Card, 2016-09-14 | 2026-12-22, part | not checked; ideas only | Too simple for causes | ours | asserted |
| S48 | [No automatic preference for the golden ratio](https://kops.uni-konstanz.de/entities/publication/44ba63bd-4625-4145-aefe-0c46baa05ca3) | Stieger and Swami, 2015 | 2026-12-22, search result | not checked; ideas only | No clear preference found | ours | measured |
| S49 | [A structured approach to strategic decisions](https://sloanreview.mit.edu/article/a-structured-approach-to-strategic-decisions/) | Kahneman, Lovallo and Sibony, undated | 2026-12-22, part | not checked; ideas only | Factors first, verdict last | ours | asserted |
| S50 | [Design theater](https://arxiv.org/abs/2607.22928) | Kashif Imteyaz and others, 2026-07-31 | 2026-12-22, part | CC BY 4.0 | Over 25 % of stated reasons absent | ours | measured |
| S51 | [Kelly's 14 rules](https://sustainability.lockheedmartin.com/content/dam/lockheed-martin/aero/photo/skunkworks/kellys-14-rules.pdf) | Lockheed Martin, undated | 2026-12-22, part | not checked; ideas only | Few people per project | ours | asserted |
| S52 | [Interview with a Toss UX writer](https://toss.im/tossfeed/article/uxwriter-interview) | Toss, undated | 2026-12-22, part | no licence seen; ideas only | Rules drawn from tests | ours | asserted |
| S53 | [A UX writing bot, issue 11](https://maily.so/makersnote/posts/d5rywkl4z1w) | Product Makers Note, 2026-04-22 | 2026-12-22, part | no licence seen; ideas only | Unreviewed cases spoiled the output | ours | asserted |
