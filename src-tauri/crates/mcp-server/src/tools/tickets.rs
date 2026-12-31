//! `start_ticket` and `update_ticket`: what an agent writes down about its work, in the Git folder all
//! worktrees of the repository share. No file of the project or the vault changes, so nobody is asked and
//! there is no receipt, audit line or undo. A ticket that cannot be written never stops the work.

mod asked;
mod concept_places;
mod start;
mod update;

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use work_tickets::{Found, NEWEST, NotWritten, Scope, Ticket, TicketStore, WorkPlace};

use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::{ErrorCode, ToolError};
use crate::runtime::Config;

/// No longer does an agent wait for its ticket. What Git or the vault has not said by then is not known.
const LONGEST_CALL: Duration = Duration::from_secs(5);
/// Of it, the most Git is asked before the ticket is written.
const BEFORE_THE_WRITE: Duration = Duration::from_millis(2500);
const HOW_TO_NAME: &str = "Give one place an item: a concept slug of the map, as `capabilities/cart`, or a path from the top of the repository, as `src/cart.js`, a folder with `/` at its end.";
const GOES_ON: &str = "Nothing was written; go on with the work.";

/// The result of ticket tool `name`, or `None` when this build does not handle it.
pub fn call(
    context: &CallContext<'_>,
    name: &str,
    arguments: &Arguments,
) -> Option<Result<ToolOutput, ToolError>> {
    match name {
        "start_ticket" => Some(start::call(context, arguments)),
        "update_ticket" => Some(update::call(context, arguments)),
        _ => None,
    }
}

/// `error` with what an agent does about it: a ticket is never worth stopping for.
pub fn told_to_go_on(error: ToolError) -> ToolError {
    error.ending_in(GOES_ON)
}

pub fn refuse_in_read_only_mode(context: &CallContext<'_>, name: &str) -> Result<(), ToolError> {
    if context.config().modes.read_only {
        return Err(ToolError::new(
            ErrorCode::ReadOnly,
            format!("{name} writes a ticket, and this server runs read-only (OATLAS_READ_ONLY)."),
        ));
    }
    Ok(())
}

impl From<NotWritten> for ToolError {
    fn from(why: NotWritten) -> Self {
        let code = match why {
            NotWritten::NoRepository => ErrorCode::NoRepository,
            NotWritten::NotThisRepository => ErrorCode::NotThisRepository,
            NotWritten::NoSuchTicket => ErrorCode::NoSuchTicket,
            NotWritten::NoSuchLine
            | NotWritten::NotItsPoints(_)
            | NotWritten::NoSuchPoint(_)
            | NotWritten::TooManyPoints
            | NotWritten::NotTaken => ErrorCode::InvalidArguments,
            NotWritten::Newer => ErrorCode::WrittenByNewer,
            NotWritten::Damaged => ErrorCode::Damaged,
            NotWritten::Busy => ErrorCode::Busy,
            NotWritten::Full => ErrorCode::Full,
            NotWritten::Io(_) => ErrorCode::NotWritten,
        };
        let words = match &why {
            NotWritten::NoRepository => {
                "This server stands for no Git repository, and a ticket stands on its branch."
                    .into()
            }
            NotWritten::NotThisRepository => {
                "Git lists that folder as no worktree of the repository this server stands for."
                    .into()
            }
            NotWritten::NoSuchTicket => "This repository has no such ticket.".into(),
            NotWritten::NotItsPoints(points) => format!(
                "close.done_when must have {points} entries, one for each point of the ticket in its order."
            ),
            NotWritten::NoSuchPoint(points) => format!(
                "checked names a point the ticket does not have: it has {points}, and the first is 1."
            ),
            NotWritten::NotTaken => {
                "No agent has taken this ticket yet: call start_ticket with take, may_change and done_when."
                    .into()
            }
            NotWritten::Newer => {
                "A newer Atlas wrote this ticket, and this one may not change it.".into()
            }
            NotWritten::Damaged => {
                "This ticket's file cannot be read as a ticket and was left as it is.".into()
            }
            NotWritten::Busy => "Another program is writing a ticket.".into(),
            NotWritten::Full => {
                "This ticket has no room left for what was found, checked or widened; a close alone still fits."
                    .into()
            },
            NotWritten::NoSuchLine | NotWritten::TooManyPoints | NotWritten::Io(_) => {
                format!("The ticket was not saved: {why}.")
            }
        };
        Self::new(code, words)
    }
}

