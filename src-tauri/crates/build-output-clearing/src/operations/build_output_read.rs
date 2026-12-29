use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::build_output::{BuildOutput, BuildOutputRead as Told, WhyNotOffered};
use agents_at_work::asked_repository::AskedRepository;

pub(crate) struct BuildOutputRead;

#[wire(input)]
pub(crate) struct BuildOutputReadInput {
    pub(crate) repository_path: AskedRepository,
    /// Read the figure again, as the screen that shows it opens. An ask without either reads the
    /// disk's free space alone; a figure nobody asks after for 15 seconds is given up.
    pub(crate) reads_figure: bool,
    /// Read the figure with its `worktrees`: every file of every worktree, more than twice as long.
    pub(crate) reads_worktrees: bool,
}

impl Operation for BuildOutputRead {
    const NAME: &'static str = "build_output_read";
    const SUMMARY: &'static str = "How full the disk is, how much Cargo build output of the repository's worktrees could go, and how the last clear ended.";
}

impl Fetch for BuildOutputRead {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = BuildOutputReadInput;
    type Output = Told;
    type Failure = Infallible;

    fn subject(input: &BuildOutputReadInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<BuildOutputRead> for BuildOutput {
    fn fetch(&self, input: BuildOutputReadInput, _: &Budget) -> Result<Told, Halt<Infallible>> {
        Ok(match input.repository_path.granted() {
            Ok(root) => self.read(&root, input.reads_figure, input.reads_worktrees),
            Err(_) => Told::NotOffered {
                why: WhyNotOffered::Unread,
            },
        })
    }
}
