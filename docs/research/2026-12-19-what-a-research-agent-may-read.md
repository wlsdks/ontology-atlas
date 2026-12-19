---
title: What a research agent may read, and what we may build on
doc_type: research
status: current
area: process
date: 2026-12-19
---

# What a research agent may read, and what we may build on

**Question.** Which public sources may an agent of ours open, and what may we do
with what it brings back?

**Answer.** Copyright protects wording, not ideas, in the United States and in
Korea (S1, S2, S3), so we may learn a method from any page we opened lawfully and
describe it in our own words. The larger risk is how the page was opened: several
sites forbid automated reading in their own terms. Those sites are read by a
person, or through their official interface, or not at all.

This is our reading on 2026-12-19, written without a lawyer. Section "What a
lawyer should settle" lists where we are unsure. The verdict per site is kept in
[`scripts/data/research-sources.json`](../../scripts/data/research-sources.json)
and not repeated here.

## Ideas and wording

- In the United States ideas, methods and systems are outside copyright, while an
  author's description of them stays protected (S1, S2).
- The Korean act defines a work as a creative expression of thought or emotion
  (article 2), leaves statutes, rulings and plain news facts free (article 7), and
  leaves programming languages, conventions and the way instructions are combined
  free (article 101-2) (S3).
- A summary can still be a copy when it follows the original closely. One recent
  appeal ruling on legal headnotes is reported to say so; we know it only from a
  law firm's report and call it unconfirmed (S4).

## Quoting

Korean law allows quotation for reporting, criticism, education or research
within a fair scope and asks for the source to be named (articles 28 and 37), and
it has a four-factor fair-use test (article 35-5) (S3). The United States sets no
number of words (S5). Our own limit of one sentence and 25 words is a house rule.

## Reading by machine

- We found no exception for text and data mining in the Korean act (S3). A bill on
  training models was still in committee in August 2026 (S6). A government guide
  of 2026 is reported to count ignoring robots.txt, or taking content behind a
  sign-in or payment, against fair use (S7).
- Getting around an access control is forbidden on its own, apart from copyright
  (S8, and article 104-2 in S3). Two early United States rulings let such claims
  go on: over public videos (S9) and over forum posts reached through search
  results (S10).
- Whether an agent that opens one page for a person counts as that person's visit
  is unsettled. One appeal ruling of August 2026 treated the user, not the maker
  of the tool, as the visitor, which moves the risk towards us (S11).
- robots.txt is a request and not a permission. A missing file means no rules, a
  server error means stay out (S12). Anthropic says its agents, the one that
  fetches for a user included, honour it (S13). Google says its fetchers that a
  user starts generally do not (S14).
- A newer line in robots.txt can say that a page must not be given to a model
  (S15). One large network blocks agents on pages with advertising by default for
  new sites since September 2026 (S16).

## Where sites draw the line

- YouTube allows no automated access or download without approval (S17), and its
  interface gives captions only to someone who may edit the video (S18). A person
  watches a talk; an agent looks for the speaker's own text.
- X's agreement for developers covers use through its interface or other means X
  allows, and bars redistribution (S19). The page with its general terms refused
  us.
- LinkedIn (S20), Substack (S21) and Discord (S22) forbid automated reading. Y
  Combinator forbids scraping its site (S23) and offers an official interface to
  Hacker News (S24).
- Reddit ended its feeds and is reported to close public access to its interface
  in March 2027 (S25). Its terms refused us.
- Naver's policy refused us. It is reported to plan a ban on giving the
  results of its search interface to a model (S26).
- arXiv asks for one request in three seconds and gives its metadata away freely
  (S27); the licence differs per paper (S28).
- IEEE forbids training on content from its interface, and other AI uses
  without consent (S29). Springer offers an interface for open-access articles (S30).
- GitHub does not count use of its interface as scraping (S31). A repository
  without a licence is all rights reserved (S32). A share-alike licence
  asks that what is built from a work carry the same licence (S33), so such text or
  code does not fit our MIT repository. Stack Overflow's posts are said to be under
  one; its terms refused us, so that is unconfirmed.

## People and leaks

The Korean privacy regulator treats public personal data as still regulated
(S34). So we name a person only for published work. Obtaining a trade secret
through someone's breach of duty is improper, finding it independently is not
(S35); we do not read leaks at all.

