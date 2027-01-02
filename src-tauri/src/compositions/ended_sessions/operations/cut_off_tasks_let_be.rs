use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, List, Operation, Text, lists_codes, wire,
};
use started_work::CutOffTask;
use uuid::Uuid;

use crate::compositions::ended_sessions::reads::Reads;

#[cfg(unix)]
#[cfg(test)]
#[path = "cut_off_tasks_let_be_tests.rs"]
pub(crate) mod tests;

const LONGEST_ID: usize = 36;
const MOST_TASKS: usize = 512;

pub(crate) struct CutOffTasksLetBe;

#[wire(input)]
pub(crate) struct CutOffTasksLetBeInput {
    /// The ids the person saw offered, in the list of started work.
    tasks: List<Text<LONGEST_ID>, MOST_TASKS>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CutOffTasksLetBeFailure {
    /// None of them waits to be gone on with any more.
    NotCutOff,
    /// The disk did not take it, and the task stays as it was.
    NotSaved,
}

#[lists_codes]
impl FailureCode for CutOffTasksLetBeFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotCutOff => "cut-off-tasks-let-be-not-cut-off",
            Self::NotSaved => "cut-off-tasks-let-be-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotCutOff => FailureClass::Changed,
            Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for CutOffTasksLetBe {
    const NAME: &'static str = "cut_off_tasks_let_be";
    const SUMMARY: &'static str =
        "Offers no more to go on with tasks whose agent was open when Atlas ended.";
}

impl Act for CutOffTasksLetBe {
    type Input = CutOffTasksLetBeInput;
    type Shown = ();
    type Did = ();
    type Failure = CutOffTasksLetBeFailure;
}

impl Performs<CutOffTasksLetBe> for Reads {
    type Target = Uuid;
    type Seen = CutOffTask;

    fn offer(&self, input: CutOffTasksLetBeInput, _: &Budget) -> OfferOf<CutOffTasksLetBe, Self> {
        let named = input
            .tasks
            .as_slice()
            .iter()
            .filter_map(|id| id.as_str().parse().ok());
        let named: Vec<Uuid> = named.collect();
        let cut_off = self.work.cut_off_among(&named);
        if cut_off.is_empty() {
            return Err(Halt::Refused(CutOffTasksLetBeFailure::NotCutOff));
        }
        Ok(Offered {
            shown: (),
            targets: cut_off.into_iter().map(|task| (task.id, task)).collect(),
        })
    }

    fn look(&self, task: &Uuid) -> Result<CutOffTask, CutOffTasksLetBeFailure> {
        let cut_off = self.work.cut_off_among(&[*task]).pop();
        cut_off.ok_or(CutOffTasksLetBeFailure::NotCutOff)
    }

    fn recorded(task: &Uuid, seen: &CutOffTask) -> Record {
        Record::default()
            .name("task", &task.to_string())
            .name("branch", &seen.branch)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Uuid, CutOffTask>,
    ) -> Became<(), CutOffTasksLetBeFailure> {
        match self.work.let_cut_off_be(*cleared.target()) {
            Ok(()) => Became::Done(()),
            Err(_) => Became::NotDone(CutOffTasksLetBeFailure::NotSaved),
        }
    }

    fn claims(_: &[(Uuid, CutOffTask)]) -> Vec<Claim> {
        vec![Claim::act::<CutOffTasksLetBe>()]
    }
}
