use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::project_picture::{ProjectPicture as Picture, picture_of};
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;

/// Spawns no process. The page asks once a project while it runs.
pub(crate) struct ProjectPicture;

#[wire(input)]
pub(crate) struct ProjectPictureInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for ProjectPicture {
    const NAME: &'static str = "project_picture";
    const SUMMARY: &'static str =
        "The icon a project ships, from the few places a project keeps one; none where it has none.";
}

impl Fetch for ProjectPicture {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = ProjectPictureInput;
    type Output = Option<Picture>;
    type Failure = Infallible;

    fn subject(input: &ProjectPictureInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<ProjectPicture> for Running {
    fn fetch(
        &self,
        input: ProjectPictureInput,
        _: &Budget,
    ) -> Result<Option<Picture>, Halt<Infallible>> {
        let project = input.repository_path.granted().ok();
        Ok(project.and_then(|project| picture_of(&project)))
    }
}
