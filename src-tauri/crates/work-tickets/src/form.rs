//! `ontology-atlas-ticket/v1`: what a ticket's file says, read and written.

use std::path::Path;

use atlas_contract::Moment;
use confined_files::{FormatStanding, tag_standing};
use hardened_git::CommitId;

use crate::additions::{Addition, Checked, Close, GitFacts, WorkPlace};
use crate::agent_name;
use crate::follow::{ConceptUid, Mention, MentionedUid};
use crate::kept_text::{kept_line, moment_text};
use crate::page::{Bullet, Page};
use crate::scope::Scope;
use crate::ticket::{
    AskedIs, Check, DoneWhen, Finding, Landed, Left, LeftLine, LineId, MOST_SEEN_IN, Mends, Met,
    Said, Settled, SettledAs, SettledBy, Ticket, TicketNumber, WentOn, Widened, WrittenBy,
};

/// The places one ticket is begun with, or widened by at once.
pub const MOST_PLACES: usize = 40;
const FORMAT: &str = "ontology-atlas-ticket/v1";
pub const LONGEST_LINE: usize = 300;
pub const LONGEST_TITLE: usize = 80;
pub const LONGEST_HOW: usize = 120;
pub const LONGEST_LABEL: usize = 40;
/// A close answers each of them.
pub const MOST_POINTS: usize = 20;

/// What a file of a ticket turned out to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Found {
    Ticket(Box<Ticket>),
    /// A newer Atlas wrote it. Nothing here writes or deletes it.
    Newer,
    /// Not a ticket this build reads. It stays as it is.
    Damaged,
}

/// Why an addition does not fit the ticket it is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Unfit {
    /// It has so many points and another number was answered.
    Points(usize),
    /// It has so many points and one past them was named.
    NoSuchPoint(usize),
    NoSuchLine,
}

const fn word_of_writer(writer: WrittenBy) -> &'static str {
    match writer {
        WrittenBy::Agent => "agent",
        WrittenBy::Person => "person",
        WrittenBy::Start => "start",
    }
}

const fn word_of_words(words: AskedIs) -> &'static str {
    match words {
        AskedIs::TheirWords => "their_words",
        AskedIs::MySummary => "my_summary",
    }
}

const fn word_of_settler(settler: SettledBy) -> &'static str {
    match settler {
        SettledBy::Agent => "agent",
        SettledBy::Person => "person",
        SettledBy::AnotherComputer => "another computer",
    }
}

const fn mark_of(met: Met) -> char {
    match met {
        Met::Met => 'x',
        Met::NotMet => ' ',
        Met::NotChecked => '?',
    }
}

/// What a line of another agent than the ticket's begins with, after its time: `(by codex) the text`.
const BY: &str = "(by ";
/// It gave no name, and the ticket's agent has one.
const UNNAMED: &str = "another agent";

const CONCEPT_UIDS: &str = "concept_uids";
/// Two places and never a third: a build reads any other count as no line. What more a line is to say takes a key
/// of its own.
const MENDS: &str = "mends";
const SEEN_IN: &str = "seen_in";
const DONE_WHEN: &str = "Done when";
const WENT_ON: &str = "Went on";
/// Between the branch it went on in and the one it came from.
const BEFORE: &str = ", before ";
const LEFT_OUT: &str = "Left out";
const NOT_CHECKED: &str = "Not checked";
const NOT_NEEDED: &str = "not needed";
const OPEN_AGAIN: &str = "open again";

/// The one of `all` that is written as `word`.
fn read_word<T: Copy>(all: &[T], word_of: fn(T) -> &'static str, word: &str) -> Option<T> {
    all.iter().copied().find(|one| word_of(*one) == word)
}

