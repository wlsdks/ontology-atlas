use std::cmp::Reverse;
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use folder_answers::evidence::Belonging;
use task_changes::PlaceOf;

use super::ticket_open::TicketFile;
use super::tickets_list::{BranchWithoutTicket, without_ticket};
use crate::compositions::tickets::belongs::{
    FILES_TOLD, push_in, stands_in, with_most_lines_first,
};
use crate::compositions::tickets::git_reads::{Changed, base_of};
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsUnread};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct WorkWithoutTicket;

#[wire(input)]
pub(crate) struct WorkWithoutTicketInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The open folder that says what each file belongs to; without one there are folders alone.
    map: Option<AskedMap>,
}

#[wire(output)]
pub(crate) enum WorkWithoutTicketOutput {
    Read {
        /// The one with the newest commit first, as in `tickets_list`.
        work: Vec<WorkOfBranch>,
        map: MapRead,
    },
    Unread {
        why: TicketsUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorkOfBranch {
    pub(crate) of: BranchWithoutTicket,
    /// At most 2,000 of its committed files, by where they stand, the place with the most first; `null` where Git did
    /// not tell in time.
    pub(crate) places: Option<Vec<PlaceOfWork>>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PlaceOfWork {
    /// The concept that has the files, or else their folder.
    pub(crate) place: PlaceOf,
    /// The one with the most changed lines first.
    pub(crate) files: Vec<TicketFile>,
}

impl Operation for WorkWithoutTicket {
    const NAME: &'static str = "work_without_ticket";
    const SUMMARY: &'static str =
        "The files that each worktree changed whose branch has commits and no ticket.";
}

impl Fetch for WorkWithoutTicket {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = WorkWithoutTicketInput;
    type Output = WorkWithoutTicketOutput;
    type Failure = Infallible;

    fn subject(input: &WorkWithoutTicketInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<WorkWithoutTicket> for Reads {
    fn fetch(
        &self,
        input: WorkWithoutTicketInput,
        budget: &Budget,
    ) -> Result<WorkWithoutTicketOutput, Halt<Infallible>> {
        let folder = input.repository_path.as_str();
        let told = self.with_present(folder, budget, |asked, present, _| {
            let top = asked.store.top();
            let changed_in = |of: &BranchWithoutTicket| {
                let git = present.git.as_ref()?;
                let mut branches = git.not_in_main.iter();
                let (_, commit, _) = branches.find(|(branch, ..)| *branch == of.branch)?;
                let base = base_of(top, None, commit, git.now.main_tips())?;
                asked.repository.committed_between(top, &base, commit)
            };
            let work = without_ticket(present).into_iter().map(|of| {
                let changed = changed_in(&of);
                (of, changed)
            });
            (present.tops(&asked.store), work.collect::<Vec<_>>())
        })?;
        let (tops, work) = match told {
            Ok(told) => told,
            Err(why) => return Ok(WorkWithoutTicketOutput::Unread { why }),
        };
        let files = work.iter().flat_map(|(_, changed)| changed);
        let files = files.flat_map(|files| files.iter().take(FILES_TOLD));
        let files: Vec<&[String]> = files.map(|file| file.names.as_slice()).collect();
        let map = self.on_the_map(input.map.as_ref(), &tops, &files, std::iter::empty());
        let mut belongs = map.files.iter();
        let work = work.iter().map(|(of, changed)| WorkOfBranch {
            of: of.clone(),
            places: changed.as_ref().map(|files| {
                let files = files.iter().take(FILES_TOLD);
                in_places(files.map(|file| (file, belongs.next())))
            }),
        });
        Ok(WorkWithoutTicketOutput::Read {
            work: work.collect(),
            map: map.read,
        })
    }
}

fn in_places<'a>(
    files: impl Iterator<Item = (&'a Changed, Option<&'a Belonging>)>,
) -> Vec<PlaceOfWork> {
    let mut places = Vec::new();
    for (file, belongs) in files {
        let told = TicketFile {
            path: file.path().to_string(),
            lines: file.lines,
            is_committed: true,
            changed_at: None,
        };
        push_in(&mut places, stands_in(file, belongs), told);
    }
    places.sort_by_key(|(_, files)| Reverse(files.len()));
    let told = places.into_iter().map(|(place, files)| PlaceOfWork {
        place,
        files: with_most_lines_first(files, usize::MAX),
    });
    told.collect()
}

#[cfg(test)]
#[path = "work_without_ticket_tests.rs"]
mod tests;
