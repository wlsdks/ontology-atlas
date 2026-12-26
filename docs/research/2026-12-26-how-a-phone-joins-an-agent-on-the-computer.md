---
title: How a phone joins an agent on the computer, and what a paid phone app could hold
doc_type: research
status: draft
area: agents
date: 2026-12-26
---

# How a phone joins an agent on the computer, and what a paid phone app could hold

**Question.** How do desktop tools for agents let a person's phone join, and which way fits an app that has no server
of its own? Second: may a paid phone app turn what is on a person's phone into an ontology, and who pays for its model?

**Decided since.** On 2026-12-26 the owner decided that the phone runs no AI and that the product is no personal
assistant. So the parts below on what a model costs, on models that run on a phone and on personal assistants are
background only, and the recommendation for part 2 is no plan.

**Checked since.** A checker opened the links on the same day. What did not hold is mended here; the mended text has not been
checked again. A claim marked *unverified* rests on a page we did not open.

**Answer.** The products we read use a relay, a private network or the same Wi-Fi, and those with an app in a store
send notices through a server that holds the maker's push key or through Expo's. The one way we found that reaches an iPhone
without a maker's server or a second notification app is a page the desktop app serves to the phone over the
person's own private network, put on the home screen, with web push sent by the computer itself. It needs no key and no
account of ours; it does need Tailscale or the like. A paid app over personal data is possible, but as far as we could check, not from
Apple's pages, iOS keeps messages and calls shut; the maker may not route requests through a person's Claude plan; and four products near
this idea closed or announced their end within sixteen months.

Marks: **[maker]** the maker says it, **[code]** seen in source, **[user]** a user's report we did not reproduce,
**[ours]** our inference. We ran none of these products. Nothing here was tried on a phone.

# Part 1. The phone as a window on Moru

## 1. How others do it

| | Way to the computer | Who can read what passes | Notices | Computer asleep or app closed |
|---|---|---|---|---|
| Orca, beta (S2) | same network or Tailscale; or Orca Relay, which needs an account | the relay code only splices frames (S3); the phone encrypts with NaCl box (S6) | a gateway of the maker holds the Apple key (S3); title and text reach it, Apple and Google (S4, S5) | offline; messages queue on the phone |
| Claude Code Remote Control (S15) | through Anthropic's API; no port is opened | Anthropic: encrypted in transit, and the transcript is stored there | from Claude's own app, when a long-running task finishes or Claude needs a decision, once switched on in `/config` | offline; comes back when awake |
| iTerm2 Buddy (S17) | a relay at Cloudflare, or one's own | the relay sees addresses, times, sizes and a made-up room name | a second, separate server with the Apple key; it is handed title and body (S18) | not on the pages read |
| Paseo (S19, S20) | direct, own VPN, or a relay | the relay sees addresses, times and sizes | through Expo's service, outside the encryption; previews can be switched off, and the computer strips them | not on the pages read |
| Happy (S21, S22) | a sync server, or one's own | stored encrypted; metadata is not | a push server of the project takes title and body and passes Expo tokens on to Expo (S22); the privacy page says notices go through Expo and the maker never sees their content (S21) | not checked |

Omnara, which the brief named, now describes itself as a platform for managed agents (S23), so we left it out.

**Orca in detail.** The code and its phone parts are MIT; one audio package is MIT from another owner (S1).

- *Pairing.* A code or QR from the desktop, valid for ten minutes. The phone then gets a token of its own, which holds
  until it is revoked on the desktop (S2).
- *What the phone can do.* Nearly all: read files, type in terminals, answer permissions, commit, merge, start work.
  The guide says a pairing is no read-only or per-repository limit (S2). For Atlas that is a warning, not a model [ours].
- *Who runs the relay.* The maker. The source is public, its deployment is private (S3). A relay one can run oneself has been
  asked for since May 2026 (S12).
- *Complaints.* 78 issues have "mobile" and "relay" in the title (S82). The most discussed was pairing that failed under one error
  name for many causes, a computer clock a minute wrong among them; since 1.4.313 Orca names the cause (S11). Others: a company network that blocks the relay's shared
  addresses (S10); connections in mainland China (S7); a connection that drops in the background, which is meant (S8);
  over Tailscale on iOS the whole tunnel stalled while another paired computer was off, fixed in Tailscale 1.106.3 (S8).
- *Answering from the lock screen* is asked for and was tried by a user: about half a second with the app running, 5 s from a
  watch with the phone locked (S9) [user].

