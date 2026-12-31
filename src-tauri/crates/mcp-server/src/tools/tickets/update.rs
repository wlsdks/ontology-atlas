//! `update_ticket`: adds to a ticket, and says which files were changed past what it names.

use std::path::Path;
use std::time::Instant;

use folder_answers::evidence::FileMark;
use serde::Serialize;
use task_changes::{Asked, Kept, Limits, NotRead, Request, Worktree};
use work_tickets::{
    Addition, Check, Found, GitFacts, GitNow, Mention, Met, NotWritten, Scope, Ticket,
    TicketNumber, TicketStore, WorkPlace,
};

use super::asked::Update;
use super::concept_places::{ConceptPlaces, Own, Uids};
use super::{Standing, places, standing};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::{ErrorCode, ToolError};

const MOST_FILES_NAMED: usize = 40;

#[derive(Serialize)]
struct Answer {
    ticket: String,
    branch: Option<String>,
    /// What this call brought. A line that stood there already is not written again.
    added: Vec<&'static str>,
    closed: bool,
    /// The points as they stand now, so that an agent sees which one it marked and which are open.
    done_when: Vec<Condition>,
    /// Points said to be met without a word on how that was seen.
    met_without_how: Vec<String>,
    /// Files in no place of the scope that is known; `null` where Git did not answer.
    outside_scope: Option<Vec<String>>,
    /// Files changed in a place of `must_not_change` and in none added since; `null` where Git did not answer, or where none is
    /// found and a place is not known.
    in_must_not_change: Option<Vec<String>>,
    /// Concepts of the two lists whose files the vault does not tell.
    concepts_not_known: Vec<String>,
    /// Files past those two lists' first 40.
    files_not_named: usize,
}

#[derive(Serialize)]
struct Condition {
    point: usize,
    text: String,
    met: &'static str,
}

pub(super) fn call(
    context: &CallContext<'_>,
    arguments: &Arguments,
) -> Result<ToolOutput, ToolError> {
    let update = Update::read(arguments)?;
    let here = standing(context.config(), update.folder.as_deref())?;
    let mut more = Vec::new();
    let mut named_now = Vec::new();
    let mut added = Vec::new();
    if update.folder.is_some() {
        more.push(Addition::Place(here.place.clone()));
        added.push("folder");
    } else if let Some(place) = followed(&here, update.ticket) {
        more.push(Addition::Place(place));
        added.push("branch");
    }
    let brings_new_lines =
        !update.found.is_empty() || update.widen.is_some() || !update.checked.is_empty();
    if !update.found.is_empty() {
        more.push(Addition::Found(update.found));
        added.push("found");
    }
    if let Some(widen) = update.widen {
        named_now = places(
            &widen.may_change,
            "widen.may_change",
            &here.place.folder,
            context.config(),
        )?;
        more.push(Addition::Widen {
            may_change: named_now.clone(),
            why: widen.why,
        });
        added.push("widen");
    }
    if !update.checked.is_empty() {
        let checks = update.checked.into_iter();
        more.extend(checks.map(|(point, checked)| Addition::Check { point, checked }));
        added.push("checked");
    }
    if let Some(close) = update.close {
        more.push(Addition::Close(close));
        added.push("close");
    }
    let agent = Some(context.client_name());
    let written = here.store.add_as(update.ticket, agent.as_deref(), &more);
    let ticket = written.map_err(|why| match why {
        NotWritten::Full if !brings_new_lines => ToolError::new(
            ErrorCode::Full,
            "This ticket's file has reached the most that is read of one, and takes no more.",
        ),
        why => why.into(),
    })?;
    let ends = here.ends;
    answered(
        context,
        &here.afterwards(),
        ends,
        &ticket,
        added,
        &named_now,
    )
}

/// An agent may make its branch after its ticket.
fn followed(here: &Standing, number: TicketNumber) -> Option<WorkPlace> {
    let Ok(Found::Ticket(ticket)) = here.store.read(number) else {
        return None;
    };
    let folder = ticket.folder.as_deref()?;
    let stands_here = confined_files::is_same_folder(folder, &here.place.folder);
    if stands_here && here.place.branch == ticket.branch {
        return None;
    }
    let now = GitNow::of(&here.store).ok()?;
    here.store.moved_to(&now, &ticket)
}

