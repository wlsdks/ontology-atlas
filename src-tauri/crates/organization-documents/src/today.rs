//! Today's answer (`docs/specs/2026-12-05-organization-today.md`, "Today, the tab"): what might
//! break, the open promises by day, what arrived since the person last looked, a few questions to
//! ask and of whom, drafts waiting and sources not yet read; on a day with nothing new and
//! nothing owed, the promises of the next days. Every standing answer, signal, step and risk is
//! computed once, by the functions that own it.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;

use crate::answer_certainty::{AnswerCertainty, Step, certainty_of};
use crate::deliverable_file::{DeliverableKind, read_deliverable};
use crate::folder_read::FolderRead;
use crate::folder_reading::{DocumentReference, Reading};
use crate::organization_chart::days_between;
use crate::overview::sources_unread;
use crate::risks::{Risk, risks_of};
use crate::shape::{Day, DocumentType};
use crate::source_text::composed_path;

/// At most this many questions are listed; the rest are counted.
pub const QUESTIONS_SHOWN: usize = 4;
/// At most this many new answers are listed; the rest are counted. Shown on the hand-test folder,
/// where a week of reading made every one of 169 answers new, six still read in one glance.
pub const NEW_SHOWN: usize = 6;
/// On a day with nothing new and nothing owed, the promises due within this many days from today
/// (today counting as zero) are listed.
pub const CALM_DAYS_AHEAD: i64 = 5;

/// A promise as the person's own, once they have said which seat is theirs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Mine {
    /// Their seat promised it.
    Give,
    /// It was promised to their seat.
    Receive,
}

/// An open promise: neither done nor dropped.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayPromise {
    pub commitment: DocumentReference,
    /// The standing promisers; two when accounts differ.
    pub from: Vec<DocumentReference>,
    pub to: Vec<DocumentReference>,
    /// The latest standing due day.
    pub due: Option<String>,
    pub state: Option<String>,
    /// Past its due day: by how many days.
    pub days_late: Option<i64>,
    /// Not yet due: in how many days, zero for today.
    pub days_until: Option<i64>,
    /// `give` when the person's seat promised it, else `receive` when it was promised to that
    /// seat; `None` when neither, or no seat is known.
    pub mine: Option<Mine>,
}

/// An answer that arrived on or after the day the person last looked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAnswer {
    pub document: DocumentReference,
    pub says: String,
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    /// The target's slug for a link.
    pub to: Option<String>,
    pub step: Step,
    /// The day its newest standing claim arrived in the folder (see [`arrived_on`]).
    pub arrived: String,
}

/// What arrived since the last look.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewSince {
    /// The day counted from: the last look, or on the first open the folder's first read day
    /// (`None` when the read log names no day, so everything is new).
    pub since: Option<String>,
    /// No last look was given: counted from the folder's first read.
    pub from_first_read: bool,
    /// At most [`NEW_SHOWN`], chosen as [`shown_new`] chooses them: answers whose accounts differ,
    /// then thin answers a risk rests on, then the latest arrivals; grouped by document, the
    /// documents in the order their first answer was chosen.
    pub answers: Vec<NewAnswer>,
    /// How many answers arrived, shown or not.
    pub total: usize,
    /// Every standing answer of the folder arrived in the window, as after a first read: nothing
    /// older stands to tell the new from, so none of them is news.
    pub every_answer_new: bool,
}

/// An open question with the seat that could answer it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayQuestion {
    pub document: DocumentReference,
    pub text: String,
    /// The seat its `(ask <slug>)` names.
    pub ask: Option<DocumentReference>,
    /// `ask` is the person's own seat.
    pub mine: bool,
    /// It sits on a document one of the risks is about.
    pub on_risk: bool,
}