/// What stands in a file named by `number`, and its text to change where it is a ticket.
pub(crate) fn read(number: TicketNumber, bytes: &[u8]) -> (Found, Option<Page>) {
    let Ok(text) = std::str::from_utf8(bytes) else {
        return (Found::Damaged, None);
    };
    let page = Page::read(text);
    let tag = page.as_ref().and_then(|page| page.value("format"));
    if tag.is_some_and(|tag| tag_standing(&tag, FORMAT) == FormatStanding::Newer) {
        return (Found::Newer, None);
    }
    match page.and_then(|page| Some((ticket_of(number, &page)?, page))) {
        Some((ticket, page)) => (Found::Ticket(Box::new(ticket)), Some(page)),
        None => (Found::Damaged, None),
    }
}

fn ticket_of(number: TicketNumber, page: &Page) -> Option<Ticket> {
    let is_ours =
        page.value("format")? == FORMAT && page.value("number")?.parse() == Ok(number.get());
    if !is_ours {
        return None;
    }
    let writers = [WrittenBy::Agent, WrittenBy::Person, WrittenBy::Start];
    let moment = |key: &str| Moment::parse(&page.value(key)?);
    // It is given to Git as an argument.
    let commit = |key: &str| Some(CommitId::new(&page.value(key)?)?.as_str().to_string());
    let scopes = |key: &str| {
        page.list(key)
            .iter()
            .filter_map(|it| Scope::of(it))
            .collect()
    };
    let texts = |heading: &str| page.bullets(heading).into_iter().map(|line| line.text);
    let landed = commit("landed").map(|commit| Landed {
        commit,
        at: moment("landed_at"),
    });
    let mut has_unread_place = false;
    let may_change = page.items("may_change").filter_map(|it| {
        let place = Scope::of(&it);
        has_unread_place |= place.is_none() && !it.trim().is_empty();
        place
    });
    let may_change = may_change.collect();
    let mut ticket = Ticket {
        number,
        id: page.value("id")?,
        // One a later Atlas knows is trusted no further than an agent.
        written_by: page
            .value("written_by")
            .and_then(|word| read_word(&writers, word_of_writer, &word))
            .unwrap_or(WrittenBy::Agent),
        written: moment("written").or_else(|| moment("began"))?,
        began: moment("began"),
        agent: page.value("agent"),
        branch: page.value("branch"),
        folder: page.value("folder").map(Into::into),
        start: commit("start"),
        base: commit("base"),
        commit: commit("commit"),
        landed,
        closed: moment("closed"),
        asked_is: page
            .value("asked_is")
            .and_then(|word| read_word(&[AskedIs::TheirWords], word_of_words, &word))
            .unwrap_or(AskedIs::MySummary),
        from: page
            .list("from")
            .iter()
            .filter_map(|it| LeftLine::parse(it))
            .collect(),
        mends: mends_of(page),
        may_change,
        has_unread_place,
        must_not_change: scopes("must_not_change"),
        concept_uids: Vec::new(),
        title: page.title(),
        asked: page.words("Asked"),
        must_not: texts("Must not").collect(),
        done_when: page.bullets(DONE_WHEN).iter().map(point_of).collect(),
        widened: texts("Widened").filter_map(|it| widened_of(&it)).collect(),
        went_on: texts(WENT_ON).filter_map(|it| went_on_of(&it)).collect(),
        found: texts("Found").map(|it| finding_of(&it)).collect(),
        did: texts("Did").map(|it| said_of(&it)).collect(),
        decided: texts("Decided").map(|it| said_of(&it)).collect(),
        left_out: texts(LEFT_OUT).filter_map(|it| left_of(&it)).collect(),
        not_checked: texts(NOT_CHECKED).filter_map(|it| left_of(&it)).collect(),
        settled: texts("Settled").filter_map(|it| settled_of(&it)).collect(),
    };
    let uids = page.list(CONCEPT_UIDS);
    let uids = uids.iter().filter_map(|it| MentionedUid::parse(it));
    ticket.concept_uids = uids.filter(|it| ticket.names(it)).collect();
    Some(ticket)
}

