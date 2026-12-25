---
title: What Git's and GitHub's rules ask of Atlas
doc_type: research
status: current
area: process
date: 2026-12-25
---

# What Git's and GitHub's rules ask of Atlas

**Answer.** Atlas may run the person's own `git`, read a repository's files with
its own reader, and name Git in words. It may not copy or port Git's code or
documentation text, fold "Git" into a product name as a syllable, or suggest
endorsement. Atlas kept most of this; what it missed is changed with this file.

Not legal advice. **Reading** marks a conclusion no source states about Atlas.

## 1. Git's licence

| What | Verdict | Why |
|---|---|---|
| Run the installed `git` | Allowed | Running is outside the GPL's scope; output is covered only if itself based on the program (S1) |
| Ship `git` with Atlas | Allowed with duties | Licence, notices, and the source or a written offer (S1) |
| Copy or port Git's C code | Forbidden in an MIT product | Work derived from it goes under the GPL as a whole, and translation counts as modification (S1). **Reading:** a Rust port is a translation |
| Port the LGPL parts (`xdiff`, `list.h`) | Do not | A changed version must stay an LGPL library; linking brings notice and relinking duties (S2, S3) |
| `reftable` in Git's tree | Permissive | Its own BSD licence (S4) |
| Copy documentation text | Do not | The format pages belong to the Git suite (S5). **Reading:** the GPL covers their wording |
| Write our own reader from those pages | Allowed | Formats and methods are not protected expression (S20, S21, S22) |

**Reading:** a process that exchanges only arguments and text with ours is a
separate program. The GPL FAQ appears to agree, but its site refused our reader
and we saw only search results: unconfirmed (S26).

gitoxide found that hook templates copied in its first days were GPL files, and
replaced them (S12). Small text files count too.

## 2. The name and logo

The policy covers the word "Git", the logos and a slogan (S6).

- **Allowed without asking:** naming unmodified Git, naming it as a distinct
  part of an offering, factual reference to the project, its products or
  protocols, and names of the form "[Product Name] for Git".
- **Forbidden:** confusion about origin, more association than exists, a name
  that sounds like a successor, "Git" as a syllable of a product's name, and
  merchandise. GitHub and GitLab hold older licences, so they are no precedent.
- **Asked for:** ® or ™ after the first prominent mention, waived for informal
  uses. The policy offers a sentence for lists of others' trademarks.
- **Logo:** CC BY 3.0 as a picture (S7), but also a mark, so the policy still
  applies. Atlas does not need it.
- **Silent on:** tabs, screens and other labels, where ® goes inside an app, and
  domain names. Conservancy alone decides what complies.

**Is a tab named "Git" descriptive?** **Reading:** probably yes. It says which
program and repository the screen works on, and it is not a product name. United
States law also protects fair, good-faith descriptive use (S25). What weakens
this: parts of the screen may come from our own reader, not from Git. "Atlas
Git" would be weaker, and "GitAtlas" is the forbidden syllable case.

## 3. GitHub

- **Terms follow the person.** They apply when the API is used through another
  product, and excessive use can suspend that person's access (S8).
- **Scraping** means automated extraction from the site; the API is not counted
  (S9). So: `gh` or the API, never the web pages.
- **Forbidden:** excessive automated bulk activity (S9), and sharing tokens to
  get past the limits (S8).
- **Pace:** one request at a time, a second between many writes, and after a
  limit wait as long as the answer says, otherwise at least a minute (S10). A
  signed-in person has 5,000 requests an hour across their tools (S11).
- **Personal data** only for the purpose the person authorised (S9).
- **Logo:** may link to GitHub or show an integration, less prominent than our
  own name, not recoloured or combined. Colours: white, black, in few cases grey
  or green. The same page asks for prior written permission and does not say how
  the two fit (S13).

## 4. Building blocks

| Project | Licence | Read for ideas | Link | Copy |
|---|---|---|---|---|
| gitoxide, `gix-index`, `gix-status` | MIT or Apache-2.0 (S14) | Yes | Yes | Yes, with notice |
| `notify` | CC0; helper crates MIT or Apache-2.0 (S15) | Yes | Linked today | Yes |
| watchman | MIT (S16) | Yes | Yes | Yes, with notice |
| Jujutsu | Apache-2.0 (S17) | Yes | Yes | Yes, with notice |
| libgit2 | GPL-2.0 with a linking exception (S18) | With care | Yes, compiled; changes to it stay GPL | No |
| Sapling | GPL-2.0; its web interface MIT (S19) | With care | No | MIT part only |
| GitButler | FSL-1.1-MIT (S23) | Yes | No | No; each version turns MIT after two years |

**A hole in our gate.** `libgit2-sys` declares only MIT or Apache-2.0 (S24),
while the C library it wraps is GPL with the exception. **Reading:**
`pnpm licenses:check` would pass it. Atlas does not use it.

