//! Who else left a file with the very same text. To take the one back could take out the work of the other.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use uuid::Uuid;

use crate::step::{Step, StepId, What};

/// The task and its agent.
type Whose<'a> = (Uuid, &'a str);

struct Left<'a> {
    /// Where the step stands among all.
    at: usize,
    step: &'a Step,
    hash: &'a str,
}

/// Which steps left which text in a file, in any worktree of the repository.
pub struct Writers<'a> {
    /// The oldest first.
    steps: &'a [Step],
    of_files: HashMap<&'a str, Vec<Left<'a>>>,
}

fn whose(step: &Step) -> Option<Whose<'_>> {
    step.of().map(|of| (of.task, of.agent.as_str()))
}

impl<'a> Writers<'a> {
    pub fn of(steps: &'a [Step]) -> Self {
        let mut of_files: HashMap<&str, Vec<Left<'_>>> = HashMap::new();
        for (at, step) in steps.iter().enumerate() {
            for (path, hash) in step.texts_left() {
                let left = of_files.entry(path).or_default();
                left.push(Left { at, step, hash });
            }
        }
        Self { steps, of_files }
    }

    /// The files of `step` that others left with a text that it left too, or that its own agent made of it
    /// later, each with the steps of those others. Also where nobody knows for sure that the other wrote it.
    pub fn others<'b>(&self, step: &'b Step) -> BTreeMap<&'b str, BTreeSet<StepId>> {
        let owners = self.whose_work_it_brings(step);
        let Some(began) = self.steps.iter().position(|one| one.id == step.id) else {
            return BTreeMap::new();
        };
        if owners.is_empty() {
            return BTreeMap::new();
        }
        let is_ours = |one: &Step| whose(one).is_some_and(|whose| owners.contains(&whose));
        let paths: BTreeSet<&str> = step.texts_left().map(|(path, _)| path).collect();
        let of_path = |path| {
            let left = self.of_files.get(path)?;
            let ours = left
                .iter()
                .filter(|one| one.step.id == step.id || (one.at > began && is_ours(one.step)));
            let ours: HashSet<&str> = ours.map(|one| one.hash).collect();
            let others = left.iter().filter(|one| {
                one.step.of().is_some() && !is_ours(one.step) && ours.contains(one.hash)
            });
            let others: BTreeSet<StepId> = others.map(|one| one.step.id).collect();
            (!others.is_empty()).then_some((path, others))
        };
        paths.into_iter().filter_map(of_path).collect()
    }

    /// An undo brings nobody's work, and the undo of an undo what the first one took.
    fn whose_work_it_brings<'b>(&'b self, step: &'b Step) -> BTreeSet<Whose<'b>> {
        let under = |step: &'b Step| {
            let ids: &[StepId] = match &step.what {
                What::Work { .. } => &[],
                What::TakenBack { steps } => steps,
            };
            self.steps.iter().filter(|one| ids.contains(&one.id))
        };
        match whose(step) {
            Some(whose) => [whose].into(),
            None => under(step)
                .flat_map(under)
                .flat_map(|one| self.whose_work_it_brings(one))
                .collect(),
        }
    }
}