/// Anyone may have written it by hand, so it counts only where it is two places.
fn mends_of(page: &Page) -> Option<Mends> {
    let mut places = page.items(MENDS);
    let (Some(from), Some(to), None) = (places.next(), places.next(), places.next()) else {
        return None;
    };
    let seen_in = page.items(SEEN_IN).take(MOST_SEEN_IN);
    let seen_in = seen_in.filter_map(|it| TicketNumber::parse(&it));
    Some(Mends {
        from: Scope::of_line(&from)?,
        to: Scope::of_line(&to)?,
        seen_in: seen_in.collect(),
    })
}

/// The time a line begins with, and the rest of it.
fn dated(line: &str) -> Option<(Moment, &str)> {
    let (first, rest) = line.split_once(' ').unwrap_or((line, ""));
    Some((Moment::parse(first)?, rest.trim()))
}

/// Whether a text begins like the name of an agent, or like one that was marked as none.
fn is_like_a_name(text: &str) -> bool {
    text.trim_start_matches('\\').starts_with(BY)
}

/// The words of `by`. A text that itself begins like a name gets one `\` before it, which reading takes
/// away, so that no agent can sign a line with the name of another.
fn signed(by: Option<&str>, text: &str) -> String {
    let mark = if is_like_a_name(text) { "\\" } else { "" };
    match by {
        Some(by) => format!("{BY}{by}) {mark}{text}").trim_end().to_string(),
        None => format!("{mark}{text}"),
    }
}

/// Who signed a line, and its text.
fn said_of(line: &str) -> Said {
    let named = line.strip_prefix(BY).and_then(|it| it.split_once(')'));
    let (by, text) = match named {
        Some((by, text)) => (Some(by.trim().to_string()), text.trim_start()),
        None => (None, line),
    };
    let marked = text.strip_prefix('\\').filter(|_| is_like_a_name(text));
    Said {
        by,
        text: marked.unwrap_or(text).to_string(),
    }
}

/// A name as it can stand between the brackets.
fn name_in_line(name: &str) -> Option<String> {
    let name = kept_line(agent_name::of_client(name), LONGEST_LABEL).replace(['(', ')'], " ");
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    (!name.is_empty()).then_some(name)
}

/// The name `by` signs its lines with; none where the ticket is its own.
pub(crate) fn signature_of(ticket: &Ticket, by: Option<&str>) -> Option<String> {
    let own = ticket.agent.as_deref().and_then(name_in_line);
    let by = by.and_then(name_in_line);
    (by != own).then(|| by.unwrap_or_else(|| UNNAMED.to_string()))
}

fn point_of(line: &Bullet) -> DoneWhen {
    let boxed = |mark: &str| line.text.strip_prefix(mark);
    let (met, text) = [("[x]", Met::Met), ("[X]", Met::Met), ("[ ]", Met::NotMet)]
        .into_iter()
        .chain([("[?]", Met::NotChecked)])
        .find_map(|(mark, met)| Some((met, boxed(mark)?)))
        .unwrap_or((Met::NotChecked, &line.text));
    let checks = line.below.iter().filter_map(|below| {
        let (at, how) = dated(below.trim_start_matches(['-', '*', ' ']))?;
        let Said { by, text } = said_of(how);
        let how = (!text.is_empty()).then_some(text);
        Some(Check { at, by, how })
    });
    DoneWhen {
        text: text.trim().to_string(),
        met,
        checks: checks.collect(),
    }
}

fn widened_of(line: &str) -> Option<Widened> {
    let (at, rest) = dated(line)?;
    let Said { by, text } = said_of(rest);
    let mut rest = text.as_str();
    let mut may_change = Vec::new();
    // From the left: the reason is an agent's own text, and may name places too.
    let why = loop {
        let (_, opened) = rest.split_once('`')?;
        let (place, after) = opened.split_once('`')?;
        may_change.extend(Scope::of(place));
        if let Some(why) = after.strip_prefix(':') {
            break why;
        }
        rest = after;
    };
    Some(Widened {
        at,
        by,
        may_change,
        why: why.trim().to_string(),
    })
}