/// How many open questions name one seat to ask.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SeatCount {
    pub seat: DocumentReference,
    pub count: usize,
    /// The seat is the person's own.
    pub mine: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToAsk {
    /// At most [`QUESTIONS_SHOWN`]: those on a document a risk is about first, in the risks'
    /// order and each document's question order, then the rest in the folder's order.
    pub questions: Vec<TodayQuestion>,
    /// Every open question of the folder, with or without a seat.
    pub total: usize,
    /// Most questions first, then by the seat's slug.
    pub by_seat: Vec<SeatCount>,
}

/// A deliverable the engineer has not yet made theirs: it has no `## Mine` section.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WaitingDraft {
    pub path: String,
    #[serde(rename = "type")]
    pub kind: Option<DeliverableKind>,
    pub title: Option<String>,
    pub written: Option<String>,
}

/// A day with nothing new and nothing past due.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalmDay {
    /// The open promises due from today to [`CALM_DAYS_AHEAD`] days on, in `promises`' order.
    pub next_days: Vec<TodayPromise>,
}

/// Today's answer for one folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationToday {
    pub today: String,
    /// The person's seat, when they gave one that is a role of the folder.
    pub seat: Option<DocumentReference>,
    /// In [`crate::risks`]' order.
    pub risks: Vec<Risk>,
    /// Past due first, then by due day, those with no day last, then by slug.
    pub promises: Vec<TodayPromise>,
    pub new: NewSince,
    pub to_ask: ToAsk,
    /// Newest `written` first, then by path, a file with no date last (the deliverables list's
    /// order).
    pub drafts_waiting: Vec<WaitingDraft>,
    /// In name order.
    pub sources_unread: Vec<String>,
    /// Set only on a day known to have no new answer and no promise past due.
    pub calm: Option<CalmDay>,
}

/// What Today shows for `folder` on `today`, for a person who last looked on `since` (`None` on
/// the first open) and whose seat is the role `seat` (`None` when they have not said, or when
/// it names no role of the folder). Linear in the folder's claims, its open questions and its
/// deliverables' bytes.
pub fn organization_today(
    folder: &FolderRead,
    today: &Day,
    since: Option<&str>,
    seat: Option<&str>,
) -> OrganizationToday {
    let reading = Reading::new(folder, today);
    let certainty = certainty_of(&reading, today);
    let seat = seat.filter(|seat| {
        reading
            .position(seat)
            .and_then(|at| folder.documents.get(at))
            .is_some_and(|read| read.judgement.kind == Some(DocumentType::Role))
    });
    let risks = risks_of(&reading, &certainty, today)
        .into_iter()
        .map(|risk| without_own_seat(risk, seat))
        .collect::<Vec<_>>();
    let promises = promises_of(&reading, today, seat);
    let new = new_since(&reading, &certainty, &risks, since, today);
    let owed = promises.iter().any(|promise| promise.days_late.is_some());
    // With no read log to go by, what arrived is not known, and a day that may not be calm is not
    // called so.
    let is_calm = new.total == 0 && !owed && folder.log_unreadable.is_none();
    let calm = is_calm.then(|| CalmDay {
        next_days: promises
            .iter()
            .filter(|promise| {
                promise
                    .days_until
                    .is_some_and(|days| days <= CALM_DAYS_AHEAD)
            })
            .cloned()
            .collect(),
    });
    OrganizationToday {
        today: today.to_string(),
        seat: seat.map(|seat| reading.reference(seat)),
        to_ask: to_ask(&reading, &risks, seat),
        risks,
        promises,
        new,
        drafts_waiting: drafts_waiting(folder),
        sources_unread: sources_unread(folder),
        calm,
    }
}