**What Remote Control leaves open.** It is the thing to beat: it works today, pushes, and lets one approve (S15). It needs a
claude.ai plan, keeps the transcript at Anthropic, and shows Claude Code only. Several agents in one list, with their
place on the map and no copy elsewhere, would be Atlas's difference [ours].

## 2. Can a phone be woken without a server of the maker?

| Way | Maker's server? | Who sees what | Limits |
|---|---|---|---|
| **Web push, sent by the computer** | **no.** Apple asks for no developer membership (S24, S25); Chrome for no account (S26) | Apple or Google: that this sender wrote to this phone, when, and the length. Not the text (S27) | iPhone: only a page on the home screen, allowed after a press (S24). The page must come over HTTPS (S28). One open bug: accepted by Apple, never shown (S29) [user] |
| Native push | yes: somebody must hold the app's key | the server and Apple or Google; text only if one sends it | the usual way; best delivery |
| A foreign wake-up service (ntfy) | theirs, not ours | a self-hosted ntfy sends only a message number and a hash of the topic; the phone fetches the text (S31) | the person installs a second app |
| Held connection on Android | no | nobody | a lasting notification, which the person can hide (S32, S34) |
| UnifiedPush | no | the chosen distributor | Android and Linux; a second app (S33) |
| Local push on iPhone | no | nobody | Home Assistant's works only in Wi-Fi networks named beforehand (S34) |
| iCloud: the Mac writes, Apple wakes the phone | no | Apple | macOS only; developers report late or missing notices. *Unverified, not opened* (S46) |

So the sentence in our idea file, that a push needs a sender with our key, holds for a native app and not for a page.

## 3. Reaching the computer from outside

| Way | The person sets up | What leaks | Cost | How often it fails |
|---|---|---|---|---|
| **Own private network (Tailscale)** | an account there, the app on both devices, HTTPS switched on | the computer's name goes into a public certificate log (S36); Tailscale knows the devices [ours] | free for up to 6 people, non-commercial use only; then 8 dollars per person and month (S38) | falls back to a relay when no direct way is found; the maker claims well over 90% direct (S40) |
| Peer to peer (iroh) | nothing | the meeting point sees addresses [ours]; content is encrypted (S42) | public relays are free but for tests only (S42) | the maker says 9 of 10 networks allow a direct way (S42); a study of another system measured 70% ± 7.1 for the punching step (S41). So a relay is needed in any case |
| Relay that sees only ciphertext | scan a code | addresses, times, sizes (S17, S19) | small: Cloudflare's paid plan costs at least 5 dollars a month, and the parts a relay needs, Durable Objects, also run on the free plan with limits; an idle connection is free of time charges only when its object is eligible to hibernate (S48) | one more thing that breaks, as Orca's issues show |
| Same Wi-Fi only | nothing | anyone on that Wi-Fi, if the page is plain HTTP [ours] | none | always, outside the home |
| iCloud or another store | be signed in | Apple | none | slow; not for Linux [ours] |

iOS and Android allow one VPN at a time, so a person with a company VPN on the phone cannot use Tailscale beside it (S39).

## 4. A page or a Tauri app

| | Page from the desktop app | Tauri 2 on the phone |
|---|---|---|
| First useful version | soonest: the screen parts exist, no store | later: signing, two stores, a second release line [ours] |
| Notices | web push, as above | the official plugin's page speaks of local notices only (S43); remote push comes from community plugins, *unverified, not opened* (S45), and needs a server |
| Background | none, except the notice | native code in Swift or Kotlin (S44); how iOS suspends it was not checked |
| Store review | none | apps that only wrap a page are refused under Apple's rule on minimum function. *Unverified, not opened* (S49) |
| Cannot | widgets, health data, contacts, answer buttons on an iPhone notice [ours, not checked] | reach the computer by itself: the way of section 3 is needed all the same |

A page over plain HTTP on the home Wi-Fi, which our idea file proposes as the trial, gets no notices, since web push asks
for a secure origin (S28), and would send permissions in the clear [ours]. Tailscale Serve gives HTTPS to a page that listens on the
computer only, and tells it who asks (S37).

## 5. Decisions of today that would make this hard

Read in the repository on 2026-12-26.

- **Who holds an open question.** For terminal talks, Rust does: a random id per question, and a right to answer that is used up
  once (`terminal-host/src/talk/desk.rs`, `agent-talk/src/said.rs`). For the chat panel the page does, only while the panel is
  mounted (`src/shared/lib/agent-chat/chat-waits.ts`). A phone could not see those.