/// `2026-12-29T01:55:00Z "feat/b", before "feat/a"`: a branch may have any quote mark in its name.
fn went_on_of(line: &str) -> Option<WentOn> {
    let (at, rest) = dated(line)?;
    let mut names = serde_json::Deserializer::from_str(rest).into_iter::<String>();
    let branch = names.next()?.ok().filter(|name| !name.is_empty())?;
    let from = rest.get(names.byte_offset()..)?.strip_prefix(BEFORE);
    Some(WentOn {
        at,
        branch,
        from: from.and_then(|name| serde_json::from_str(name.trim()).ok()),
    })
}

fn finding_of(line: &str) -> Finding {
    let (at, text) = match dated(line) {
        Some((at, text)) => (Some(at), text),
        None => (None, line),
    };
    let Said { by, text } = said_of(text);
    Finding { at, by, text }
}

/// `L1 (fan speed; agent): no room at 320 px`.
fn left_of(line: &str) -> Option<Left> {
    let (id, rest) = line.split_once(' ')?;
    let (label, text) = rest.trim_start().strip_prefix('(')?.split_once(')')?;
    let (about, settler) = label.split_once(';').unwrap_or((label, ""));
    let settlers = [
        SettledBy::Agent,
        SettledBy::Person,
        SettledBy::AnotherComputer,
    ];
    let Said { by, text } = said_of(text.strip_prefix(':').unwrap_or(text).trim());
    Some(Left {
        line: LineId::parse(id)?,
        about: about.trim().to_string(),
        settled_by: read_word(&settlers, word_of_settler, settler.trim()),
        by,
        text,
    })
}

fn settled_of(line: &str) -> Option<Settled> {
    let (at, rest) = dated(line)?;
    let (id, how) = rest.split_once(':')?;
    let how = match how.trim() {
        NOT_NEEDED => SettledAs::NotNeeded,
        OPEN_AGAIN => SettledAs::OpenAgain,
        other => SettledAs::Ticket(TicketNumber::parse(other)?),
    };
    Some(Settled {
        at,
        line: LineId::parse(id)?,
        how,
    })
}