/// The open promises in [`Reading::open_commitments`]' order, each with how late or how soon and
/// whose it is.
fn promises_of(reading: &Reading<'_>, today: &Day, seat: Option<&str>) -> Vec<TodayPromise> {
    reading
        .open_commitments(today)
        .into_iter()
        .map(|commitment| {
            let late = commitment.due.map(|due| days_between(due, today));
            let mine = seat.and_then(|seat| {
                if commitment.promised_by.contains(&seat) {
                    Some(Mine::Give)
                } else if commitment.promised_to.contains(&seat) {
                    Some(Mine::Receive)
                } else {
                    None
                }
            });
            let references = |slugs: &[&str]| -> Vec<DocumentReference> {
                slugs.iter().map(|slug| reading.reference(slug)).collect()
            };
            TodayPromise {
                commitment: reading.reference(commitment.slug),
                from: references(&commitment.promised_by),
                to: references(&commitment.promised_to),
                due: commitment.due.map(str::to_string),
                state: commitment.state.map(str::to_string),
                days_late: late.filter(|_| commitment.past_due),
                days_until: late.filter(|late| *late <= 0).map(|late| -late),
                mine,
            }
        })
        .collect()
}

/// The day a claim arrived in the folder: the later of its own `when` and the first day the read
/// log names its source. `when` alone would miss old paper read this week (a manual dated last
/// year, read today, is new to the person); the log alone would miss a claim whose source no read
/// entry names. The later of the two is the earliest day the claim can have been in the folder.
/// A `when` after `today` (a mistyped year) is no day anything arrived on: the claim then arrives
/// on its source's logged day, and with none it is not new at all, so it cannot stay new until
/// its date comes round.
pub(crate) fn arrived_on<'a>(
    when: &'a str,
    logged: Option<&'a str>,
    today: &Day,
) -> Option<&'a str> {
    if when > today.as_str() {
        return logged;
    }
    Some(match logged {
        Some(logged) if logged > when => logged,
        _ => when,
    })
}

/// The standing answers that arrived on or after `since`, or, with no `since`, on or after the
/// first day the read log names (every answer when it names none), as [`shown_new`] lists them.
/// Each answer's arrival is the latest of its standing claims' [`arrived_on`].
fn new_since(
    reading: &Reading<'_>,
    certainty: &[AnswerCertainty],
    risks: &[Risk],
    since: Option<&str>,
    today: &Day,
) -> NewSince {
    let from_first_read = since.is_none();
    let since = since
        .map(str::to_string)
        .or_else(|| reading.folder.logged_on.values().min().cloned());
    let answers = arrivals(reading, certainty, since.as_deref(), today);
    NewSince {
        from_first_read,
        since,
        every_answer_new: !answers.is_empty() && answers.len() == certainty.len(),
        total: answers.len(),
        answers: shown_new(answers, risks),
    }
}

/// Every standing answer that arrived on or after `since` (every one with no `since`), latest
/// arrival first, then in the folder's order of answers.
fn arrivals(
    reading: &Reading<'_>,
    certainty: &[AnswerCertainty],
    since: Option<&str>,
    today: &Day,
) -> Vec<NewAnswer> {
    let folder = reading.folder;
    let mut arrived: BTreeMap<(&str, &str, &str), &str> = BTreeMap::new();
    for (at, read) in folder.documents.iter().enumerate() {
        for claim in reading.standing_claims(at) {
            let Some(day) = arrived_on(
                &claim.when,
                folder
                    .logged_on
                    .get(composed_path(&claim.source).as_ref())
                    .map(String::as_str),
                today,
            ) else {
                continue;
            };
            let latest = arrived
                .entry((
                    read.slug.as_str(),
                    claim.says.as_str(),
                    claim.answer.as_str(),
                ))
                .or_insert(day);
            if day > *latest {
                *latest = day;
            }
        }
    }
    let mut answers: Vec<NewAnswer> = certainty
        .iter()
        .filter_map(|answer| {
            let key = answer.to.as_deref().unwrap_or(&answer.answer);
            let day = *arrived.get(&(answer.slug.as_str(), answer.says.as_str(), key))?;
            if since.is_some_and(|since| day < since) {
                return None;
            }
            Some(NewAnswer {
                document: reading.reference(&answer.slug),
                says: answer.says.clone(),
                answer: answer.answer.clone(),
                to: answer.to.clone(),
                step: answer.step,
                arrived: day.to_string(),
            })
        })
        .collect();
    answers.sort_by(|left, right| right.arrived.cmp(&left.arrived));
    answers
}

