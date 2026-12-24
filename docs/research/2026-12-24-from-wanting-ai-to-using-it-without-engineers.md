---
title: Where people without engineers stop on the way to AI that stays in use
doc_type: research
status: current
area: product
date: 2026-12-24
---

# Where people without engineers stop on the way to AI that stays in use

**Question.** Between "we want AI in our work" and a piece of AI-assisted work
still used three months later, at which steps do people without engineering skill
stop, and which methods or screens have evidence of getting them past each one?

**Answer.** The best-supported stops are checking the result and choosing the
work. People new to building with AI accept a result after one good example, and
business people miss serious flaws when they review (S3, S4). Many small firms
say they lack an example that fits them, and startups shown how others
reorganized work found more uses (S1, S2). So the strongest design lead is a run
over the person's own past cases that starts without being asked for. We found
no study that followed something a non-developer built for three months.

**How far to trust this.** One agent read the sources on 2026-12-24, most of them
through a fetching tool's summary. The order of the steps and every "for Atlas"
line are our reading; no source measured how many people are lost at each step,
and none of the screens was tried. A second agent checked S3, S4, S14 and S36
against their pages and the text was corrected; the other sources were not
checked twice. Each claim is marked study, first-person,
official or vendor. No conclusion rests on a vendor alone.

## The steps, by how well the stop is supported

| Rank | Step | Where people stop | Strength | Best-supported method | For Atlas |
|---|---|---|---|---|---|
| 1 | Trusting it | They stop testing after one success (S3) and miss flaws on review (S4) | Two small studies that agree | Judging real cases one by one (S5); laying the answer out in steps helped unevenly (S4) | Run past cases by itself; ask right or wrong |
| 2 | Choosing the work | No example fits their work (S1); weaker owners bring the hardest problems (S6) | A survey and two field experiments on other groups | Seeing how other firms reorganized (S2) | Cases from similar work beside the person's own steps |
| 3 | Describing the work | Skilled people leave out decisions (S7, unconfirmed) | Tiny samples; one first-person account agrees (S10) | Saying it back, then asking for the rule at each choice (S8) | An interview that repeats and challenges |
| 4 | Building and keeping it running | Confusion when it breaks (S9); silent faults in later months (S10) | A survey and accounts | A check after each step (S11); a working start to change is the researchers' choice, not compared (S3) | Start from an example; say when a run did not happen |
| 5 | Colleagues | Use differs more by firm than by a person's habits (S13) | A large experiment on another tool | Fewer steps (S15); findings about AI travel from a senior person, which did not raise use (S14) | Show the finished work, not who used AI |
| 6 | Showing the effect | Felt savings differ from timed ones (S16, S17) | An official evaluation and a study, small timed parts | Time real cases before and after, less unused output (S16) | First readings before switching on |
| 7 | What stays with a person | No study of where they stop; approval passes for a safeguard | A large meta-analysis of other settings (S23) | A few chosen checkpoints (S12) | A person's step before what cannot be undone |

## 1. Describing the work

- **Where it stops.** When three experts taught a medical procedure, about 71 % of
  the knowledge steps and 73 % of the decisions went unsaid, and prompting raised
  the steps described from 44 to 66 % (S7, study, unconfirmed: the page refused
  us). An office worker's first automation ran and gave wrong numbers because the
  explanation of the work was wrong (S10, first-person).
- **What helps.** One expert interviewer's most common act was to repeat the
  answer back for correction: 171 times in 473 turns, against 78 requests for the
  next steps. At each choice the interviewer asked for the criteria, took a
  missing "if, then" as a gap, and proposed a plausible wrong version to see
  whether it was corrected (S8, study of one interviewer).
- **Can an AI ask?** A chatbot recovered up to about 74 % of the listed needs, with
  about as many interview mistakes as student interviewers. A three-sentence
  instruction recovered more than a long guided one (S18, study, 33 interviews,
  mostly students playing roles).
- **For Atlas.** Ask about the last real case, not the usual one. After each
  answer show it as a step and ask what is wrong with it. Where a step holds a
  choice and no condition, ask for the rule. The starting question is ours; no
  source compared it with others.

## 2. Choosing the first piece