fn answered(
    context: &CallContext<'_>,
    store: &TicketStore,
    ends: Instant,
    written: &Ticket,
    added: Vec<&'static str>,
    named_now: &[Scope],
) -> Result<ToolOutput, ToolError> {
    let changed = GitNow::of(store).ok().and_then(|now| {
        keep_newest_commit(store, &now, written);
        changed_files(store, &now, written, ends)
    });
    let top = written.folder.as_deref().unwrap_or_else(|| store.top());
    let mut ticket = written.clone();
    let own = Own {
        ticket: &mut ticket,
        uids: match written.widened.last() {
            Some(widened) if !named_now.is_empty() => Uids::Of {
                named: named_now,
                there: Mention::Widened(widened.at),
            },
            _ => Uids::Left,
        },
    };
    let scope_and_kept =
        |ticket: &Ticket| [ticket.scope(), ticket.must_not_change.clone()].concat();
    let map = ConceptPlaces::of(
        context,
        store,
        ends,
        Some(top),
        own,
        &mut [],
        scope_and_kept,
    );
    let ticket = &ticket;
    let scope = ticket.scope();
    let must_not = &ticket.must_not_change;
    let added_later = ticket.scope_added();
    let (mut outside, mut kept) = (None, None);
    if let Some(changed) = changed {
        let changed = with_concepts(changed, top, &map);
        outside = Some(
            changed
                .iter()
                .filter_map(|it| it.outside(&scope, &map))
                .collect(),
        );
        let found: Vec<String> = changed
            .iter()
            .filter(|it| !it.is_surely_in(&added_later, &map))
            .filter_map(|it| it.inside(must_not, &map))
            .collect();
        let is_known = !found.is_empty() || map.not_known(must_not).is_empty();
        kept = is_known.then_some(found);
    }
    let mut not_named = 0;
    let mut lists: [&mut Option<Vec<String>>; 2] = [&mut outside, &mut kept];
    for files in lists.iter_mut().filter_map(|list| list.as_mut()) {
        not_named += files.len().saturating_sub(MOST_FILES_NAMED);
        files.truncate(MOST_FILES_NAMED);
    }
    let has_no_how = |check: Option<&Check>| check.is_none_or(|it| it.how.is_none());
    let met = ticket.done_when.iter().filter(|it| it.met == Met::Met);
    let met_without_how = met.filter(|it| has_no_how(it.last_check()));
    ToolOutput::json(&Answer {
        ticket: ticket.number.to_string(),
        branch: ticket.branch.clone(),
        added,
        closed: ticket.closed.is_some(),
        done_when: points_now(ticket),
        met_without_how: met_without_how.map(|it| it.text.clone()).collect(),
        outside_scope: outside,
        in_must_not_change: kept,
        concepts_not_known: map.not_known(scope.iter().chain(must_not)),
        files_not_named: not_named,
    })
}

fn points_now(ticket: &Ticket) -> Vec<Condition> {
    let points = ticket.done_when.iter().enumerate();
    let points = points.map(|(at, point)| Condition {
        point: at + 1,
        text: point.text.clone(),
        met: match point.met {
            Met::Met => "met",
            // A ticket is written with an empty box: nothing was said of it yet.
            Met::NotMet if point.last_check().is_none() => "open",
            Met::NotMet => "not_met",
            Met::NotChecked => "not_checked",
        },
    });
    points.collect()
}

/// The commit is settled with main later, also after the branch is gone.
fn keep_newest_commit(store: &TicketStore, now: &GitNow, ticket: &Ticket) {
    let Ok(Some(commit)) = now.newest_made(ticket) else {
        return;
    };
    let facts = GitFacts {
        commit: Some(commit),
        ..GitFacts::default()
    };
    // What was asked is written already. The app looks again.
    let _not_kept = store.add(ticket.number, &[Addition::Git(facts)]);
}