/// At most [`NEW_SHOWN`] of `arrived` (latest arrival first): every answer whose accounts differ,
/// then the thin answers one of `risks` rests on, then the rest in arrival order, each kind in
/// arrival order; then grouped by document, the documents in the order their first answer was
/// chosen and each document's answers in the order they were chosen. One sort of `arrived`, and
/// one pass over the risks' reasons.
fn shown_new(arrived: Vec<NewAnswer>, risks: &[Risk]) -> Vec<NewAnswer> {
    let rested_on: HashSet<(&str, &str, &str)> = risks
        .iter()
        .flat_map(|risk| &risk.reasons)
        .filter_map(|reason| {
            let named = reason.to.as_deref().or(reason.answer.as_deref())?;
            Some((reason.slug.as_str(), reason.says.as_str(), named))
        })
        .collect();
    let rank = |answer: &NewAnswer| -> u8 {
        let named = answer.to.as_deref().unwrap_or(&answer.answer);
        match answer.step {
            Step::Differ => 0,
            Step::Thin
                if rested_on.contains(&(
                    answer.document.slug.as_str(),
                    answer.says.as_str(),
                    named,
                )) =>
            {
                1
            }
            _ => 2,
        }
    };
    let mut ranked: Vec<(u8, usize)> = arrived
        .iter()
        .enumerate()
        .map(|(at, answer)| (rank(answer), at))
        .collect();
    ranked.sort_unstable();
    ranked.truncate(NEW_SHOWN);
    let mut chosen: Vec<usize> = ranked.into_iter().map(|(_, at)| at).collect();
    let mut first_of: HashMap<&str, usize> = HashMap::new();
    for (order, at) in chosen.iter().enumerate() {
        if let Some(answer) = arrived.get(*at) {
            first_of
                .entry(answer.document.slug.as_str())
                .or_insert(order);
        }
    }
    let group = |at: &usize| {
        arrived
            .get(*at)
            .and_then(|answer| first_of.get(answer.document.slug.as_str()))
            .copied()
            .unwrap_or(usize::MAX)
    };
    // A stable sort: within a document, the order they were chosen in.
    chosen.sort_by_key(group);
    let mut slots: Vec<Option<NewAnswer>> = arrived.into_iter().map(Some).collect();
    chosen
        .into_iter()
        .filter_map(|at| slots.get_mut(at).and_then(Option::take))
        .collect()
}

/// `risk` with the person's own seat out of whom to ask, and marked as theirs when it was there:
/// nobody asks themselves.
fn without_own_seat(mut risk: Risk, seat: Option<&str>) -> Risk {
    if let Some(seat) = seat {
        let before = risk.ask.len();
        risk.ask.retain(|asked| asked.slug != seat);
        risk.mine = risk.ask.len() < before;
    }
    risk
}

/// The questions to ask: see [`ToAsk`] for the order. A question or count for the person's own
/// seat says so.
fn to_ask(reading: &Reading<'_>, risks: &[Risk], seat: Option<&str>) -> ToAsk {
    let folder = reading.folder;
    let mut on_risk: Vec<&str> = Vec::new();
    for risk in risks {
        for about in &risk.about {
            if !on_risk.contains(&about.slug.as_str()) {
                on_risk.push(about.slug.as_str());
            }
        }
    }
    let on_risk_set: HashSet<&str> = on_risk.iter().copied().collect();
    let question = |slug: &str, text: &str, ask: Option<&str>| TodayQuestion {
        document: reading.reference(slug),
        text: text.to_string(),
        ask: ask.map(|asked| reading.reference(asked)),
        mine: ask.is_some() && ask == seat,
        on_risk: on_risk_set.contains(slug),
    };
    let documents = || {
        folder
            .documents
            .iter()
            .filter(|read| read.judgement.kind.is_some())
    };
    let mut questions: Vec<TodayQuestion> = Vec::new();
    for slug in &on_risk {
        let Some(read) = folder.document(slug) else {
            continue;
        };
        for open in &read.document.open_questions {
            questions.push(question(&read.slug, &open.text, open.ask.as_deref()));
        }
    }
    for read in documents().filter(|read| !on_risk_set.contains(read.slug.as_str())) {
        for open in &read.document.open_questions {
            questions.push(question(&read.slug, &open.text, open.ask.as_deref()));
        }
    }
    let total = questions.len();
    questions.truncate(QUESTIONS_SHOWN);
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    for read in documents() {
        for seat in read
            .document
            .open_questions
            .iter()
            .filter_map(|open| open.ask.as_deref())
        {
            *counts.entry(seat).or_default() += 1;
        }
    }
    let mut by_seat: Vec<(&str, usize)> = counts.into_iter().collect();
    by_seat.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(right.0)));
    ToAsk {
        questions,
        total,
        by_seat: by_seat
            .into_iter()
            .map(|(asked, count)| SeatCount {
                seat: reading.reference(asked),
                count,
                mine: Some(asked) == seat,
            })
            .collect(),
    }
}