- **Who may act.** The Moru draft knows a person at the window and an agent. A phone is a third caller. If its answer is
  recorded as "the person", a lost phone cannot be told apart later.
- **Message form.** Positions without a name for the engine's run, or without a version, break a phone that slept for a day.
  Orca blocks old phones and asks for updates (S2). The [protocol research](2026-12-26-what-a-conversation-protocol-should-hold.md)
  has the rest.
- **Places as points on the screen.** What a question is about must be named by concept or file.

## 6. Recommendation [ours]

**Smallest first version.** One page: what waits, the whole text of each question, *Allow once* and *Deny*, and "last heard at". No
terminal, no files, no new task. A question whose text does not fit whole offers no *Allow once*.

**Way.** The app listens on the computer itself only; the person's own Tailscale carries it; the page goes on the home
screen; the computer sends web push whose text is only "An agent waits". Off until switched on, with a line in the list of what
leaves. Pairing by a code shown in Atlas, on top of Tailscale's own check.

**Later, only if used:** a store app with a ciphertext relay and a push server of ours, as Layer 2 and perhaps paid. iTerm2's
design is the best written example, with two separate servers and a six-digit check (S17). Its code is GPL: ideas only.

**Three things to keep true from now on**

1. Every open question lives in Rust with a lasting id, its whole text, its choices and the one answer that counted. No page is
   its only holder.
2. Every window is a named device with its own key and its own small rights, cut off in one press; each answer records which
   device gave it.
3. State leaves Rust as a snapshot and numbered changes with a version; a notice carries an id and never the text.

# Part 2. A paid app that makes an ontology of the phone

## A. What may be read

| | iPhone | Android |
|---|---|---|
| Contacts | yes; the person may pick single ones, and the notes field needs Apple's leave (S50) | yes, but from Android 17 broad access only where the picker is not enough, with a declaration; due 27 January 2027. "Personal assistants" is a listed use (S54) |
| Calendar, reminders | yes, two permissions (S51) | calendar yes (S51) |
| Photos, health | with permission [ours, known, not checked] | health needs a declaration, *search result* (S56); limits on photos were not checked |
| Text messages, calls | no way for an app. *Unverified, not opened; Apple's pages are closed to us* (S52) | only as default handler or by exception, and **social graph profiling is named as forbidden** (S53) |
| Other apps' notices | no [ours, not checked] | yes, after a grant in Settings (S55); store limits not found |
| Mail, notes | not from Apple's apps; by the mail account or by sharing [ours, not checked] | by a connected account [ours] |
| KakaoTalk, WhatsApp | only what the person exports, chat by chat. *Search result* (S57); for KakaoTalk *unverified, not opened* (S58) | the same; notices show new messages only |

So on an iPhone the app can know who, when and where, and, if S52 holds, not what was said. Promises live in messages, which come in by the share
sheet, an export or a photo of the screen [ours].

## B. Who pays for the model (background only)

- **The person's Claude plan: not through us.** "Anthropic does not permit third-party developers to offer Claude.ai login into their own
  applications" (S16). The same sentence also forbids routing requests through plan credentials on behalf of users (S16).
- **What stays open.** A person may sign in to the unmodified Claude Code with their own plan (S16). A product that preinstalls or runs Claude Code
  must agree to the Commercial Terms, leave the program and every sign-in method in it unchanged, and not pay for, resell or stand between
  the person and the use; each person signs in with their own credential and is billed directly (S16).
- **The person's ChatGPT plan: perhaps.** Since 29 September 2026 Plus and Pro users can let an app spend their allowance; the
  guide is written for open-source and locally run apps, and paid products are sent to a form (S59). OpenAI's own pages are
  closed to us, so a person reads the terms.
- **Own API key:** allowed (S16); few people outside the trade have one [ours].
- **The maker's key** needs the maker's server, so an account or a store receipt and Layer 2 [ours].
- **On the phone.** Apple's model has about 3 billion parameters (S65) and 4,096 tokens for question and answer together (S63);
  Korean takes about one token per character. *Unverified, not opened* (S64). Gemini Nano: about 4,000 tokens, few devices, no work in the
  background except embeddings (S66, S67). Enough for one message or one event at a time [ours]. **We found no measured
  quality for finding people, promises and relations in Korean** by such models. That needs our own trial.
