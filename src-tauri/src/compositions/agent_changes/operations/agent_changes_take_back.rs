use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use agent_steps::{Becomes, Plan, PlannedFile, Step, StepId, WhyLeft};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};
use changed_file::Shows;
use uuid::Uuid;

use crate::compositions::agent_changes::failure::AgentChangesFailure;
use crate::compositions::agent_changes::reads::{
    LONGEST_PATH, OfRepository, Reads, RequestId, TakenBackId, requests_of, shows,
};

pub(crate) struct AgentChangesTakeBack;

/// The most requests one press takes back.
const MOST_PICKED: usize = 1_000;
/// Of more files than this the names are shown and not the rows.
const MOST_WITH_ROWS: usize = 40;

#[wire(input)]
pub(crate) enum Place {
    /// Each in the worktree the agent worked in, and here where that is gone.
    WhereItWorked,
    /// All in the folder the person has open, as after a merge.
    Here,
}

#[wire(input)]
pub(crate) struct AgentChangesTakeBackInput {
    /// The folder of the repository the person has open.
    repository_path: Text<LONGEST_PATH>,
    /// Requests, or earlier takings back, by the ids `agent_changes` gave.
    picked: List<Text<36>, MOST_PICKED>,
    place: Place,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum WhyItStays {
    /// The same lines were changed again since: by these requests, or by nobody that is known.
    ChangedSince { by: Vec<RequestId> },
    /// Another agent or task left the same text in it, here or in another worktree: in these requests.
    AlsoWritten { by: Vec<RequestId> },
    /// No copy of it was made then.
    NotCopied,
    /// It holds the text of a file whose name says that it is secret, of which Atlas makes no copy.
    HoldsASecret,
    /// The disk has one file for this name and another.
    HasAnotherName,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum WhatItBecomes {
    TakenBack {
        /// `None` past the number of files whose rows are shown.
        shows: Option<Shows>,
    },
    /// The agent had made it.
    Removed {
        shows: Option<Shows>,
    },
    /// The agent had removed it.
    MadeAgain {
        shows: Option<Shows>,
    },
    /// Nothing of the change stands in it, or it never came to this folder.
    AsItIs,
    Stays {
        why: WhyItStays,
    },
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct FileToTakeBack {
    path: String,
    becomes: WhatItBecomes,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct FolderToTakeBackIn {
    folder: String,
    /// It is the one the person has open.
    is_here: bool,
    files: Vec<FileToTakeBack>,
}

/// What a person is shown before the press.
#[wire(output)]
#[derive(Debug)]
pub(crate) struct AgentChangesTakeBackShown {
    folders: Vec<FolderToTakeBackIn>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct AgentChangesTakenBack {
    folder: String,
    files: u32,
    /// These changed after they were shown and stand as they stood.
    moved: Vec<String>,
    /// A commit made now would hold these as the agent left them, since that is still staged.
    staged_apart: Vec<String>,
    /// By which this is taken back in turn. `None` where no file changed.
    id: Option<TakenBackId>,
}

/// The steps to take back in one worktree.
#[derive(Debug, Clone)]
pub(crate) struct InFolder {
    top: PathBuf,
    steps: HashSet<StepId>,
}

impl Operation for AgentChangesTakeBack {
    const NAME: &'static str = "agent_changes_take_back";
    const SUMMARY: &'static str = "Takes back what the picked requests to agents changed and nothing else, file by file; nothing is committed.";
}

impl Act for AgentChangesTakeBack {
    /// Git merges each file on its own.
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = AgentChangesTakeBackInput;
    type Shown = AgentChangesTakeBackShown;
    type Did = AgentChangesTakenBack;
    type Failure = AgentChangesFailure;
}

impl Performs<AgentChangesTakeBack> for Reads {
    type Target = InFolder;
    type Seen = Plan;

    fn offer(
        &self,
        input: AgentChangesTakeBackInput,
        budget: &Budget,
    ) -> OfferOf<AgentChangesTakeBack, Self> {
        let of = self
            .repository(&input.repository_path)
            .map_err(Halt::Refused)?;
        let picked: HashSet<&str> = input.picked.as_slice().iter().map(Text::as_str).collect();
        let steps = of.picked(&picked);
        if steps.is_empty() {
            return Err(Halt::Refused(AgentChangesFailure::NotKept));
        }
        let requests = of.requests_by_step();
        let mut rows_left = MOST_WITH_ROWS;
        let mut folders = Vec::new();
        let mut targets = Vec::new();
        for (top, steps) in by_folder(&of, &steps, &input.place) {
            budget.left()?;
            let is_here = top == of.folders.top;
            let into = InFolder { top, steps };
            let plan =
                Performs::<AgentChangesTakeBack>::look(self, &into).map_err(Halt::Refused)?;
            let files = plan.files.iter();
            folders.push(FolderToTakeBackIn {
                folder: plan.folder.to_string_lossy().into_owned(),
                is_here,
                files: files
                    .map(|file| told(file, &requests, &mut rows_left))
                    .collect(),
            });
            if changed(&plan).next().is_some() {
                targets.push((into, plan));
            }
        }
        Ok(Offered {
            shown: AgentChangesTakeBackShown { folders },
            targets,
        })
    }

    fn look(&self, into: &InFolder) -> Result<Plan, AgentChangesFailure> {
        let desk = self.desk.as_deref().ok_or(AgentChangesFailure::NotKept)?;
        desk.plan(&into.top, &into.steps)
            .map_err(AgentChangesFailure::of_no_plan)
    }

    fn recorded(into: &InFolder, seen: &Plan) -> Record {
        Record::default()
            .in_repository(&into.top)
            .place("folder", &into.top)
            .number("files", changed(seen).count() as u64)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, InFolder, Plan>,
    ) -> Became<AgentChangesTakenBack, AgentChangesFailure> {
        let Some(desk) = &self.desk else {
            return Became::NotDone(AgentChangesFailure::NotKept);
        };
        let taken = match desk.take_back(cleared.seen()) {
            Ok(taken) => taken,
            Err(why) => return Became::NotDone(AgentChangesFailure::of_not_taken(why)),
        };
        let (moved, done): (Vec<_>, Vec<_>) =
            taken.files.into_iter().partition(|file| file.has_moved);
        Became::Done(AgentChangesTakenBack {
            folder: cleared.target().top.to_string_lossy().into_owned(),
            files: u32::try_from(done.len()).unwrap_or(u32::MAX),
            moved: moved.into_iter().map(|file| file.path).collect(),
            staged_apart: taken.staged_apart,
            id: taken.step.map(|step| TakenBackId(step.to_string())),
        })
    }

    fn claims(targets: &[(InFolder, Plan)]) -> Vec<Claim> {
        let tops = targets.iter().map(|(into, _)| into.top.as_path());
        tops.map(Claim::repository).collect()
    }
}

fn changed(plan: &Plan) -> impl Iterator<Item = &PlannedFile> {
    let files = plan.files.iter();
    files.filter(|file| file.becomes == Becomes::TakenBack)
}

fn by_folder(
    of: &OfRepository,
    steps: &[&Step],
    place: &Place,
) -> BTreeMap<PathBuf, HashSet<StepId>> {
    let here: &Path = &of.folders.top;
    let mut folders: BTreeMap<PathBuf, HashSet<StepId>> = BTreeMap::new();
    for step in steps {
        let own = match place {
            Place::WhereItWorked => of.still_there(&step.folder),
            Place::Here => None,
        };
        let into = own.unwrap_or_else(|| here.to_path_buf());
        folders.entry(into).or_default().insert(step.id);
    }
    folders
}

fn told(
    file: &PlannedFile,
    requests: &HashMap<StepId, Uuid>,
    rows_left: &mut usize,
) -> FileToTakeBack {
    let rows = |left: &mut usize| {
        *left = left.checked_sub(1)?;
        let (now, next) = file.texts();
        Some(shows(now.map(<[u8]>::to_vec), next.map(<[u8]>::to_vec)))
    };
    let becomes = match &file.becomes {
        Becomes::AsItIs => WhatItBecomes::AsItIs,
        Becomes::Left(WhyLeft::NotCopied) => WhatItBecomes::Stays {
            why: WhyItStays::NotCopied,
        },
        Becomes::Left(WhyLeft::HoldsASecret) => WhatItBecomes::Stays {
            why: WhyItStays::HoldsASecret,
        },
        Becomes::Left(WhyLeft::HasAnotherName) => WhatItBecomes::Stays {
            why: WhyItStays::HasAnotherName,
        },
        Becomes::Left(WhyLeft::ChangedSince { by }) => WhatItBecomes::Stays {
            why: WhyItStays::ChangedSince {
                by: requests_of(by, requests),
            },
        },
        Becomes::Left(WhyLeft::AlsoWritten { by }) => WhatItBecomes::Stays {
            why: WhyItStays::AlsoWritten {
                by: requests_of(by, requests),
            },
        },
        Becomes::TakenBack if file.is_removed() => WhatItBecomes::Removed {
            shows: rows(rows_left),
        },
        Becomes::TakenBack if file.is_made_again() => WhatItBecomes::MadeAgain {
            shows: rows(rows_left),
        },
        Becomes::TakenBack => WhatItBecomes::TakenBack {
            shows: rows(rows_left),
        },
    };
    FileToTakeBack {
        path: file.path.clone(),
        becomes,
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "agent_changes_take_back_tests.rs"]
pub(crate) mod tests;