/// The deliverables known to have no `## Mine`, in the list's order. Each file is read, never judged
/// against the folder.
fn drafts_waiting(folder: &FolderRead) -> Vec<WaitingDraft> {
    let title_of = |slug: &str| {
        folder
            .document(slug)
            .and_then(|read| read.document.text("title"))
            .map(str::to_string)
    };
    let mut drafts: Vec<WaitingDraft> = folder
        .deliverable_files
        .iter()
        .filter_map(|file| {
            let read = read_deliverable(file, &title_of);
            (read.mine == Some(false)).then(|| WaitingDraft {
                path: file.path.clone(),
                kind: read.kind,
                title: read.title,
                written: read.written,
            })
        })
        .collect();
    drafts.sort_by(|left, right| {
        right
            .written
            .cmp(&left.written)
            .then_with(|| left.path.cmp(&right.path))
    });
    drafts
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::shape::day;
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-12-10";
    const SEAT: &str = "organization/roles/engineer";

    /// A commitment by the engineer's seat to itself, due on `due`, every claim said on
    /// 2026-11-01.
    fn commitment(due: &str) -> String {
        commitment_naming_its_receiver(due, 1)
    }

    /// [`commitment`] whose receiver is named by `times` claims, as when several sources say it.
    fn commitment_naming_its_receiver(due: &str, times: usize) -> String {
        let claim = |says: &str, key: &str, answer: &str| {
            format!(
                "  - says: {says}\n    {key}: \"{answer}\"\n    basis: said\n    by: {SEAT}\n    when: 2026-11-01\n    source: sources/notes.md\n    quote: \"a promise\"\n"
            )
        };
        format!(
            "---\ntype: commitment\ntitle: Due {due}\nsummary: S.\nclaims:\n{}{}{}{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
            claim("promised_by", "to", SEAT),
            claim("promised_to", "to", SEAT).repeat(times),
            claim("due", "value", due),
            claim("state", "value", "promised"),
        )
    }

    /// Today for a folder of the engineer's seat and one commitment due on each of `dues`.
    fn today_with(dues: &[&str], since: &str) -> OrganizationToday {
        let commitments = dues.iter().map(|due| commitment(due)).collect();
        today_of(commitments, since)
    }

    /// Today for a folder of the engineer's seat and `commitments`, each a document's text.
    fn today_of(commitments: Vec<String>, since: &str) -> OrganizationToday {
        let role = "---\ntype: role\ntitle: Engineer\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
        let mut documents = vec![(SEAT.to_string(), role.to_string())];
        for (position, text) in commitments.into_iter().enumerate() {
            documents.push((format!("organization/commitments/promise-{position}"), text));
        }
        let read = documents
            .into_iter()
            .map(|(slug, text)| {
                (
                    slug,
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        let folder = judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        organization_today(&folder, &day(TODAY), Some(since), Some(SEAT))
    }

    fn next_days(today: &OrganizationToday) -> Option<Vec<&str>> {
        today.calm.as_ref().map(|calm| {
            calm.next_days
                .iter()
                .filter_map(|promise| promise.due.as_deref())
                .collect()
        })
    }

    #[test]
    fn a_seat_several_sources_name_is_a_promises_party_once() {
        let today = today_of(
            vec![commitment_naming_its_receiver("2026-12-15", 2)],
            "2026-12-01",
        );
        let receivers: Vec<Vec<&str>> = today
            .promises
            .iter()
            .map(|promise| promise.to.iter().map(|seat| seat.slug.as_str()).collect())
            .collect();
        assert_eq!(receivers, vec![vec![SEAT]]);
    }

    #[test]
    fn every_answer_is_new_only_when_no_older_answer_stands() {
        let first_read = today_with(&["2026-12-15"], "2026-11-01");
        assert_eq!(
            (first_read.new.total, first_read.new.every_answer_new),
            (4, true)
        );
        let nothing_new = today_with(&["2026-12-15"], "2026-11-02");
        assert_eq!(
            (nothing_new.new.total, nothing_new.new.every_answer_new),
            (0, false)
        );
    }

    #[test]
    fn a_day_with_nothing_new_and_nothing_owed_lists_the_next_five_days_of_promises() {
        let calm = today_with(&["2026-12-10", "2026-12-15", "2026-12-16"], "2026-12-01");
        assert_eq!(next_days(&calm), Some(vec!["2026-12-10", "2026-12-15"]));
        let owed = today_with(&["2026-12-09", "2026-12-15"], "2026-12-01");
        assert_eq!(next_days(&owed), None);
        let something_new = today_with(&["2026-12-15"], "2026-11-01");
        assert!(!something_new.new.answers.is_empty());
        assert_eq!(next_days(&something_new), None);
    }

    /// An answer of document `document` that arrived on `arrived`, with `step`.
    fn arrived(document: &str, answer: &str, step: Step, arrived: &str) -> NewAnswer {
        NewAnswer {
            document: DocumentReference {
                slug: format!("organization/work/{document}"),
                title: document.to_string(),
            },
            says: "fact:note".to_string(),
            answer: answer.to_string(),
            to: None,
            step,
            arrived: arrived.to_string(),
        }
    }

    #[test]
    fn new_shows_six_differing_first_then_thin_a_risk_rests_on_then_the_latest_by_document() {
        // Latest arrival first, as `arrivals` answers them.
        let all = vec![
            arrived("a", "stated", Step::Stated, "2026-12-09"),
            arrived("b", "thin", Step::Thin, "2026-12-09"),
            arrived("c", "differs", Step::Differ, "2026-12-08"),
            arrived("a", "thin and rested on", Step::Thin, "2026-12-08"),
            arrived("d", "firm", Step::Firm, "2026-12-07"),
            arrived("c", "differs too", Step::Differ, "2026-12-07"),
            arrived("e", "older", Step::Stated, "2026-12-06"),
            arrived("b", "oldest", Step::Stated, "2026-12-05"),
        ];
        let risk = Risk {
            kind: crate::risks::RiskKind::ThinLoadBearing,
            about: Vec::new(),
            reasons: vec![crate::risks::RiskReason {
                slug: "organization/work/a".to_string(),
                says: "fact:note".to_string(),
                answer: Some("thin and rested on".to_string()),
                to: None,
                step: Some(Step::Thin),
            }],
            ask: Vec::new(),
            mine: false,
            linked_from: 0,
            days_late: None,
            days_until: None,
        };
        let answers = |shown: Vec<NewAnswer>| -> Vec<String> {
            shown.into_iter().map(|answer| answer.answer).collect()
        };
        let shown = answers(shown_new(all.clone(), std::slice::from_ref(&risk)));
        assert_eq!(
            shown,
            [
                "differs",
                "differs too",
                "thin and rested on",
                "stated",
                "thin",
                "firm"
            ]
        );
        // With no risk resting on it, the thin answer waits its turn among the latest.
        let without = answers(shown_new(all, &[]));
        assert_eq!(
            without,
            [
                "differs",
                "differs too",
                "stated",
                "thin and rested on",
                "thin",
                "firm"
            ]
        );
        assert!(shown_new(Vec::new(), &[]).is_empty());
    }

    #[test]
    fn an_answer_is_new_by_the_read_log_or_by_its_own_day_whichever_is_later() {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/today-folder");
        let folder = confined_files::VaultRoot::open(&path)
            .map_or_default(|root| crate::folder_read::read_folder(&root));
        let reading = Reading::new(&folder, &day(TODAY));
        let certainty = certainty_of(&reading, &day(TODAY));
        let all = arrivals(&reading, &certainty, Some("2026-12-01"), &day(TODAY));
        let arrived = |slug: &str, says: &str| {
            all.iter()
                .find(|answer| {
                    answer.document.slug == format!("organization/{slug}") && answer.says == says
                })
                .map(|answer| answer.arrived.as_str())
        };
        // Written on 2026-11-30, read on 2026-12-03: new by the read log.
        assert_eq!(arrived("work/intake", "done_by"), Some("2026-12-03"));
        // Said on 2026-12-09 in a file no read entry names: new by its own day.
        assert_eq!(arrived("work/intake", "needs"), Some("2026-12-09"));
        // Said on 2026-11-20, read on 2026-11-21.
        assert_eq!(arrived("commitments/ledger-access", "due"), None);
        assert_eq!(
            all.first().map(|answer| answer.arrived.as_str()),
            Some("2026-12-09")
        );
    }

    /// The page logs a Korean source under the name the folder lists, decomposed on macOS, while
    /// the claim cites it composed: the claim still arrives on the day the log read it.
    #[test]
    fn a_claim_arrives_on_its_read_day_when_the_log_names_its_source_in_another_unicode_form() {
        let cited = "sources/회의록.md";
        let listed = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd()
            .normalize(cited)
            .into_owned();
        assert_ne!(listed, cited);
        let text = commitment("2026-12-20").replace("sources/notes.md", cited);
        let role = "---\ntype: role\ntitle: Engineer\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
        let read = [
            (SEAT.to_string(), role.to_string()),
            ("organization/commitments/promise".to_string(), text),
        ]
        .into_iter()
        .map(|(slug, text)| {
            (
                slug,
                OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
            )
        })
        .collect();
        let mut folder = judge_folder(
            read,
            |paths| {
                paths
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        folder.logged_on = crate::read_log::read_log_days(&format!(
            "# Read log\n\n## [2026-12-03T09:00:00Z] read | 1 source | agent:x\n- {listed}\n"
        ));
        let reading = Reading::new(&folder, &day(TODAY));
        let certainty = certainty_of(&reading, &day(TODAY));
        let all = arrivals(&reading, &certainty, Some("2026-12-01"), &day(TODAY));
        assert!(!all.is_empty());
        assert!(
            all.iter().all(|answer| answer.arrived == "2026-12-03"),
            "{all:?}"
        );
    }

    #[test]
    fn a_claim_arrives_on_the_later_of_its_day_and_its_first_read() {
        assert_eq!(
            arrived_on("2026-06-01", Some("2026-12-03"), &day(TODAY)),
            Some("2026-12-03")
        );
        assert_eq!(
            arrived_on("2026-12-09", Some("2026-12-03"), &day(TODAY)),
            Some("2026-12-09")
        );
        assert_eq!(
            arrived_on("2026-12-09", None, &day(TODAY)),
            Some("2026-12-09")
        );
    }

    #[test]
    fn a_claim_dated_after_today_arrives_on_its_read_day_or_not_at_all() {
        assert_eq!(
            arrived_on("2062-12-01", Some("2026-12-03"), &day(TODAY)),
            Some("2026-12-03")
        );
        assert_eq!(arrived_on("2062-12-01", None, &day(TODAY)), None);
        assert_eq!(arrived_on(TODAY, None, &day(TODAY)), Some(TODAY));
    }
}