- **Cost.** With 3 million tokens in and 0.3 million out per active person and month, our assumption: Claude Haiku 5.5 about
  0.45 dollars if every prompt stays within 100,000 tokens, about 2.25 above that; Gemini 2.5 Flash-Lite about 0.42; Claude Sonnet 5.6 about 9
  (prices S61, S62; arithmetic ours).

**The join helps here** [ours]: a phone paired with a computer could send what the person picked to that computer, where the person's own
Claude Code does the reading under their own plan. No server and no model cost of ours. It works only with the computer
awake and within the conditions above (S16), and a person should read the terms before we build on it.

## C. Selling it

- **Account of ours:** not needed for one store. Happy writes a random id onto the purchase, and the person's other phones with
  the same store account find it (S21). To unlock the desktop app too, the pairing could carry the proof [ours].
- **What the stores take:** Apple 30% in the first year (26% in the EU, Japan and Brazil), 15% after, and 15% from the start for
  small makers (S68, not Apple's page). Google 15% on subscriptions; in some countries 10% plus 5% for billing (S69). Korea's own
  rates: not found.
- **Rules:** Apple wants the person told and asked before personal data goes to somebody else's AI (S70). GDPR: a private
  person is exempt, the maker who gives them the means is not (S71). Korea's PIPA: who handles personal data for work is bound and
  needs a ground such as consent (S72, old text; the version in force since 11 September 2026 was not readable to us).
  Contacts are other people's data; a server of ours would make us answer for them [ours].

## D. Who sells it, and who closed (background only)

| | State | Price, reception |
|---|---|---|
| Mem, notes with memory | closes 15 January 2027 (S73) | no reason given |
| Ollie, private assistant for families | closed 6 November 2026, weeks after a funding notice (S74) | its founder named Muse and could not keep up |
| Dot, companion with memory | closed October 2025 (S75) | 24,500 iOS downloads by one count, more by the maker's |
| Rewind and Limitless | bought by Meta; recording off since 19 December 2025; Korea and the EU cut off at once (S76) | |
| Mesh, once Clay: people and relations | sold | free to 1,000 contacts, then 10 to 20 dollars a month (S77, the maker's page) |
| Dex, Monica | sold | 12 to 20 and about 9 dollars (S77, a rival's page) |
| Kin, advisor whose core intelligence runs locally | sold | over 60,000 installs says the maker (S78); where memory is kept is not said there; price not found |
| Samsung's engine in the Galaxy S25 | shipped 2025 | **a knowledge graph on the phone, inside the system** (S81); reception not found |
| Meta Muse; OpenAI dots | since September 2026 | Muse 5.2 million people a day (S79); dots began in ChatGPT's Pro and Business Premium plans, in eligible markets (S80) |

A general assistant with memory now stands against Meta, OpenAI and the phone makers. What lived on sells one narrow thing, people and
relations [ours; a count of what we found, not a survey].

## Recommendation for part 2 [ours, written before the owner's decision above]

Do not start a second product now. Build the page of part 1 as the joint; keep one file format and one pairing, so that a
personal ontology can be a second folder on the same desktop app. Then test the paid idea with one narrow promise: shared
messages, contacts and calendar become people and promises, read by the person's own computer. If ten people do not send
something from the phone on most days for two weeks, a subscription will not hold. A separate app comes after that, not before.

## Not found, and what would settle it

- Web push from a Mac to an iPhone over Tailscale, end to end: one day's trial, then a week of counting lost notices.
- Whether an iPhone notice from a page can carry answer buttons: the same trial.
- Apple's own words on push, CloudKit, review and fees: a person reads them; `apple.com` is closed to our agents.
- OpenAI's terms for spending a plan in a paid app: a person reads them.
- Korean extraction on a phone: 100 own messages, marked by hand, against two on-device models.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Orca licence](https://github.com/stablyai/orca/blob/main/LICENSE) | Lovecast Inc., 2026 | 2026-12-26, part, api | MIT; `mobile/packages/expo-two-way-audio` MIT, Cantab Research | The licence covers the phone app | ours | rule |
| S2 | [Orca, mobile companion guide](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/mobile.mdx) | Orca maintainers, 2026-12-24 | 2026-12-26, full, api | MIT | Pairing, ways, rights, revoking, limits | ours | asserted |
| S3 | [Orca, cloud readme](https://github.com/stablyai/orca/blob/main/cloud/README.md) | Orca maintainers, undated | 2026-12-26, part, api | MIT | Relay splices; push gateway holds the Apple key; private deployment | ours | asserted |
| S4 | [Orca, notifications guide](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/notifications.mdx) | Orca maintainers, undated | 2026-12-26, full, api | MIT | No mode without content; text reaches gateway, Apple and Google | ours | asserted |
| S5 | [Orca, push message](https://github.com/stablyai/orca/blob/main/cloud/apps/push/src/delivery/push-delivery-message.ts) | Orca maintainers, undated | 2026-12-26, full, api | MIT | Title and body are plain fields | ours | asserted |
| S6 | [Orca, phone encryption](https://github.com/stablyai/orca/blob/main/mobile/src/transport/encryption/e2ee.ts) | Orca maintainers, undated | 2026-12-26, full, api | MIT | NaCl box between phone and desktop | ours | asserted |
| S7 | [Orca issue 81522](https://github.com/stablyai/orca/issues/81522) | Orca maintainers, 2026-12-25 | 2026-12-26, full, api | GitHub terms; ideas only | Collected connection reports, unconfirmed by them | ours | asserted |
| S8 | [Orca issue 13354](https://github.com/stablyai/orca/issues/13354) | users and maintainers, 2026-08-09 | 2026-12-26, part, api | GitHub terms; ideas only | Drop in background is meant; Tailscale stall and its fix | ours | asserted |
| S9 | [Orca issue 42627](https://github.com/stablyai/orca/issues/42627) | a user, 2026-11-15 | 2026-12-26, full, api | GitHub terms; ideas only | Timed answers from lock screen and watch | ours | measured |
| S10 | [Orca issue 71098](https://github.com/stablyai/orca/issues/71098) | a user, 2026-12-16 | 2026-12-26, full, api | GitHub terms; ideas only | Company network blocks shared relay addresses | ours | asserted |
| S11 | [Orca issue 11714](https://github.com/stablyai/orca/issues/11714) | users and maintainers, 2026-07-31 | 2026-12-26, part, api | GitHub terms; ideas only | One error name for many causes, clock among them; named since 1.4.313, closed 2026-12-23 | ours | asserted |
| S12 | [Orca issue 2471](https://github.com/stablyai/orca/issues/2471) | users, 2026-05-21 | 2026-12-26, part, api | GitHub terms; ideas only | Wish for one's own relay, open | ours | asserted |
| S15 | [Claude Code, Remote Control](https://code.claude.com/docs/en/remote-control) | Anthropic, undated | 2026-12-26, part | Anthropic terms; ideas only | Way, storage, notices, limits | ours | rule |
| S16 | [Claude Code, legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) | Anthropic, undated | 2026-12-26, full | Anthropic terms; ideas only | No Claude login and no routing through plan credentials in others' apps; conditions for running Claude Code in a product; own key and unmodified Claude Code stay open | quoted | rule |
| S17 | [iTerm2 companion relay](https://iterm2.com/companion-relay-design.html) | iTerm2 project, undated | 2026-12-26, part | GPL-2.0 project; ideas only | Untrusted relay, six-digit check, what it sees | ours | asserted |
| S18 | [iTerm2 push relay](https://github.com/gnachman/iTerm2/blob/master/docs/companion-push-relay.md) | iTerm2 project, undated | 2026-12-26, full, api | GPL-2.0; ideas only | A separate server with the Apple key gets title and body | ours | asserted |
| S19 | [Paseo, relay encryption](https://github.com/getpaseo/paseo/blob/main/public-docs/security/relay-encryption.md) | Paseo, undated | 2026-12-26, full, api | Apache-2.0 | What a relay sees and does not | ours | asserted |
| S20 | [Paseo, security](https://github.com/getpaseo/paseo/blob/main/public-docs/security/index.md) | Paseo, undated | 2026-12-26, full, api | Apache-2.0 | Push goes past the relay; previews can be stripped | ours | asserted |
| S21 | [Happy, privacy](https://github.com/slopus/happy/blob/main/PRIVACY.md) | Happy, 2026-12-04 | 2026-12-26, full, api | MIT | Encrypted store, open metadata, notices through Expo, subscription id on the purchase | ours | asserted |
| S22 | [Happy, push server](https://github.com/slopus/happy/blob/main/packages/happy-push-server/README.md) | Happy, undated | 2026-12-26, part, api | MIT | Push server takes title and body, delivers itself or forwards to Expo | ours | asserted |
| S23 | [Omnara repository](https://github.com/omnara-ai/omnara) | Omnara, 2026-12-23 | 2026-12-26, part, api | Apache-2.0 | Its description today | ours | asserted |
| S24 | [Web push on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) | WebKit, 2023-02-16 | 2026-12-26, part | no licence seen; ideas only | Home screen, a press, no developer membership | ours | rule |
| S25 | [Declarative web push](https://webkit.org/blog/16535/meet-declarative-web-push/) | WebKit, 2025-03-27 | 2026-12-26, part | no licence seen; ideas only | Second reading: no developer membership | ours | rule |
| S26 | [Web push in Chrome](https://developer.chrome.com/blog/web-push-interop-wins) | Chrome team, undated | 2026-12-26, part | CC BY 4.0 usual there, not checked | No account needed when the sender signs | ours | rule |
| S27 | [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291.html) | IETF, 2017 | 2026-12-26, part | IETF Trust | Text hidden from the push service; time, length and parties not | ours | rule |
| S28 | [Push API](https://www.w3.org/TR/push-api/) | W3C, 2026-11-21 | 2026-12-26, part | W3C document licence | Secure pages only | ours | rule |
| S29 | [WebKit bug 319865](https://bugs.webkit.org/show_bug.cgi?id=319865) | a user, 2026-07-20 | 2026-12-26, part | no licence seen; ideas only | Accepted by Apple, never shown; open | ours | asserted |
| S31 | [ntfy, configuration](https://docs.ntfy.sh/config/) | ntfy, undated | 2026-12-26, part | Apache-2.0 project | Wake-up with number and hash only | ours | asserted |
| S32 | [ntfy, phone](https://docs.ntfy.sh/subscribe/phone/) | ntfy, undated | 2026-12-26, part | Apache-2.0 project | Held connection shows a lasting notification, which can be switched off | ours | asserted |
| S33 | [UnifiedPush distributors](https://unifiedpush.org/users/distributors/) | UnifiedPush, undated | 2026-12-26, part | no licence seen; ideas only | A second app; Android and Linux listed | ours | asserted |
| S34 | [Home Assistant, local push](https://companion.home-assistant.io/docs/notifications/notification-local/) | Home Assistant, undated | 2026-12-26, part | no licence seen; ideas only | iPhone only on named Wi-Fi; Android lasting notification, which can be hidden | ours | asserted |
| S36 | [Tailscale HTTPS](https://tailscale.com/kb/1153/enabling-https) | Tailscale, undated | 2026-12-26, part | no licence seen; ideas only | Machine names in a public log | ours | rule |
| S37 | [Tailscale Serve](https://tailscale.com/kb/1312/serve) | Tailscale, undated | 2026-12-26, part | no licence seen; ideas only | HTTPS to a local page, with who asks | ours | rule |
| S38 | [Tailscale pricing](https://tailscale.com/pricing) | Tailscale, undated | 2026-12-26, part | no licence seen; ideas only | Free plan and first paid plan | ours | rule |
| S39 | [Tailscale beside other VPNs](https://tailscale.com/docs/reference/faq/other-vpns) | Tailscale, undated | 2026-12-26, part | no licence seen; ideas only | One VPN at a time on phones | ours | asserted |
| S40 | [Tailscale on NAT](https://tailscale.com/blog/nat-traversal-improvements-pt-1) | Tailscale, 2025-10-15 | 2026-12-26, part | no licence seen; ideas only | Own figure for direct connections | ours | asserted |
| S41 | [Measurement of NAT traversal](https://arxiv.org/abs/2510.27500) | authors at arXiv, 2025-10 | 2026-12-26, part | CC BY 4.0 | 70% ± 7.1 over 4.4 million attempts | ours | measured |
| S42 | [iroh relays](https://docs.iroh.computer/concepts/relays) | n0, undated | 2026-12-26, part | no licence seen; ideas only | Public relays for tests; 9 of 10 direct | ours | asserted |
| S43 | [Tauri notification plugin](https://v2.tauri.app/plugin/notification/) | Tauri, undated | 2026-12-26, part | MIT or Apache-2.0 project | Local notices; remote push not mentioned | ours | asserted |
| S44 | [Tauri mobile plugins](https://v2.tauri.app/develop/plugins/develop-mobile/) | Tauri, 2026-12-08 | 2026-12-26, part | MIT or Apache-2.0 project | Swift and Kotlin parts | ours | asserted |
| S45 | [tauri-plugin-notifications](https://github.com/Choochmeque/tauri-plugin-notifications) | its author, undated | 2026-12-26, search result | not checked | Remote push by a community plugin; not opened, unverified | ours | asserted |
| S46 | [CloudKit subscription reports](https://developer.apple.com/forums/thread/816350) | users, undated | 2026-12-26, search result | person-only site | Late or missing notices; not opened, unverified | ours | asserted |
| S48 | [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) | Cloudflare, undated | 2026-12-26, part | no licence seen; ideas only | Free plan with limits; 5 dollar minimum when paid; no time charge when idle and eligible to hibernate | ours | rule |
| S49 | [Store review of wrapped pages](https://takazudo-zudo-tauri.pages.dev/pj/zudo-tauri/docs/mobile/app-store-review-4-2) | a developer, 2026-04 | 2026-12-26, search result | no licence seen; ideas only | Refusals for minimum function; not opened, unverified | ours | asserted |
| S50 | [Expo contacts](https://docs.expo.dev/versions/latest/sdk/contacts/) | Expo, undated | 2026-12-26, part | MIT project | Limited access; notes field needs leave | ours | asserted |
| S51 | [Expo calendar](https://docs.expo.dev/versions/latest/sdk/calendar/) | Expo, undated | 2026-12-26, part | MIT project | Permissions for calendar and reminders | ours | asserted |
| S52 | [Apple forum on messages](https://developer.apple.com/forums/thread/848299) | Apple staff and users, undated | 2026-12-26, search result | person-only site | No way to read messages or calls; not opened, unverified | ours | asserted |
| S53 | [Google Play, SMS and call log](https://support.google.com/googleplay/android-developer/answer/10208820?hl=en) | Google, undated | 2026-12-26, part | Google terms; ideas only | Default handlers only; social graph profiling forbidden | ours | rule |
| S54 | [Google Play, contacts](https://support.google.com/googleplay/android-developer/answer/16935362?hl=en) | Google, 2026-04-15 | 2026-12-26, part | Google terms; ideas only | Picker first, declaration, dates | ours | rule |
| S55 | [Android notification listener](https://developer.android.com/reference/android/service/notification/NotificationListenerService) | Google, undated | 2026-12-26, part | CC BY 4.0 usual there, not checked | An app may read others' notices once allowed | ours | rule |
| S56 | [Google Play, Health Connect](https://support.google.com/googleplay/android-developer/answer/12991134) | Google, undated | 2026-12-26, search result | Google terms; ideas only | Declarations for health, unconfirmed | ours | rule |
| S57 | [WhatsApp, export a chat](https://whatsapp.com/faq/en/android/23756533) | WhatsApp, undated | 2026-12-26, search result | not checked | Export per chat, unconfirmed | ours | asserted |
| S58 | [KakaoTalk export reader](https://pypi.org/project/kakaotalk-msg-preprocessor/0.11) | its author, undated | 2026-12-26, search result | not checked | KakaoTalk exports text files; not opened, unverified | ours | asserted |
| S59 | [ChatGPT plan use in other apps](https://workos.com/blog/sign-in-with-chatgpt-plan-usage-scope) | WorkOS, 2026 | 2026-12-26, part | no licence seen; ideas only | Date, who can, for which apps | ours | asserted |
| S61 | [Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing) | Anthropic, undated | 2026-12-26, part | Anthropic terms; ideas only | Prices of Haiku 5.5, by length of the prompt, and Sonnet 5.6 | ours | rule |
| S62 | [Gemini API pricing](https://aistudio.google.com/docs/pricing) | Google, undated | 2026-12-26, part | Google terms; ideas only | Price of 2.5 Flash-Lite | ours | rule |
| S63 | [Apple's on-device context](https://infoq.com/news/2026/03/apple-foundation-models-context) | InfoQ, 2026-03-23 | 2026-12-26, part | no licence seen; ideas only | 4,096 tokens | ours | asserted |
| S64 | [Apple note TN3193](https://developer.apple.com/documentation/technotes/tn3193-managing-the-on-device-foundation-model-s-context-window) | Apple, undated | 2026-12-26, search result | person-only site | Korean tokens per character; not opened, unverified | ours | rule |
| S65 | [Apple foundation models report](https://arxiv.org/abs/2507.13575) | Apple, 2025-07 | 2026-12-26, part | CC BY 4.0 | About 3 billion parameters | ours | asserted |
| S66 | [ML Kit prompt API](https://developers.google.com/ml-kit/genai/prompt/android/get-started) | Google, undated | 2026-12-26, part | Google terms; ideas only | About 4,000 tokens | ours | rule |
| S67 | [ML Kit GenAI](https://developers.google.com/ml-kit/genai) | Google, undated | 2026-12-26, part | Google terms; ideas only | Devices; no background work | ours | rule |
| S68 | [App store fees](https://www.revenuecat.com/blog/engineering/app-store-fees) | RevenueCat, 2026-01-27 | 2026-12-26, part | no licence seen; ideas only | Apple's shares | ours | asserted |
| S69 | [Google Play service fees](https://support.google.com/googleplay/android-developer/answer/112622?hl=en) | Google, undated | 2026-12-26, part | Google terms; ideas only | Google's shares | ours | rule |
| S70 | [Apple's rule on others' AI](https://techcrunch.com/2025/11/13/apples-new-app-review-guidelines-clamp-down-on-apps-sharing-personal-data-with-third-party-ai) | TechCrunch, 2025-11-13 | 2026-12-26, part | no licence seen; ideas only | Tell and ask before sharing | ours | asserted |
| S71 | [GDPR recital 18](https://gdpr-info.eu/recitals/no-18/) | European Union, 2016 | 2026-12-26, full | law | Private use exempt, provider not | ours | rule |
| S72 | [PIPA, older text](https://ko.wikisource.org/wiki/%EA%B0%9C%EC%9D%B8%EC%A0%95%EB%B3%B4_%EB%B3%B4%ED%98%B8%EB%B2%95) | Republic of Korea, 2017-04-18 | 2026-12-26, part | law | Who is bound; consent as a ground | ours | rule |
| S73 | [Mem is shutting down](https://get.mem.ai/blog/mem-is-shutting-down) | Mem, 2026-11-16 | 2026-12-26, part | no licence seen; ideas only | Dates; no reason | ours | asserted |
| S74 | [Ollie is shutting down](https://techcrunch.com/2026/10/30/ollie-a-privacy-focused-ai-assistant-is-shutting-down/) | TechCrunch, 2026-10-30 | 2026-12-26, part | no licence seen; ideas only | Date and the founder's reason | ours | asserted |
| S75 | [Dot is shutting down](https://techcrunch.com/2025/09/05/personalized-ai-companion-app-dot-is-shutting-down) | TechCrunch, 2025-09-05 | 2026-12-26, part | no licence seen; ideas only | Date and downloads | ours | asserted |
| S76 | [Limitless and Rewind](https://9to5mac.com/2025/12/05/rewind-limitless-meta-acquisition/) | 9to5Mac, 2025-12-05 | 2026-12-26, part | no licence seen; ideas only | Dates and countries | ours | asserted |
| S77 | [Personal CRMs compared](https://me.sh/compare/best-personal-crm) | Mesh, 2026-12 | 2026-12-26, part | no licence seen; ideas only | Prices, written by a seller | ours | asserted |
| S78 | [Kin](https://mykin.ai/llms.txt) | Kin, undated | 2026-12-26, part | no licence seen; ideas only | Installs; core intelligence runs locally | ours | asserted |
| S79 | [Muse Charm](https://www.deeplearning.ai/the-batch/muse-charm-gives-agents-a-friendly-face/) | The Batch, 2026-12-11 | 2026-12-26, part | no licence seen; ideas only | Muse's daily users | ours | asserted |
| S80 | [OpenAI launches dots](https://techcrunch.com/2026/09/29/openai-launches-dots-its-bubbly-agentic-avatar/) | TechCrunch, 2026-09-29 | 2026-12-26, part | no licence seen; ideas only | Launch, plans, eligible markets | ours | asserted |
| S81 | [Samsung's personal data engine](https://www.oxfordsemantic.tech/blog/samsung-launches-galaxy-s25-series-with-new-ai-features-built-on-technology-from-oxford-semantic-technologies) | Oxford Semantic Technologies, 2025-01-23 | 2026-12-26, part | no licence seen; ideas only | A knowledge graph on the phone | ours | asserted |
| S82 | [Orca issues, search](https://api.github.com/search/issues?q=repo:stablyai/orca+is:issue+mobile+relay+in:title) | Many users, 2026-12-26 | 2026-12-26, part, api | GitHub terms; counts only | Our count: total_count of the linked query on 2026-12-26, sorted by comments for the most discussed | ours | measured |