## 5. Reading GPL source, then writing our own

- Ideas, methods and interface principles are free; expression is not (S20, S21).
- The European Court held that data file formats are not protected expression,
  but that using a format's obtained source to build similar elements may be
  partial reproduction (S22).
- A treatise warns that someone who has seen the source can copy without knowing
  it, and calls two separate teams the strong defence (S27). Code with only one
  or two workable forms is not protected (S28).

**Reading:** reading GPL code is not forbidden, but it weakens our evidence. So
whoever writes our reader works from the format pages, tests against `git`, and
gitoxide, not from Git's C code, and writes down which. A model may have met that
code in training; no source we read settles that.

## Atlas today (origin/main)

**Conforms**

- No Git, libgit2 or gitoxide crate in `src-tauri/Cargo.lock`; no bundled `git`
  (`src-tauri/tauri.conf.json:53-60`); no marker of code ported from Git.
- An index reader of our own
  (`src-tauri/crates/hardened-git/src/direct_read.rs:80`). Its sources are not
  written down.
- No Git logo found; the rail draws its own sign
  (`src/shared/ui/atlas-icon/atlas-glyphs.ts:99`).
- GitHub is asked anonymously, with a request limit and a stop on a rate limit
  (`src-tauri/src/git/briefing/prs.rs:22`, `prs/response.rs:111`). We found no
  call to `gh` in the app.

**Changed with this file**

- Git is named in the trademark notices: `NOTICE.md`, the website's footer and
  the licence text that Settings › About opens, and with ® at its first mention
  in the README.
- GitHub's mark is drawn white or black only; it took the grey of the text
  beside it.
- The server image and the `.mcpb` bundle carry the licences of the crates
  inside the program. Both had only our own `LICENSE`.

**Still open.** The published server image stands on Alpine, whose BusyBox is
GPL-2.0 (S29). An image without a base system (`FROM scratch`) would end the
question.

## What stays unproven

- Whether a "Git" tab satisfies Conservancy, and where ® belongs in an app. A
  mail to the policy's address settles it.
- Whether GitHub's permission sentence overrides its allowed uses, and whether
  our two drawings match its current files. GitHub can say.
