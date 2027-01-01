use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::time::Duration;

use agent_steps::{Standing, Step, StepId, What, Writers};
use atlas_contract::{Budget, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};
use uuid::Uuid;

use crate::compositions::agent_changes::failure::AgentChangesFailure;
use crate::compositions::agent_changes::reads::{
    FromTo, LONGEST_PATH, OfOneRequest, OfRepository, Reads, RequestId, Standings, TakenBackId,
    requests_of,
};
use crate::compositions::agent_changes::tickets_of::{TicketOf, begun_tickets, ticket_of};

pub(crate) struct AgentChanges;

#[wire(input)]
pub(crate) struct AgentChangesInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HowChanged {
    Added,
    Changed,
    Removed,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FileOfRequest {
    pub(crate) path: String,
    pub(crate) how: HowChanged,
    /// By the person, and not brought here again since.
    pub(crate) is_taken_back: bool,
    /// Whether a way back is kept. There is none for a file past the size that is copied.
    pub(crate) is_kept: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AlsoWritten {
    pub(crate) path: String,
    pub(crate) by: Vec<RequestId>,
}

/// What changed while the agent worked and cannot be laid at its door alone.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct NotToldApart {
    /// Another agent worked in the folder at the same time.
    pub(crate) files: Vec<String>,
    /// The person may have written them: the agent waited for their answer, or Atlas looked too late.
    pub(crate) unsure: Vec<String>,
    /// Another agent or task left the same text in them, so they are in neither list.
    pub(crate) also_written: Vec<AlsoWritten>,
    /// They were there before, where Git did not show them. Atlas has no copy.
    pub(crate) was_there: Vec<String>,
    /// How many calls ran that Atlas could not look at in time, so what they changed is not known.
    pub(crate) not_seen: u32,
    /// How many whose names or text may hold a secret.
    pub(crate) secret_names: u32,
    /// How many came with commits that were there before, as with a pull.
    pub(crate) from_git: u32,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ChangedByRequest {
    pub(crate) id: RequestId,
    pub(crate) asked_at: Option<Moment>,
    pub(crate) last_worked_at: Option<Moment>,
    /// The command of its program.
    pub(crate) agent: String,
    pub(crate) task: String,
    /// `None` for one that is not listed any more.
    pub(crate) task_title: Option<String>,
    pub(crate) ticket: Option<TicketOf>,
    pub(crate) branch: Option<String>,
    /// `None` once its worktree is gone.
    pub(crate) folder: Option<String>,
    pub(crate) files: Vec<FileOfRequest>,
    pub(crate) not_told_apart: NotToldApart,
}

/// What the person took back at once.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TakenBackAtOnce {
    pub(crate) id: TakenBackId,
    pub(crate) at: Option<Moment>,
    pub(crate) folder: Option<String>,
    pub(crate) files: Vec<String>,
    /// The requests that it was taken back from.
    pub(crate) requests: Vec<RequestId>,
    /// It brought back what another of these had taken.
    pub(crate) brings_back: bool,
    /// It was taken back itself.
    pub(crate) is_taken_back: bool,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct AgentChangesOutput {
    /// The one that worked last comes first.
    pub(crate) requests: Vec<ChangedByRequest>,
    /// The newest first.
    pub(crate) taken_back: Vec<TakenBackAtOnce>,
}

impl Operation for AgentChanges {
    const NAME: &'static str = "agent_changes";
    const SUMMARY: &'static str = "What each request to an agent of a task changed in a repository, with its task and ticket, and what of it was taken back.";
}

impl Fetch for AgentChanges {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = AgentChangesInput;
    type Output = AgentChangesOutput;
    type Failure = AgentChangesFailure;

    fn subject(input: &AgentChangesInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<AgentChanges> for Reads {
    fn fetch(
        &self,
        input: AgentChangesInput,
        _: &Budget,
    ) -> Result<AgentChangesOutput, Halt<AgentChangesFailure>> {
        let of = self
            .repository(&input.repository_path)
            .map_err(Halt::Refused)?;
        if of.steps.is_empty() {
            return Ok(AgentChangesOutput {
                requests: Vec::new(),
                taken_back: Vec::new(),
            });
        }
        let tickets = begun_tickets(&of.folders.top);
        let standings = self.standings(&of);
        let mut titles: HashMap<Uuid, Option<String>> = HashMap::new();
        let mut title_of = |task: Uuid| {
            let title = titles.entry(task).or_insert_with(|| {
                let task = self.work.task(task)?;
                Some(task.name.unwrap_or(task.title))
            });
            title.clone()
        };
        let writers = Writers::of(&of.steps);
        let by_step = of.requests_by_step();
        let requests = of.requests();
        let requests = requests.iter().filter_map(|request| {
            let last = request.steps.last()?;
            let whose = last.of()?;
            let files: Vec<FileOfRequest> = request
                .files()
                .into_iter()
                .map(|(path, from_to)| file_of(standings.of(last), path, &from_to))
                .collect();
            Some(ChangedByRequest {
                id: RequestId(request.request.to_string()),
                asked_at: Moment::at_epoch_ms(whose.asked_at),
                last_worked_at: Moment::at_epoch_ms(last.ended_at),
                agent: whose.agent.clone(),
                task: whose.task.to_string(),
                task_title: title_of(whose.task),
                ticket: ticket_of(&tickets, last),
                branch: last.branch.clone(),
                folder: folder_of(&of, last),
                files,
                not_told_apart: not_told_apart(request, &writers, &by_step),
            })
        });
        Ok(AgentChangesOutput {
            requests: requests.collect(),
            taken_back: taken_back(&of, &standings),
        })
    }
}

fn folder_of(of: &OfRepository, step: &Step) -> Option<String> {
    let folder = of.still_there(&step.folder)?;
    Some(folder.to_string_lossy().into_owned())
}

pub(super) fn how(from_to: &FromTo) -> HowChanged {
    match (&from_to.before, &from_to.after) {
        (None, _) => HowChanged::Added,
        (_, None) => HowChanged::Removed,
        _ => HowChanged::Changed,
    }
}

fn file_of(standing: &Standing, path: &str, from_to: &FromTo) -> FileOfRequest {
    let is_copied = [&from_to.before, &from_to.after]
        .into_iter()
        .flatten()
        .all(|copy| copy.hash.is_some());
    let mut steps = from_to.steps.iter();
    FileOfRequest {
        path: path.to_owned(),
        how: how(from_to),
        is_taken_back: steps.all(|step| standing.is_taken_back(*step, path)),
        is_kept: is_copied,
    }
}

fn not_told_apart(
    request: &OfOneRequest<'_>,
    writers: &Writers<'_>,
    by_step: &HashMap<StepId, Uuid>,
) -> NotToldApart {
    let mut all = NotToldApart::default();
    let count = |many: u64| u32::try_from(many).unwrap_or(u32::MAX);
    let mut also_written: BTreeMap<&str, BTreeSet<StepId>> = BTreeMap::new();
    for step in &request.steps {
        if !step.untold.texts.is_empty() {
            let texts = step.untold.texts.iter();
            let unsure: HashSet<&str> = texts.map(|text| &*text.path).collect();
            let others = writers.others(step).into_iter();
            for (path, by) in others.filter(|(path, _)| unsure.contains(path)) {
                also_written.entry(path).or_default().extend(by);
            }
        }
        all.files.extend(step.untold.of_others_too.iter().cloned());
        all.unsure.extend(step.untold.unsure.iter().cloned());
        all.was_there.extend(step.untold.was_there.iter().cloned());
        all.not_seen = all.not_seen.saturating_add(count(step.untold.not_seen));
        all.secret_names = all
            .secret_names
            .saturating_add(count(step.untold.secret_names));
        all.from_git = all.from_git.saturating_add(count(step.untold.from_git));
    }
    for names in [&mut all.files, &mut all.unsure, &mut all.was_there] {
        names.retain(|path| !also_written.contains_key(&**path));
        names.sort_unstable();
        names.dedup();
    }
    let also_written = also_written.into_iter().map(|(path, by)| AlsoWritten {
        path: path.to_owned(),
        by: requests_of(&by, by_step),
    });
    all.also_written = also_written.collect();
    all
}

fn taken_back(of: &OfRepository, standings: &Standings) -> Vec<TakenBackAtOnce> {
    let by_step = of.requests_by_step();
    let by_id: HashMap<_, &Step> = of.steps.iter().map(|step| (step.id, step)).collect();
    let mut all = Vec::new();
    for step in of.steps.iter().rev() {
        let What::TakenBack { steps: under } = &step.what else {
            continue;
        };
        let mut requests = Vec::new();
        let mut brings_back = false;
        let mut below = under.clone();
        while let Some(one) = below.pop() {
            if let Some(request) = by_step.get(&one) {
                requests.push(RequestId(request.to_string()));
            } else if let Some(Step {
                what: What::TakenBack { steps },
                ..
            }) = by_id.get(&one)
            {
                brings_back = !brings_back;
                below.extend(steps);
            }
        }
        requests.sort_unstable();
        requests.dedup();
        let mut files = step.files.iter();
        all.push(TakenBackAtOnce {
            id: TakenBackId(step.id.to_string()),
            at: Moment::at_epoch_ms(step.ended_at),
            folder: folder_of(of, step),
            requests,
            brings_back,
            is_taken_back: files.all(|file| standings.of(step).is_taken_back(step.id, &file.path)),
            files: step.files.iter().map(|file| file.path.clone()).collect(),
        });
    }
    all
}