/// What a ticket is written from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewTicket {
    pub written_by: WrittenBy,
    pub asked: String,
    pub asked_is: AskedIs,
    /// The beginning of `asked` where there is none.
    pub title: Option<String>,
    pub plan: Plan,
    /// Who works on it already, and where.
    pub taker: Option<Taker>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Plan {
    pub may_change: Vec<Scope>,
    pub must_not_change: Vec<Scope>,
    pub must_not: Vec<String>,
    pub done_when: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Taker {
    pub agent: Option<String>,
    pub place: WorkPlace,
    /// Of work that went on without a ticket; with none it begins as the ticket does.
    pub began: Option<Moment>,
}

fn title_of(new: &NewTicket, asked: &str) -> String {
    let title = new.title.as_deref().map(|it| kept_line(it, LONGEST_TITLE));
    let title = title.filter(|title| !title.is_empty());
    title.unwrap_or_else(|| kept_line(asked, LONGEST_TITLE))
}

/// The text of a new ticket.
pub(crate) fn written(number: TicketNumber, id: &str, new: &NewTicket, now: Moment) -> Page {
    let asked = kept_line(&new.asked, LONGEST_LINE);
    let mut page = Page::new(&title_of(new, &asked));
    page.set("format", FORMAT);
    page.set("number", &number.get().to_string());
    page.set("id", id);
    page.set("written_by", word_of_writer(new.written_by));
    page.set("written", &moment_text(now));
    page.set("asked_is", word_of_words(new.asked_is));
    page.add_words("Asked", &asked);
    add_plan(&mut page, &new.plan);
    if let Some(taker) = &new.taker {
        take(&mut page, taker, now);
    }
    page
}

pub(crate) fn add_from(page: &mut Page, lines: &[LeftLine]) {
    let lines: Vec<String> = lines.iter().map(ToString::to_string).collect();
    page.add_to_list("from", &lines);
}

/// Of a page that says nothing of a line yet.
pub(crate) fn add_mends(page: &mut Page, mends: &Mends, uids: &[ConceptUid]) {
    let texts = [&mends.from, &mends.to].map(|place| place.text().to_string());
    page.add_to_list(MENDS, &texts);
    let seen_in = mends.seen_in.iter().take(MOST_SEEN_IN);
    let seen_in: Vec<String> = seen_in.map(ToString::to_string).collect();
    page.add_to_list(SEEN_IN, &seen_in);
    let uids = uids.iter().map(|concept| MentionedUid {
        concept: concept.clone(),
        mention: Mention::Mends,
    });
    let uids: Vec<String> = uids.map(|uid| uid.to_string()).collect();
    page.add_to_list(CONCEPT_UIDS, &uids);
}

/// Adds what the ticket does not say yet, and points only up to [`MOST_POINTS`]: its own come first.
pub(crate) fn add_plan(page: &mut Page, plan: &Plan) {
    let texts = |scopes: &[Scope]| -> Vec<String> {
        let places = scopes.iter().filter_map(|it| Scope::of(it.text()));
        places.map(|it| it.text().to_string()).collect()
    };
    page.add_to_list("may_change", &texts(&plan.may_change));
    page.add_to_list("must_not_change", &texts(&plan.must_not_change));
    let points = page
        .bullets(DONE_WHEN)
        .iter()
        .map(|it| point_of(it).text)
        .collect();
    let must_not = page
        .bullets("Must not")
        .into_iter()
        .map(|it| it.text)
        .collect();
    for (heading, standing, new, mark) in [
        ("Must not", must_not, &plan.must_not, ""),
        (DONE_WHEN, points, &plan.done_when, "[ ] "),
    ] {
        let mut standing: Vec<String> = standing;
        for text in new {
            if heading == DONE_WHEN && standing.len() >= MOST_POINTS {
                break;
            }
            let text = kept_line(text, LONGEST_LINE);
            if !text.is_empty() && !standing.contains(&text) {
                page.add(heading, &format!("- {mark}{text}"));
                standing.push(text);
            }
        }
    }
}

pub(crate) fn take(page: &mut Page, taker: &Taker, now: Moment) {
    page.set("began", &moment_text(taker.began.unwrap_or(now)));
    name_agent(page, taker);
    if let Some(start) = &taker.place.start {
        page.set("start", start);
    }
    stand_at(page, &taker.place);
}

/// The first agent to say its plan in a ticket that waits for one. The work goes on from where it began.
pub(crate) fn plan_as(page: &mut Page, by: &Taker, plan: &Plan, now: Moment) {
    name_agent(page, by);
    go_on_at(page, &by.place, now);
    add_plan(page, plan);
}

/// What the agent calls the work it planned, which may be another than the task began with: a person asks
/// on in the same terminal. Their first words stay, and later ones come behind them. A ticket that a person
/// wrote themselves keeps what it says.
pub(crate) fn ask_as(page: &mut Page, ticket: &Ticket, new: &NewTicket) {
    if ticket.written_by == WrittenBy::Person {
        return;
    }
    let asked = kept_line(&new.asked, LONGEST_LINE);
    page.set_title(&title_of(new, &asked));
    if new.asked_is == AskedIs::TheirWords && !ticket.asked.contains(&asked) {
        page.add_words("Asked", &asked);
    }
}

fn name_agent(page: &mut Page, by: &Taker) {
    if let Some(agent) = &by.agent {
        page.set(
            "agent",
            &kept_line(agent_name::of_client(agent), LONGEST_LABEL),
        );
    }
}

fn go_on_at(page: &mut Page, place: &WorkPlace, now: Moment) {
    let before = page.value("branch");
    let newer = place.branch.as_ref();
    if let Some(branch) = newer.filter(|it| before.as_ref() != Some(*it)) {
        let quoted = |name: &str| serde_json::Value::from(name).to_string();
        let from = before.map_or_default(|name| format!("{BEFORE}{}", quoted(&name)));
        let at = moment_text(now);
        page.add(WENT_ON, &format!("- {at} {}{from}", quoted(branch)));
    }
    stand_at(page, place);
}

fn stand_at(page: &mut Page, place: &WorkPlace) {
    page.set("folder", &place.folder.to_string_lossy());
    if page.value("branch") != place.branch {
        // They tell of the branch it stood on.
        for key in ["base", "commit", "landed", "landed_at"] {
            page.remove(key);
        }
    }
    match &place.branch {
        Some(branch) => page.set("branch", branch),
        None => page.remove("branch"),
    }
}

/// What counts of a line of `heading` when another is held against it: not its time, its number or who can
/// settle it, nor how it is spaced.
fn said_in(heading: &str, line: &str) -> String {
    let words = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
    match heading {
        "Found" | "Widened" => words(dated(line).map_or(line, |(_, rest)| rest)),
        LEFT_OUT | NOT_CHECKED => left_of(line).map_or_else(
            || words(line),
            |left| {
                let text = signed(left.by.as_deref(), &left.text);
                words(&format!("({}): {text}", left.about))
            },
        ),
        _ => words(line),
    }
}

/// Adds `line` unless the section says it already, as when an agent closes a second time. Whether it did.
fn add_new(page: &mut Page, heading: &str, line: &str) -> bool {
    let said = said_in(heading, line);
    let standing = page.bullets(heading);
    let is_new = !standing.iter().any(|it| said_in(heading, &it.text) == said);
    if is_new {
        page.add(heading, &format!("- {line}"));
    }
    is_new
}

pub(crate) fn add(
    page: &mut Page,
    ticket: &Ticket,
    addition: &Addition,
    by: Option<&str>,
    now: Moment,
) -> Result<(), Unfit> {
    let at = moment_text(now);
    let line = |text: &str| kept_line(text, LONGEST_LINE);
    match addition {
        Addition::Found(lines) => {
            for text in lines
                .iter()
                .map(|text| line(text))
                .filter(|it| !it.is_empty())
            {
                add_new(page, "Found", &format!("{at} {}", signed(by, &text)));
            }
        }
        Addition::Widen { may_change, why } => {
            let places = may_change.iter().map(|place| format!("`{}`", place.text()));
            let places = places.collect::<Vec<_>>().join(", ");
            let widened = signed(by, &format!("{places}: {}", line(why)));
            let widened = format!("{at} {widened}");
            // By the same words a concept may be another one now, so each time it is named stands.
            if may_change.iter().any(|it| matches!(it, Scope::Concept(_))) {
                page.add("Widened", &format!("- {widened}"));
            } else {
                add_new(page, "Widened", &widened);
            }
        }
        Addition::Check { point, checked } => {
            let points = ticket.done_when.len();
            let at = point.checked_sub(1).filter(|at| *at < points);
            let at = at.ok_or(Unfit::NoSuchPoint(points))?;
            // Looked at once more it holds for what stands now, so also the same words get a new time.
            mark_point(page, at, checked, true, by, now);
        }
        Addition::Place(place) => go_on_at(page, place, now),
        Addition::Git(facts) => add_git(page, facts),
        Addition::Close(close) => add_close(page, ticket, close, by, now)?,
        Addition::Settle { line, how } => {
            if !ticket.left().any(|left| left.line == *line) {
                return Err(Unfit::NoSuchLine);
            }
            let how = match how {
                SettledAs::Ticket(number) => number.to_string(),
                SettledAs::NotNeeded => NOT_NEEDED.to_string(),
                SettledAs::OpenAgain => OPEN_AGAIN.to_string(),
            };
            page.add("Settled", &format!("- {at} {line}: {how}"));
        }
        Addition::ConceptUids { uids, of } => {
            let new = ticket.uids_to_learn(uids, *of);
            let new: Vec<String> = new.iter().map(ToString::to_string).collect();
            page.add_to_list(CONCEPT_UIDS, &new);
        }
    }
    Ok(())
}

fn add_git(page: &mut Page, facts: &GitFacts) {
    if facts.commit.is_some() && facts.commit != page.value("commit") {
        // Main has the commit before, and not yet this one.
        page.remove("landed");
        page.remove("landed_at");
    }
    let is_written = |landed: &&Landed| {
        page.value("landed").as_ref() == Some(&landed.commit) && page.value("landed_at").is_some()
    };
    let landed = facts.landed.as_ref().filter(|it| !is_written(it));
    let landed_at = landed.and_then(|landed| landed.at).map(moment_text);
    for (key, value) in [
        ("base", facts.base.as_ref()),
        ("commit", facts.commit.as_ref()),
        ("landed", landed.map(|landed| &landed.commit)),
        ("landed_at", landed_at.as_ref()),
    ] {
        if let Some(value) = value {
            page.set(key, value);
        }
    }
}

/// Marks the point at `at`, and where `is_told` adds below it when and how that was seen.
fn mark_point(
    page: &mut Page,
    at: usize,
    checked: &Checked,
    is_told: bool,
    by: Option<&str>,
    now: Moment,
) {
    // Looked for anew: a line added below one point moves those behind it.
    let Some(bullet) = page.bullets(DONE_WHEN).into_iter().nth(at) else {
        return;
    };
    if point_of(&bullet).met != checked.met {
        page.set_box(&bullet, mark_of(checked.met));
    }
    if is_told {
        let how = signed(by, &how_kept(checked).unwrap_or_default());
        page.add_below(&bullet, format!("{} {how}", moment_text(now)).trim_end());
    }
}

fn how_kept(checked: &Checked) -> Option<String> {
    let how = kept_line(checked.how.as_deref()?, LONGEST_HOW);
    (!how.is_empty()).then_some(how)
}

fn add_close(
    page: &mut Page,
    ticket: &Ticket,
    close: &Close,
    by: Option<&str>,
    now: Moment,
) -> Result<(), Unfit> {
    // More of them only a person wrote, by hand.
    let points = ticket.done_when.len().min(MOST_POINTS);
    if close.done_when.len() != points {
        return Err(Unfit::Points(points));
    }
    page.set("closed", &moment_text(now));
    for (at, (point, checked)) in ticket.done_when.iter().zip(&close.done_when).enumerate() {
        let how = how_kept(checked);
        let last = point.last_check();
        let is_checked = checked.met != Met::NotChecked;
        let is_news = checked.met != point.met || last.is_none();
        let is_said = last.is_some_and(|last| {
            checked.met == point.met && last.by.as_deref() == by && last.how == how
        });
        let is_told = how.is_some() || (is_news && (is_checked || last.is_some()));
        if !is_said {
            mark_point(page, at, checked, is_told, by, now);
        }
    }
    for (heading, lines) in [("Did", &close.did), ("Decided", &close.decided)] {
        for text in lines.iter().map(|it| kept_line(it, LONGEST_LINE)) {
            if !text.is_empty() {
                add_new(page, heading, &signed(by, &text));
            }
        }
    }
    let used = ticket.left().map(|left| left.line);
    let used = used.chain(ticket.settled.iter().map(|one| one.line));
    let mut last = used.map(LineId::get).max().unwrap_or(0);
    for (heading, lines) in [
        (LEFT_OUT, &close.left_out),
        (NOT_CHECKED, &close.not_checked),
    ] {
        for left in lines {
            let Some(id) = last.checked_add(1).and_then(LineId::new) else {
                break;
            };
            let about = left.about.replace(['(', ')', ';'], " ");
            let mut label = kept_line(&about, LONGEST_LABEL);
            if let Some(settler) = left.settled_by {
                label = format!("{label}; {}", word_of_settler(settler));
            }
            let text = kept_line(&left.text, LONGEST_LINE);
            if add_new(
                page,
                heading,
                &format!("{id} ({label}): {}", signed(by, &text)),
            ) {
                last = id.get();
            }
        }
    }
    Ok(())
}

/// Whether `folder` is written as the one of the ticket.
pub(crate) fn is_folder_of(ticket: &Ticket, folder: &Path) -> bool {
    ticket.folder.as_deref() == Some(Path::new(&*folder.to_string_lossy()))
}