## What a lawyer should settle

1. Whether one fetch at a person's request is automated access under a site's
   terms, and who answers for it. This matters most.
2. Whether giving a page to a model is a copy that needs an exception in Korean
   law.
3. Whether our published know-how counts as commercial use.
4. Patents: a method described freely can still be patented. We did not look.

## What stays unproven

The terms of X, Reddit, Medium, Stack Overflow, Naver, ACM, Slack and IEEE's site
were never opened; the list says so under `confirm`, and those sites stay with a
person until somebody has read them. Articles 3 and 4 of the European directive
and Korean trade-secret law were not studied.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [17 U.S. Code 102](https://www.law.cornell.edu/uscode/text/17/102) | United States Congress, undated | 2026-12-19, part | statute, public domain; site text not used | Ideas and methods are outside copyright | ours | rule |
| S2 | [Circular 31](https://www.copyright.gov/circs/circ31.pdf) | U.S. Copyright Office, undated | 2026-12-19, full | work of the federal government, public domain | A description stays protected, the idea does not | ours | rule |
| S3 | [Korean Copyright Act](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=291259) | National Assembly of Korea, 2026-10-20 | 2026-12-19, full | statute, not protected (its article 7) | The articles named above; no mining exception | ours | rule |
| S4 | [Report on the headnote ruling](https://natlawreview.com/article/first-federal-appellate-fair-use-ruling-ai-training-rejects-non-generative-ais-use) | National Law Review, undated | 2026-12-19, search result | no licence seen; facts only | Copied headnotes were not fair use | ours | asserted |
| S5 | [Fair use questions](https://www.copyright.gov/help/faq/faq-fairuse.html) | U.S. Copyright Office, undated | 2026-12-19, part | work of the federal government, public domain | No fixed number of words is safe | ours | rule |
| S6 | [State of the AI bills](https://www.ddaily.co.kr/page/view/2026080410535093205) | Digital Daily, 2026-08-04 | 2026-12-19, part | no licence seen; facts only | The training bill was in subcommittee | ours | asserted |
| S7 | [On the fair-use guide](https://www.lawtimes.co.kr/news/articleView.html?idxno=217415) | Law Times, 2026-03-09 | 2026-12-19, part | no licence seen; facts only | What the guide counts against fair use | ours | asserted |
| S8 | [17 U.S. Code 1201](https://www.law.cornell.edu/uscode/text/17/1201) | United States Congress, undated | 2026-12-19, part | statute, public domain; site text not used | Bypassing access controls is forbidden | ours | rule |
| S9 | [Ace Cam v. Runway AI](https://www.loeb.com/en/insights/publications/2026/11/ace-cam-inc-v-runway-ai-inc) | Loeb and Loeb, 2026-11 | 2026-12-19, part | no licence seen; facts only | A claim over public videos may go on | ours | asserted |
| S10 | [Reddit v. SerpApi](https://www.loeb.com/en/insights/publications/2026/08/reddit-v-serpapi-llc) | Loeb and Loeb, 2026-08 | 2026-12-19, part | no licence seen; facts only | So may one over posts taken from search results | ours | asserted |
| S11 | [Ruling on agent access](https://www.cooley.com/news/insight/2026/2026-08-06-ninth-circuit-rules-on-ai-agent-access-to-third-party-websites-under-cfaa) | Cooley, 2026-08-06 | 2026-12-19, search result | no licence seen; facts only | The user was treated as the one visiting | ours | asserted |
| S12 | [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) | IETF, 2022-09 | 2026-12-19, part | IETF Trust terms; facts only | What a missing or failing robots.txt means | ours | rule |
| S13 | [Anthropic's crawlers](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) | Anthropic, 2026-11-04 | 2026-12-19, part | no licence seen; facts only | Its user-started fetcher honours robots.txt | ours | asserted |
| S14 | [Fetchers a user starts](https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers) | Google, undated | 2026-12-19, part | CC BY 4.0 by the site policy | Those generally ignore robots.txt | ours | rule |
| S15 | [Content signals](https://blog.cloudflare.com/content-signals-policy/) | Cloudflare, 2025-09-24 | 2026-12-19, part | no licence seen; facts only | A line that opts out of input to a model | ours | rule |
| S16 | [Options for AI traffic](https://developers.cloudflare.com/changelog/post/2026-07-01-ai-traffic-options/) | Cloudflare, 2026-07-01 | 2026-12-19, part | no licence seen; facts only | Agents blocked on advertising pages by default | ours | rule |
| S17 | [YouTube terms](https://www.youtube.com/static?template=terms) | YouTube, undated | 2026-12-19, terms page | the terms themselves | No automated access without approval | ours | rule |
| S18 | [Captions call](https://developers.google.com/youtube/v3/docs/captions/download) | Google, undated | 2026-12-19, part | CC BY 4.0 by the site policy | Needs the right to edit the video | ours | rule |
| S19 | [X developer agreement](https://docs.x.com/developer-terms/agreement) | X, undated | 2026-12-19, part | the terms themselves | Use through the interface, no redistribution | ours | rule |
| S20 | [LinkedIn user agreement](https://www.linkedin.com/legal/user-agreement) | LinkedIn, 2025-11-03 | 2026-12-19, terms page | the terms themselves | No bots, no copying without consent | ours | rule |
| S21 | [Substack terms](https://substack.com/tos) | Substack, 2026-10-06 | 2026-12-19, terms page | the terms themselves | No crawling or scraping, by hand or machine | ours | rule |
| S22 | [Discord terms](https://discord.com/terms) | Discord, 2026-12-15 | 2026-12-19, terms page | the terms themselves | No scraping without written consent | ours | rule |
| S23 | [Y Combinator legal](https://www.ycombinator.com/legal/) | Y Combinator, undated | 2026-12-19, terms page | the terms themselves | No scraping of the site | ours | rule |
| S24 | [Hacker News interface](https://github.com/HackerNews/API) | Y Combinator, undated | 2026-12-19, part | MIT repository | An official interface exists | ours | rule |
| S25 | [Reddit ends its feeds](https://techcrunch.com/2026/09/30/reddit-is-killing-rss-feeds-ending-public-api-access-because-of-ai-bots/) | Sarah Perez, 2026-09-30 | 2026-12-19, part | no licence seen; facts only | Feeds ended, public access to close in March 2027 | ours | asserted |
| S26 | [Naver and copying](https://www.newsis.com/view/NISX20260831_0003769836) | Newsis, 2026-08-31 | 2026-12-19, part | no licence seen; facts only | A planned ban on giving search results to a model | ours | asserted |
| S27 | [arXiv interface terms](https://info.arxiv.org/help/api/tou.html) | arXiv, undated | 2026-12-19, part | the terms themselves | One request in three seconds, free metadata | ours | rule |
| S28 | [arXiv licences](https://info.arxiv.org/help/license/index.html) | arXiv, undated | 2026-12-19, part | no licence seen; facts only | Each paper has its own licence | ours | rule |
| S29 | [IEEE interface terms](https://developer.ieee.org/API_Terms_of_Use2) | IEEE, undated | 2026-12-19, part | the terms themselves | No use in AI systems without consent | ours | rule |
| S30 | [Springer on mining](https://www.springernature.com/gp/researchers/text-and-data-mining) | Springer Nature, undated | 2026-12-19, part | no licence seen; facts only | An interface for open-access articles | ours | rule |
| S31 | [GitHub acceptable use](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) | GitHub, undated | 2026-12-19, part | the terms themselves | Using the interface is not scraping | ours | rule |
| S32 | [Licensing a repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) | GitHub, undated | 2026-12-19, part | CC BY 4.0 documentation | No licence means all rights reserved | ours | rule |
| S33 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.en) | Creative Commons, undated | 2026-12-19, part | Creative Commons site terms not read; facts only | Share-alike binds what is built from it | ours | rule |
| S34 | [Public personal data in AI](https://www.korea.kr/news/policyNewsView.do?newsId=156641502) | Government of Korea, 2024 | 2026-12-19, part | government notice; facts only | Public personal data is still regulated | ours | rule |
| S35 | [18 U.S. Code 1839](https://www.law.cornell.edu/uscode/text/18/1839) | United States Congress, undated | 2026-12-19, part | statute, public domain; site text not used | What counts as improper means | ours | rule |