- **Where it stops.** Of 307 member firms of a Korean association, 71.4 % said they
  need AI and 17.6 % were making a concrete plan. The most cited difficulty when
  considering it was the lack of a fitting example, at 49.2 % (S1, study,
  self-report). In another Korean survey of 1,066 firms 57.5 % used AI, and
  content and advertising text made up 50.7 % of the uses (S19, study).
- **What helps.** Startups shown how others had reorganized around AI found 44 %
  more uses and earned 1.9 times the revenue, mostly at the top end (S2, study,
  515 fast-growing startups).
- **Against it.** Advice alone does not help everyone. Among 640 small business
  owners in Kenya an AI adviser had no average effect; the stronger half gained
  15 %, the weaker half lost 8 % and had asked about harder problems (S6, study,
  read in the university's news).
- **Criteria.** Deployed engineers look for volume, a result that can be checked,
  room for error and a way to correct it, and turn away work a fixed rule can do
  (S20, first-person and vendor). British government guidance starts from the
  need and bars AI acting alone in high-risk areas (S21, official). We found no
  test of any such checklist. What people wish to hand over says little about what
  AI can do: the two correlate at 0.17 (S22, study).
- **For Atlas.** Offer at most three steps from the person's own map, each with how
  often it happens, what a mistake costs and how one would notice it, and leave
  out any step whose result nobody can check.

## 3. What stays with a person

- **What the evidence says.** Over 106 experiments, people with AI did worse on
  average than the better of the two alone, mainly in decisions; they gained
  where the person was the better one (S23, study). So adding a person to a step
  is no gain by itself.
- **What helps.** Making people think before they accept the AI's answer reduced
  blind agreement more than explanations did, and people liked the most
  protective designs least (S24, study, 199 people). Checks at chosen points took
  13.5 % less time than one check at the end, and 81 % preferred them; for late
  errors they were slightly slower (S12, study, 48 people).
- **From practice.** A team of non-developers found its bot calling a job done
  after six of eight items. It now cannot say so without proof of having read the
  whole list, and it shows before and after for approval (S25, first-person).
- **For Atlas.** Mark each step as the AI's, the person's or checked by a person.
  Put a check before anything sent, paid or deleted and after the step where an
  early mistake would spread. Show the change, not a summary of it.

## 4. Building it, and keeping it running

- **Where it stops.** Among 54 non-developers who code with AI, confusion when code
  broke was higher than among professionals, and theirs was the only group with
  people who never check before use (S9, study, self-report). People read
  automation rules inconsistently, because a state that lasts and an event that
  happens look alike (S26, study).
- **The second month.** The office worker's automation went wrong when the month
  changed, and again at a new exception (S10, first-person). A product owner's
  dashboard stopped updating on some days (S27, first-person). One bot had a
  single person who could repair it (S25, first-person). An operations worker
  reports that training covers making code and not running it (S28, first-person).
- **An owner's account.** The head of a small firm discarded a set of tools after
  misjudging it three times, then designed first and kept AI for what varies and
  fixed code for what does not (S29, first-person; the author does not call it a
  success yet).
- **What helps.** Researchers gave everyone a working bot to improve, since a pilot
  with an open task led to little trying; they compared it with nothing (S3). Workflows with a check
  after each step, learned from failed and successful runs, raised an agent's
  success from 24.2 to 70.1 % on 15 tasks (S11, study).
- **How products start people.** Google's builder recommends a template first and
  also builds from a description; its test run really sends messages and changes
  files (S30, vendor). A published skill for making skills reads the
  conversation first, asks about exceptions, then has the person confirm two or
  three test requests (S31, vendor).
- **For Atlas.** Start from a similar example filled with the person's own names.
  Make a trial run unable to send or change anything. Show each expected run
  that did not happen, and ask before the first run of a new month or a case
  unlike the earlier ones.

## 5. Trusting it

- **Where it stops.** Ten people new to prompting had a screen for systematic
  tests. None used it, most called one success enough, and none collected more
  than two conversations before changing things. The few who labelled errors
  stopped when the labels turned out to do nothing for them (S3, study, 2023
  model). Business professionals judging plain-language explanations of AI
  analyses, with the code hidden, caught no critical flaw consistently, and
  some flaws nobody saw (S4, study, 10 and 18 people).
- **What helps.** An answer laid out in clear steps went with more people finding
  one flaw, 8 of 9 against 5 of 10, but the effect was not consistent across
  flaws; technical alternatives often overwhelmed (S4, study). Judging outputs is how people discover their criteria, so asking
  for all criteria first comes too early (S5, study, nine developers).
  Spreadsheet users given marks for tested cells tested better and were less
  overconfident (S32, study, unconfirmed).
- **Pass or fail.** Two practitioners prefer it to a five-point scale because it
  forces a decision, and show no measurement (S33, first-person).
- **In products.** Test sets from real user questions, from a spreadsheet or from
  past runs exist (S34, S35, vendor). We found no published effect on people who
  do not program.
- **For Atlas.** After building, run ten past cases without being asked. Show one
  at a time: what came in, what the person did then, what the AI does now.
  Ask right or wrong, and why if wrong. Let each "wrong" visibly become a
  rule or a kept case, and run all kept cases again after every change. Say
  what the count means: by our arithmetic ten right of ten still allows a true
  failure rate of about 26 % at 95 % confidence, thirty of thirty about 10 %.

## 6. Getting colleagues to use it

- **Where it stops.** In 66 firms weekly use of an office assistant peaked at 55 %
  and settled just under 40 %; 20 % did not use it in months four to six. The
  firm predicted use about twice as well as a person's own earlier habits, and
  the share of colleagues with access added almost nothing (S13, study, partly
  by its vendor).
- **Being seen.** When an evaluator could see how often freelancers followed the
  AI, they followed it less, 26.2 against 30.5 %, and accuracy was 76.4 against
  79.1 %. Reassurance did not help (S36, study, 449 people).
- **What helps.** Findings about AI spread further when given to a senior person;
  telling people about colleagues' use changed nothing, and in one round only
  3 % of colleagues remembered anything weeks later (S14, study). It measured
  news of AI; colleagues' use of the tool did not rise. A deployed engineer saw working agents dropped for being
  slow or offering too many options, and fixed it with fewer steps (S15,
  first-person). In one large company most assistants in active use served one
  person's work, some made by others (S37, case study).
- **Against more guidance.** Pairs told to talk through a fixed protocol wrote worse
  documents, 10.7 against 15.6 points, and far more often none (S38, study by
  the vendor; the groups met at different times of day).
- **For Atlas.** Let the person who answers for the work hand it over, with one
  finished piece of real work and one action. Never show who used AI or how much.

## 7. Showing the effect

- **Where it goes wrong.** In a British ministry's trial, savings shrank once unused
  output and tasks done only because the tool existed were taken out:
  brainstorming from 2.1 to 0.5 hours. Diaries reported savings in
  data analysis, while observed users were slower and less accurate at it. It
  found no evidence of higher productivity, with little data collected on it
  (S16, official; small observed samples). Developers in 2025 believed they
  were 20 % faster and were 19 % slower (S17, study). The same group's 2026
  data points the other way and it calls that signal unreliable (S39), so the
  gap between belief and clock is what we take.
- **What helps.** Deployed engineers record volume, time and error rate before
  building, then have experts grade the AI and the present process on one scale
  (S20, first-person and vendor).
- **For Atlas.** Before switching on, ask for the time and the corrections of the
  last five cases and keep them as readings of the goal's measure. Ask again
  after four and twelve weeks. Take off corrections, unused results and work
  that exists only because of the AI, and show "no difference" as plainly as a
  gain.

## Three findings against a builder's instinct

1. **A test screen does not make people test.** None of ten used one (S3). The run
   has to come to them.
2. **Showing how much AI was used can lower its use.** Visibility went with less use
   and less accuracy (S36), and news of colleagues' use moved nothing (S14).
3. **An approval button is not a safeguard.** Reviewers miss critical flaws (S4), a
   person and an AI together often decide worse than the better of the two
   (S23), and people like least the designs that protect them best (S24).

## What stays unproven

- Whether anything a non-developer built is still used after three months. Blogs
  give shares abandoned within 90 days; we could trace none to a study and use
  none. Atlas could learn it by asking its own users at twelve weeks.
- How many people are lost at each step. The only chain of numbers we found is a
  vendor's: some 300 inquiries, 34 free trials, 30 finished, 4 contracts (S40,
  vendor; contracts, not use).