- For a lawyer: is a model-written reader independent of Git's code? Does the
  image owe a source offer? Does GitHub's list of allowed uses of information,
  which names researchers and archivists (S9), limit an app like ours?

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Git: COPYING](https://github.com/git/git/blob/master/COPYING) | Git project, undated | 2026-12-25, part, api | Verbatim copies allowed | Scope, derived works, source duty | ours | rule |
| S2 | [Git: README](https://github.com/git/git/blob/master/README.md) and [xdiff header](https://github.com/git/git/blob/master/xdiff/xdiff.h) | Git project, undated | 2026-12-25, part, api | GPL-2.0, LGPL-2.1; facts only | Some parts have other licences | ours | rule |
| S3 | [Git: LGPL-2.1](https://github.com/git/git/blob/master/LGPL-2.1) | Free Software Foundation, undated | 2026-12-25, part, api | Verbatim copies allowed | Terms for changing and linking | ours | rule |
| S4 | [Git: reftable licence](https://github.com/git/git/blob/master/reftable/LICENSE) | Google, 2020 | 2026-12-25, part, api | BSD | A permissive part | ours | rule |
| S5 | [Git index format](https://github.com/git/git/blob/master/Documentation/gitformat-index.adoc) | Git project, undated | 2026-12-25, part, api | GPL-2.0; facts only | The format is published | ours | rule |
| S6 | [Git trademark policy](https://git-scm.com/about/trademark) | Software Freedom Conservancy, 2025-04-11 | 2026-12-25, full, api | Site source MIT; no robots file | Uses allowed, forbidden and not mentioned | ours | rule |
| S7 | [Git logos](https://git-scm.com/community/logos) | Jason Long, undated | 2026-12-25, part | CC BY 3.0; no robots file | The logo's copyright licence | ours | rule |
| S8 | [GitHub Terms of Service](https://github.com/github/docs/blob/main/content/site-policy/github-terms/github-terms-of-service.md) | GitHub, 2026-04-27 | 2026-12-25, part, api | CC BY 4.0 | API terms and trademarks | ours | rule |
| S9 | [GitHub Acceptable Use Policies](https://github.com/github/docs/blob/main/content/site-policy/acceptable-use-policies/github-acceptable-use-policies.md) | GitHub, undated | 2026-12-25, part, api | CC BY 4.0 | Scraping, bulk activity, personal data | ours | rule |
| S10 | [REST API best practices](https://github.com/github/docs/blob/main/content/rest/using-the-rest-api/best-practices-for-using-the-rest-api.md) | GitHub, undated | 2026-12-25, full, api | CC BY 4.0 | Pace and waiting | ours | rule |
| S11 | [REST API rate limits](https://github.com/github/docs/blob/main/content/rest/using-the-rest-api/rate-limits-for-the-rest-api.md) | GitHub, undated | 2026-12-25, part, api | CC BY 4.0 | The hourly limit | ours | rule |
| S12 | [gitoxide report, July 2023](https://github.com/GitoxideLabs/gitoxide/blob/main/etc/reports/23-07.md) | gitoxide, 2023-07 | 2026-12-25, part, api | MIT or Apache-2.0 | GPL templates found and replaced | ours | asserted |
| S13 | [GitHub logo guide](https://brand.github.com/foundations/logo) | GitHub, undated | 2026-12-25, part | Contents reserved; no robots file; rules only | Logo uses and colours | ours | rule |
| S14 | [gix-index manifest](https://github.com/GitoxideLabs/gitoxide/blob/main/gix-index/Cargo.toml) and [gix-status manifest](https://github.com/GitoxideLabs/gitoxide/blob/main/gix-status/Cargo.toml) | gitoxide, undated | 2026-12-25, part, api | MIT or Apache-2.0 | The licence | ours | rule |
| S15 | [notify README](https://github.com/notify-rs/notify/blob/main/README.md) | notify contributors, undated | 2026-12-25, part, api | CC0-1.0 | Licence per crate | ours | rule |
| S16 | [watchman licence](https://github.com/facebook/watchman/blob/main/LICENSE) | Meta, undated | 2026-12-25, part, api | MIT | The licence | ours | rule |
| S17 | [Jujutsu licence](https://github.com/jj-vcs/jj/blob/main/LICENSE) | jj contributors, undated | 2026-12-25, part, api | Apache-2.0 | The licence | ours | rule |
| S18 | [libgit2: COPYING](https://github.com/libgit2/libgit2/blob/main/COPYING) | libgit2 contributors, undated | 2026-12-25, part, api | GPL-2.0 with linking exception | What the exception covers | ours | rule |
| S19 | [Sapling README](https://github.com/facebook/sapling/blob/main/README.md) | Meta, undated | 2026-12-25, part, api | GPL-2.0, parts MIT | Licence per part | ours | rule |
| S20 | [17 U.S.C. 102](https://www.law.cornell.edu/uscode/text/17/102) | United States Code, undated | 2026-12-25, part | Statute | Ideas and methods are free | ours | rule |
| S21 | [Directive 2009/24/EC](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32009L0024) | European Union, 2009 | 2026-12-25, part | Reuse allowed; robots allows the page | Interface principles are free | ours | rule |
| S22 | [SAS Institute, C-406/10](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0406) | Court of Justice of the European Union, 2012 | 2026-12-25, part | Reuse allowed; robots allows the page | Formats, and building from obtained source | ours | rule |
| S23 | [GitButler licence](https://github.com/gitbutlerapp/gitbutler/blob/master/LICENSE.md) | GitButler, 2024 | 2026-12-25, full, api | FSL-1.1-MIT | No competing product; MIT after two years | ours | rule |
| S24 | [libgit2-sys manifest](https://github.com/rust-lang/git2-rs/blob/main/libgit2-sys/Cargo.toml) | git2-rs contributors, undated | 2026-12-25, part, api | MIT or Apache-2.0 | The licence it declares | ours | rule |
| S25 | [15 U.S.C. 1115](https://www.law.cornell.edu/uscode/text/15/1115) | United States Code, undated | 2026-12-25, part | Statute | Fair descriptive use | ours | rule |
| S26 | [GPL-2.0 FAQ](https://www.gnu.org/licenses/old-licenses/gpl-2.0-faq) | Free Software Foundation, undated | 2026-12-25, search result | Terms not read; site refused our reader | Separate programs, unconfirmed | ours | asserted |
| S27 | [Digital Law Online, chapter 2](https://digital-law-online.info/lpdi1.0/treatise27.html) | Lee A. Hollaar, 2002 | 2026-12-25, part | No redistribution; ideas only; robots allows the page | Clean rooms and unconscious copying | ours | asserted |
| S28 | [Originality requirements](https://softwarefreedom.org/resources/2007/originality-requirements.html) | Software Freedom Law Center, 2007-09-27 | 2026-12-25, part | CC BY-SA 3.0; ideas only; robots allows the page | Code dictated by function | ours | asserted |
| S29 | [Alpine's BusyBox package](https://github.com/alpinelinux/aports/blob/master/main/busybox/APKBUILD) | Alpine Linux, undated | 2026-12-25, part, api | No licence looked up; one fact | The package's licence | ours | rule |

## Left out

- **gnu.org, docs.github.com, sfconservancy.org:** our fetching tool refused
  them. GitHub's policies were read in its public documentation repository, the
  route our source list names.
- **law.resource.org:** its robots file shuts out Claude's crawler. One page, the
  Altai ruling, was read before we saw that; nothing from it is used.
