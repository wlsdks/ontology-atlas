use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use agent_steps::{Standing, Step, StepDesk, StepId, What};
use atlas_contract::{Text, wire};
use changed_file::Shows;
use confined_files::real_path;
use started_work::{StartedWork, TaskFolders};
use uuid::Uuid;

use super::failure::AgentChangesFailure;

/// The longest path a caller may send.
pub(crate) const LONGEST_PATH: usize = 4_096;

#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) work: StartedWork,
    /// `None` where the app has no folder of its own.
    pub(super) desk: Option<Arc<StepDesk>>,
}

/// Names one request to an agent.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct RequestId(pub(super) String);

/// Names what a person took back at once.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TakenBackId(pub(super) String);

/// The repository the person looks at, and all that is kept of it.
pub(super) struct OfRepository {
    pub(super) folders: TaskFolders,
    /// The oldest first.
    pub(super) steps: Vec<Step>,
}

/// What is taken back, by the folder that is looked at for each step.
pub(super) struct Standings {
    of_folders: HashMap<PathBuf, Standing>,
    /// Of a step whose worktree is gone, the folder the person has open.
    here: PathBuf,
}

impl Standings {
    pub(super) fn of(&self, step: &Step) -> &Standing {
        let own = self.of_folders.get(&step.folder);
        own.or_else(|| self.of_folders.get(&self.here))
            .unwrap_or(const { &Standing::nothing() })
    }
}

/// The steps of one request in one branch, the oldest first. A request that moved to another branch is two.
pub(super) struct OfOneRequest<'a> {
    pub(super) request: Uuid,
    pub(super) steps: Vec<&'a Step>,
}

impl Reads {
    pub(super) fn of(work: StartedWork, desk: Option<Arc<StepDesk>>) -> Self {
        Self { work, desk }
    }

    pub(super) fn repository(
        &self,
        asked: &Text<LONGEST_PATH>,
    ) -> Result<OfRepository, AgentChangesFailure> {
        let folders = self
            .work
            .task_folders(Path::new(asked.as_str()))
            .map_err(|why| AgentChangesFailure::of_refusal(&why))?;
        let desk = self.desk.as_deref();
        let steps = desk.map_or_default(|desk| desk.steps(&folders.shared));
        Ok(OfRepository { folders, steps })
    }

    pub(super) fn standings(&self, of: &OfRepository) -> Standings {
        let here = of.folders.top.clone();
        let is_back = |step: &Step| matches!(step.what, What::TakenBack { .. });
        let mut of_folders = HashMap::new();
        if let Some(desk) = self.desk.as_deref()
            && of.steps.iter().any(is_back)
        {
            let folders: HashSet<&Path> = of.steps.iter().map(|step| &*step.folder).collect();
            let there = folders.iter().filter_map(|folder| of.still_there(folder));
            for folder in there.chain([here.clone()]) {
                let standing = desk.standing(&folder, &of.steps);
                of_folders.insert(folder, standing);
            }
        }
        Standings { of_folders, here }
    }
}

impl OfRepository {
    /// The one that worked last comes first.
    pub(super) fn requests(&self) -> Vec<OfOneRequest<'_>> {
        let mut steps: HashMap<Uuid, Vec<&Step>> = HashMap::new();
        for step in &self.steps {
            if let Some(of) = step.of() {
                steps.entry(of.request).or_default().push(step);
            }
        }
        let requests = steps.into_iter();
        let mut requests: Vec<_> = requests
            .map(|(request, steps)| OfOneRequest { request, steps })
            .collect();
        requests.sort_by_key(|one| {
            let last = one.steps.last().map(|step| step.ended_at);
            (std::cmp::Reverse(last), one.request)
        });
        requests
    }

    /// Those of the requests, and the takings back, that `picked` names.
    pub(super) fn picked(&self, picked: &HashSet<&str>) -> Vec<&Step> {
        let is_picked = |step: &&Step| match &step.what {
            What::Work { of } => picked.contains(of.request.to_string().as_str()),
            What::TakenBack { .. } => picked.contains(step.id.to_string().as_str()),
        };
        self.steps.iter().filter(is_picked).collect()
    }

    /// The worktree as Git lists it now, and nothing for one that is gone.
    pub(super) fn still_there(&self, folder: &Path) -> Option<PathBuf> {
        let mut listed = self.folders.worktrees.iter();
        let is_it = |one: &&PathBuf| real_path(one).is_ok_and(|one| one == folder);
        listed.find(is_it).map(|_| folder.to_path_buf())
    }

    /// The request a step is of, by its id.
    pub(super) fn requests_by_step(&self) -> HashMap<StepId, Uuid> {
        let steps = self.steps.iter();
        let of = steps.filter_map(|step| Some((step.id, step.of()?.request)));
        of.collect()
    }
}

pub(super) fn requests_of<'a>(
    steps: impl IntoIterator<Item = &'a StepId>,
    by_step: &HashMap<StepId, Uuid>,
) -> Vec<RequestId> {
    let of = steps.into_iter().filter_map(|step| by_step.get(step));
    let requests: BTreeSet<String> = of.map(Uuid::to_string).collect();
    requests.into_iter().map(RequestId).collect()
}

/// What a request left in one file, from before its first step to after its last.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct FromTo {
    pub(super) before: Option<agent_steps::FileCopy>,
    pub(super) after: Option<agent_steps::FileCopy>,
    pub(super) steps: Vec<StepId>,
}

impl OfOneRequest<'_> {
    /// By name. A file that the request made and removed again is none of them.
    pub(super) fn files(&self) -> BTreeMap<&str, FromTo> {
        let mut files: BTreeMap<&str, FromTo> = BTreeMap::new();
        for step in &self.steps {
            for file in &step.files {
                files
                    .entry(&file.path)
                    .and_modify(|from_to| {
                        from_to.after.clone_from(&file.after);
                        from_to.steps.push(step.id);
                    })
                    .or_insert_with(|| FromTo {
                        before: file.before.clone(),
                        after: file.after.clone(),
                        steps: vec![step.id],
                    });
            }
        }
        files.retain(|_, from_to| from_to.before != from_to.after || from_to.before.is_some());
        files
    }
}

/// Git takes a file for binary by the same bytes.
const BINARY_WITHIN: usize = 8_000;

/// The rows between two texts; `None` is no file.
pub(super) fn shows(before: Option<Vec<u8>>, after: Option<Vec<u8>>) -> Shows {
    if before == after && before.is_some() {
        return Shows::OnlyMode;
    }
    let (before, after) = (before.unwrap_or_default(), after.unwrap_or_default());
    let is_binary = |bytes: &[u8]| bytes.iter().take(BINARY_WITHIN).any(|byte| *byte == 0);
    if is_binary(&before) || is_binary(&after) {
        return Shows::Binary;
    }
    changed_file::between(before, after).unwrap_or(Shows::Empty)
}