- Whether running past cases without being asked improves a lay person's judgment.
  A trial with a few people, half with the run and half with a button, would show
  whether to go on, not prove it.
- A task-level checklist from a Korean agency. News of the national agency's
  strategy names priority for high-impact work and a planned guideline (S41);
  the ministry's call for example firms gives no way to choose work (S42).
- An account by a small business owner of six months of use. The closest is S29.
- Employer encouragement is reported to raise the benefits of use by 10 to 40 %,
  and "does not suit our work" to be the reason Korean small firms most often
  give against AI. Both are unconfirmed, since the pages refused us (S43, S44).

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Survey of AI adoption in small firms](https://www.etnews.com/20261102000301) | ETNews on the Main-Biz Association's survey, 2026-11-02 | 2026-12-24, part | no licence seen; facts only | Need against plan; difficulties by stage | ours | measured |
| S2 | [Mapping AI into production](https://www.insead.edu/faculty-research/publications/working-papers/mapping-ai-production-a-field-experiment-firm) | Hyunjin Kim, Rembrand Koning, Dahyeon Kim, 2026 | 2026-12-24, part | no licence seen; ideas only | Examples of reorganizing led to more uses | ours | measured |
| S3 | [Why Johnny can't prompt](https://people.eecs.berkeley.edu/~bjoern/papers/zamfirescu-johnny-chi2023.pdf) | J.D. Zamfirescu-Pereira and others, 2023-04 | 2026-12-24, part | CC BY-NC 4.0 | No systematic testing; one success is enough; all given a working bot | ours | measured |
| S4 | [Non-programmers assessing AI-generated code](https://arxiv.org/html/2508.06484v1) | Yuvraj Virk, Dongyu Liu, 2025-08-08 | 2026-12-24, part | CC BY 4.0 | Flaws missed; clear steps helped unevenly | ours | measured |
| S5 | [Who validates the validators?](https://arxiv.org/html/2404.12272) | Shreya Shankar and others, 2024-04-18 | 2026-12-24, part | CC BY 4.0 | Judging outputs forms the criteria | ours | measured |
| S6 | [Mixed results in helping small businesses](https://newsroom.haas.berkeley.edu/research/gen-ai-experiment-shows-mixed-results-in-helping-small-businesses-grow/) | Laura Counts, 2024-04-01 | 2026-12-24, part | all rights reserved; facts only | No average effect; stronger gain, weaker lose | ours | measured |
| S7 | [Experts teaching a medical procedure](https://pubmed.ncbi.nlm.nih.gov/24667500/) | not readable to us, 2014 | 2026-12-24, search result | the page refused us; facts only | Shares of steps left out | ours | measured |
| S8 | [Expertise in cognitive task analysis interviews](https://escholarship.org/uc/item/2vh8x287) | Danny Koh and others, 2015 | 2026-12-24, full | no licence seen; ideas only | What an expert interviewer does | ours | measured |
| S9 | [From prompting to verification](https://arxiv.org/html/2605.24521v1) | Ahmed Fawzy, Amjed Tahir, Kelly Blincoe, 2026-05-23 | 2026-12-24, part | CC BY 4.0 | Confusion when code breaks; some never check | ours | measured |
| S10 | [A non-developer's automation](https://brunch.co.kr/@lifoj/104) | LIFOJ, 2026-06-04 | 2026-12-24, part | no licence seen; ideas only | Wrong description, wrong numbers; later faults | ours | asserted |
| S11 | [ReUseIt](https://arxiv.org/html/2510.14308) | Yimeng Liu and others, 2026-01-24 | 2026-12-24, part | CC BY 4.0 | Checks after steps raise success | ours | measured |
| S12 | [When should users check?](https://arxiv.org/html/2510.05307) | Jieyu Zhou and others, 2026-09-15 | 2026-12-24, part | CC BY 4.0 | Checks at chosen points save time | ours | measured |
| S13 | [Shifting work patterns with generative AI](https://arxiv.org/html/2504.11436v4) | Eleanor Dillon and others, 2025-11-13 | 2026-12-24, part | CC BY 4.0 | Use over six months; the firm matters most | ours | measured |
| S14 | [How do organizations learn?](https://documents1.worldbank.org/curated/en/099554402092623269/pdf/IDU-1f49a6eb-0b38-4d1a-95ac-b4e917061f55.pdf) | Mahvish Shaukat, Andreas Stegmann, Mattie Toma, undated | 2026-12-24, part | no licence seen on the pages read; ideas only | Senior people spread findings, not use | ours | measured |
| S15 | [What is a forward deployed engineer?](https://www.fasilhawultie.com/blog/what-is-a-forward-deployed-engineer) | Fasil Hawultie, 2026-12-08 | 2026-12-24, part | no licence seen; ideas only | Working agents dropped; fewer steps | ours | asserted |
| S16 | [Evaluation of an office assistant pilot](https://assets.publishing.service.gov.uk/media/68adbe409e1cebdd2c96a19d/dbt-microsoft-365-copilot-evaluation.pdf) | UK Department for Business and Trade, 2025-08-28 | 2026-12-24, part | Open Government Licence v3.0 | Savings corrected; diary against observation | ours | measured |
| S17 | [Early-2025 AI and experienced developers](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/) | METR, 2025-07-10 | 2026-12-24, part | all rights reserved; ideas only | Believed against measured speed | ours | measured |
| S18 | [LLMREI](https://arxiv.org/html/2507.02564) | Alexander Korn, Samuel Gorsch, Andreas Vogelsang, 2025-07-03 | 2026-12-24, part | arXiv non-exclusive licence; ideas only | An AI interviewer's share of needs found | ours | measured |
| S19 | [Survey of 1,066 small firms](https://news.nate.com/view/20260726n02982) | Newsis, 2026-07-26 | 2026-12-24, part | no licence seen; facts only | Share using AI, and for what | ours | measured |
| S20 | [How engineers turn ideas into AI agents](https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents) | Abby Sticha, Anthropic, 2026-12-07 | 2026-12-24, part | no licence seen; ideas only | Criteria, first readings, side-by-side grading | ours | asserted |
| S21 | [AI playbook for the UK government](https://www.gov.uk/government/publications/ai-playbook-for-the-uk-government/artificial-intelligence-playbook-for-the-uk-government-html) | UK Government, 2025-02-10 | 2026-12-24, part | Open Government Licence v3.0 | Start from need; not alone where risk is high | ours | rule |
| S22 | [Future of work with AI agents](https://arxiv.org/html/2506.06576v2) | Yijia Shao and others, 2025-06-11 | 2026-12-24, part | arXiv non-exclusive licence; ideas only | Wish and ability hardly correlate | ours | measured |
| S23 | [When combinations of humans and AI are useful](https://arxiv.org/html/2405.06087) | Michelle Vaccaro, Abdullah Almaatouq, Thomas Malone, 2024-10-29 | 2026-12-24, part | CC BY 4.0 | Losses in decisions, gains where people lead | ours | measured |
| S24 | [To trust or to think](https://arxiv.org/abs/2102.09692) | Zana Buçinca, Maja Malaya, Krzysztof Gajos, 2021-02-19 | 2026-12-24, part | CC BY 4.0 | Thinking first reduces blind agreement; disliked | ours | measured |
| S25 | [An agent made by non-developers](https://brunch.co.kr/@buzzvil/142) | Buzzvil, 2026-12-08 | 2026-12-24, part | no licence seen; ideas only | False "done", proof, before and after | ours | asserted |
| S26 | [Mental models in trigger-action programming](https://hcrlab.cs.washington.edu/publications/huang2015ubicomp) | Justin Huang, Maya Cakmak, 2015 | 2026-12-24, part | no licence seen; ideas only | Rules read inconsistently | ours | measured |
| S27 | [A non-developer builds automations](https://brunch.co.kr/@mojuns/62) | June, 2026-03-09 | 2026-12-24, part | no licence seen; ideas only | A dashboard that stopped on some days | ours | asserted |
| S28 | [Much AI training, nobody teaches running it](https://brunch.co.kr/@cs-for-us/2) | Cho Su-ji, 2026-08-04 | 2026-12-24, part | no licence seen; ideas only | Gap between making and running | ours | asserted |
| S29 | [An owner rebuilds the tools](https://www.gpters.org/nocode/post/review-company-ceo-who-hPmP4e8ym6CDhiE) | head of a small firm under a pen name, 2026-08-06 | 2026-12-24, part | all rights reserved; terms forbid collecting content as training data; ideas only | Design first; AI for what varies | ours | asserted |
| S30 | [Get started with Workspace Studio](https://support.google.com/workspace-studio/answer/16444479?hl=en) | Google, undated | 2026-12-24, part | no licence seen; facts only | Template first; a test run is real | ours | rule |
| S31 | [Skill creator](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md) | Anthropic, undated | 2026-12-24, part | Apache-2.0 | Interview, then two or three test requests | ours | rule |
| S32 | [An empirical evaluation of spreadsheet testing](https://computer.org/csdl/proceedings-article/icse/2000/00870414/12OmNqBKTWS) | Gregg Rothermel and others, 2000 | 2026-12-24, search result | not checked; ideas only | Marks for tested cells improve testing | ours | measured |
| S33 | [Why pass or fail](https://hamel.dev/blog/posts/evals-faq/why-do-you-recommend-binary-passfail-evaluations-instead-of-1-5-ratings-likert-scales.html) | Hamel Husain, Shreya Shankar, 2025-05-29 | 2026-12-24, part | no licence seen; ideas only | Two choices force a decision | ours | asserted |
| S34 | [Create a test set](https://learn.microsoft.com/en-us/microsoft-copilot-studio/analytics-agent-evaluation-create) | Microsoft, 2026-12-10 | 2026-12-24, full | personal, non-commercial use of documents; facts only | Where test cases come from | ours | rule |
| S35 | [Why test AI workflows](https://docs.n8n.io/build/integrate-ai/test-and-improve-ai-workflows/understand-why-to-test) | n8n, undated | 2026-12-24, part | no licence seen; facts only | Test cases from past runs and faults | ours | rule |
| S36 | [Barriers to AI adoption: image concerns](https://arxiv.org/html/2511.18582) | David Almog, 2026-08-24 | 2026-12-24, part | CC BY 4.0 | Being seen lowers use and accuracy | ours | measured |
| S37 | [The case of Fujitsu](https://cmr.berkeley.edu/2025/09/genai-adoption-through-platform-thinking-the-case-of-fujitsu/) | Daniel Trabucchi, Tommaso Buganza, 2025-09-22 | 2026-12-24, part | all rights reserved; ideas only | Assistants in use serve individual work | ours | asserted |
| S38 | [Scaffolding human-AI collaboration](https://arxiv.org/html/2604.08678) | Alex Farach and others, 2026-04-19 | 2026-12-24, part | arXiv non-exclusive licence; ideas only | A fixed protocol lowered quality | ours | measured |
| S39 | [Update on developer speed](https://metr.org/blog/2026-02-24-uplift-update/) | METR, 2026-02-24 | 2026-12-24, part | all rights reserved; ideas only | Newer data, called unreliable | ours | measured |
| S40 | [Results of an AX consulting programme](https://supple.kr/news/cmx3zcp6tco2qkwp84oog0myn) | Money Today, 2026-12-01 | 2026-12-24, part | all rights reserved; facts only | From inquiry to contract | ours | asserted |
| S41 | [NIA's AX strategy](http://www.itdaily.kr/news/articleView.html?idxno=236467) | IT Daily, 2025-11-24 | 2026-12-24, part | all rights reserved; facts only | High-impact work first; guideline planned | ours | asserted |
| S42 | [Call for firms with AI results](https://eiec.kdi.re.kr/policy/materialView.do?num=286137) | Korean SME ministry, 2026-09-01 | 2026-12-24, part | all rights reserved by the host; facts only | Judging criteria only | ours | rule |
| S43 | [Labour effects of chatbots in Denmark](https://www.nber.org/papers/w33777) | Anders Humlum, Emilie Vestergaard, 2025 | 2026-12-24, search result | the page refused us; facts only | Encouragement and benefits | ours | measured |
| S44 | [Generative AI and the SME workforce](https://www.oecd.org/en/publications/generative-ai-and-the-sme-workforce_2d08b99d-en/full-report/component-6.html) | OECD, 2025-11 | 2026-12-24, search result | the page refused us; facts only | Reason given against AI | ours | measured |
