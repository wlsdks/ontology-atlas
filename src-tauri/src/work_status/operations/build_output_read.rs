use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::build_output::{BuildOutputRead as Told, WhyNotOffered};
use crate::work_status::running::Running;

pub(crate) struct BuildOutputRead;

#[wire(input)]
pub(crate) struct BuildOutputReadInput {
    pub(crate) repository_path: AskedRepository,
    /// Read the figure again, as the screen that shows it opens. An ask without it reads the disk's
    /// free space alone; a figure nobody asks after for 15 seconds is given up.
    pub(crate) reads_figure: bool,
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

impl Fetches<BuildOutputRead> for Running {
    fn fetch(&self, input: BuildOutputReadInput, _: &Budget) -> Result<Told, Halt<Infallible>> {
        Ok(match input.repository_path.granted() {
            Ok(root) => self.build_output.read(&root, input.reads_figure),
            Err(_) => Told::NotOffered {
                why: WhyNotOffered::Unread,
            },
        })
    }
}
