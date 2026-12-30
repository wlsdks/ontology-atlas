use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::build_output::{BuildOutput, BuildOutputElsewhere as Told};
use agents_at_work::asked_repository::AskedRepository;

pub(crate) struct BuildOutputElsewhere;

#[wire(input)]
pub(crate) struct BuildOutputElsewhereInput {
    /// The repository on screen, which is left out with all its worktrees. None is told while it is not granted.
    pub(crate) repository_path: AskedRepository,
}

impl Operation for BuildOutputElsewhere {
    const NAME: &'static str = "build_output_elsewhere";
    const SUMMARY: &'static str = "The other repositories opened in Atlas whose build output could be read and cleared; it measures none.";
}

impl Fetch for BuildOutputElsewhere {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = BuildOutputElsewhereInput;
    type Output = Told;
    type Failure = Infallible;

    fn subject(input: &BuildOutputElsewhereInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<BuildOutputElsewhere> for BuildOutput {
    fn fetch(
        &self,
        input: BuildOutputElsewhereInput,
        _: &Budget,
    ) -> Result<Told, Halt<Infallible>> {
        let root = input.repository_path.granted();
        Ok(root.map_or_else(|_| Told::default(), |root| self.elsewhere(&root)))
    }
}