/// The tickets of the repository, and the worktree of it the call is about.
struct Standing {
    /// Asks Git no longer than [`BEFORE_THE_WRITE`].
    store: TicketStore,
    place: WorkPlace,
    ends: Instant,
}

impl Standing {
    /// The store for what is looked up once the ticket is written.
    fn afterwards(self) -> TicketStore {
        self.store.until(self.ends)
    }
}

/// By the folder the call names, else by the one the server was started in, else by the repository it was
/// pointed at. A named folder never leads to a repository the server does not already stand for.
fn standing(config: &Config, named: Option<&Path>) -> Result<Standing, ToolError> {
    let began = Instant::now();
    let repository = config
        .has_default_scan_root()
        .then_some(config.repo_root.as_path());
    let mut refused = NotWritten::NoRepository;
    for known in std::iter::once(config.start_folder.as_path()).chain(repository) {
        let found = TicketStore::of_until(known, began + BEFORE_THE_WRITE).and_then(|store| {
            let place = store.place_of(named.unwrap_or(known))?;
            Ok(Standing {
                store,
                place,
                ends: began + LONGEST_CALL,
            })
        });
        match found {
            Ok(standing) => return Ok(standing),
            Err(NotWritten::NoRepository) => {}
            Err(error) => refused = error,
        }
    }
    Err(refused.into())
}

/// The tickets looked through for others at the same places, the newest first.
fn newest(store: &TicketStore) -> Result<Vec<Ticket>, ToolError> {
    let found = store.newest(NEWEST).map_err(NotWritten::from)?;
    let tickets = found.into_iter().filter_map(|(_, found)| match found {
        Found::Ticket(ticket) => Some(*ticket),
        Found::Newer | Found::Damaged => None,
    });
    Ok(tickets.collect())
}

/// The places an agent named, also where it wrote the whole path of one in its worktree.
fn places(
    texts: &[String],
    field: &str,
    top: &Path,
    config: &Config,
) -> Result<Vec<Scope>, ToolError> {
    let read = texts.iter().map(|text| {
        let below = below_top(text.trim(), top);
        let scope = Scope::of(below.as_deref().unwrap_or(text)).ok_or_else(|| {
            ToolError::invalid(format!(
                "{field}: \"{text}\" names no place of this repository. {HOW_TO_NAME}"
            ))
        })?;
        if is_words(&scope, top, &config.vault_root) {
            return Err(ToolError::invalid(format!(
                "{field}: \"{text}\" is words and leads to nothing here. {HOW_TO_NAME} Where you do not know the files yet, name the folder; `update_ticket` widens it later."
            )));
        }
        Ok(scope)
    });
    read.collect()
}

/// Whether `scope` has white space and is still no place: no concept of the vault, nothing that is there and
/// nothing new in a folder that is.
fn is_words(scope: &Scope, top: &Path, vault: &Path) -> bool {
    let is_there = |path: PathBuf| confined_files::real_path(&path).is_ok();
    if !scope.text().contains(char::is_whitespace) {
        return false;
    }
    let place = match scope {
        Scope::Concept(slug) | Scope::LostConcept(slug) => {
            return !is_there(vault.join(format!("{slug}.md")));
        }
        Scope::Path(place) => place.trim_end_matches('/'),
    };
    if is_there(top.join(place)) {
        return false;
    }
    let Some((folder, _)) = place.split_once('/') else {
        return true;
    };
    // `src/ and test/`, `src/cart, src/order`
    let is_a_list = place.contains(", ") || place.split('/').any(|part| part.trim() != part);
    // `src/cart.js and its tests`
    let begins_with_a_file = confined_files::ProbeFolder::open(top).is_ok_and(|top| {
        let mut ends = place.match_indices(char::is_whitespace);
        ends.any(|(at, _)| place.get(..at).is_some_and(|first| top.has_file(first)))
    });
    is_a_list || begins_with_a_file || !is_there(top.join(folder))
}

/// The path from `top` of a whole path below it, however the way there is spelled.
fn below_top(text: &str, top: &Path) -> Option<String> {
    let whole = Path::new(text);
    if !whole.is_absolute() {
        return None;
    }
    let real = confined_files::where_it_leads(whole)?;
    let below = real.strip_prefix(top).ok()?.to_str()?;
    let is_folder = text.ends_with(['/', '\\']) || below.is_empty();
    Some(format!("{below}{}", if is_folder { "/" } else { "" }))
}