/// Every file the work changed since the ticket began, committed or not, under each name it had.
fn changed_files(
    store: &TicketStore,
    now: &GitNow,
    ticket: &Ticket,
    ends: Instant,
) -> Option<Vec<Vec<String>>> {
    let left = ends.saturating_duration_since(Instant::now());
    if left.is_zero() {
        return None;
    }
    let worktree = Worktree {
        folder: ticket.folder.clone()?,
        began_at: ticket.start.clone(),
        counted_from: None,
    };
    let asked = [Asked {
        task: ticket.number.to_string(),
        worktree: Ok(worktree),
    }];
    let request = Request {
        environment: std::env::vars_os().collect(),
        shared: store.shared(),
        main_line: now.main_line(),
        tasks: &asked,
        // Only names are asked for, so no new file is opened to count its lines.
        holds_secret: &|_| true,
        limits: Limits {
            each_run: left,
            whole_question: left,
            ..Limits::default()
        },
    };
    let read = task_changes::read(&request, &mut Kept::default());
    let (_, changes) = read.tasks.into_iter().next()?;
    let changes = match changes {
        Ok(changes) => changes,
        // It takes no commit that was made in the same folder for a start, and the ticket knows its own.
        Err(NotRead::NoStart) => {
            let names = now.changed_beside_main(ticket).ok()??;
            return Some(names.into_iter().map(|name| vec![name]).collect());
        }
        Err(_) => return None,
    };
    let names = changes
        .files
        .iter()
        .map(|file| file.names().map(str::to_string).collect());
    let mut names: Vec<Vec<String>> = names.collect();
    if let Ok(Some(since)) = now.changed_since_start(ticket) {
        names.retain(|names| names.iter().any(|name| since.contains(name)));
    }
    Some(names)
}

/// A changed file under each name it had, with the concepts each name touches.
struct Changed {
    names: Vec<(String, Vec<FileMark>)>,
}

fn with_concepts(files: Vec<Vec<String>>, top: &Path, map: &ConceptPlaces) -> Vec<Changed> {
    let whole = |name: &String| top.join(name).to_string_lossy().into_owned();
    let asked: Vec<String> = files.iter().flatten().map(whole).collect();
    let mut marks = map.touched_by(&asked).into_iter();
    let mut marked = |name: String| (name, marks.next().unwrap_or_default());
    files
        .into_iter()
        .map(|names| Changed {
            names: names.into_iter().map(&mut marked).collect(),
        })
        .collect()
}

impl Changed {
    /// The name it has now, when a name of it lies in none of `scopes`. A new file near a concept's code
    /// counts as the concept's.
    fn outside(&self, scopes: &[Scope], map: &ConceptPlaces) -> Option<String> {
        let is_inside = self
            .names
            .iter()
            .all(|(name, marks)| lies_in(scopes, name, marks, map, true));
        (!is_inside).then(|| self.name_now()).flatten()
    }

    /// Whether each name of it lies in one of `scopes`; a file that only lies near a concept's does not.
    fn is_surely_in(&self, scopes: &[Scope], map: &ConceptPlaces) -> bool {
        self.names
            .iter()
            .all(|(name, marks)| lies_in(scopes, name, marks, map, false))
    }

    fn inside(&self, scopes: &[Scope], map: &ConceptPlaces) -> Option<String> {
        let is_inside = self
            .names
            .iter()
            .any(|(name, marks)| lies_in(scopes, name, marks, map, false));
        is_inside.then(|| self.name_now()).flatten()
    }

    fn name_now(&self) -> Option<String> {
        self.names.first().map(|(name, _)| name.clone())
    }
}

fn lies_in(
    scopes: &[Scope],
    name: &str,
    marks: &[FileMark],
    map: &ConceptPlaces,
    near_counts: bool,
) -> bool {
    scopes.iter().any(|scope| match scope {
        Scope::LostConcept(_) => false,
        Scope::Path(_) => scope.covers(name),
        Scope::Concept(slug) => map.holds(slug, marks, near_counts),
    })
}
