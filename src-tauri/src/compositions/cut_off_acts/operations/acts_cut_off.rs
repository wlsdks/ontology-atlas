use std::path::Path;
use std::time::Duration;

use act_door::{Failure, Unended};
use atlas_contract::{
    Budget, Count, DoorCode, Fetch, Fetches, Halt, Millis, Operation, Text, wire,
};
use serde_json::Value;

use crate::compositions::cut_off_acts::reads::Reads;

pub(crate) struct ActsCutOff;

const LONGEST_PATH: usize = 4096;

/// A folder is asked for its grant only as the read runs, off the thread that decodes this.
#[wire(input)]
pub(crate) struct ProjectFolder(Text<LONGEST_PATH>);

/// The folders of the open project, in any part of their repositories.
#[wire(input)]
pub(crate) struct ActsCutOffInput {
    open_folder: Option<ProjectFolder>,
    code_folder: Option<ProjectFolder>,
}

#[wire(output)]
pub(crate) struct ActLineId(String);

/// A change with a line in the act log and no ending. Nothing here says that it had begun.
#[wire(output)]
pub(crate) struct CutOffAct {
    /// With `n`, which line it is.
    id: ActLineId,
    n: Count,
    /// As the log spells it: an act this Atlas may no longer have.
    act: String,
    at_ms: Millis,
    /// The short name of what it was to change, or its port as `:5173`, where its line holds one.
    on: Option<String>,
    is_of_a_newer_atlas: bool,
    /// Null where its line does not say in which repository it was, or that folder cannot be asked.
    in_open_folder: Option<bool>,
    in_code_folder: Option<bool>,
}

impl Operation for ActsCutOff {
    const NAME: &'static str = "acts_cut_off";
    const SUMMARY: &'static str =
        "The changes Atlas has no ending for: it closed before it could record one.";
}

impl Fetch for ActsCutOff {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = ActsCutOffInput;
    type Output = Vec<CutOffAct>;
    type Failure = DoorCode;
}

impl Fetches<ActsCutOff> for Reads {
    fn fetch(
        &self,
        project: ActsCutOffInput,
        _: &Budget,
    ) -> Result<Vec<CutOffAct>, Halt<DoorCode>> {
        let unended = self.door.unended().map_err(|failure| {
            Halt::Refused(match failure {
                Failure::Door { code, .. } => code,
                _ => DoorCode::AtlasDefect,
            })
        })?;
        let [open, code] = [project.open_folder, project.code_folder]
            .map(|folder| folder.and_then(|folder| (self.granted)(folder.0.as_str())));
        let told = |line| CutOffAct::told(line, open.as_deref(), code.as_deref());
        Ok(unended.into_iter().map(told).collect())
    }
}

impl CutOffAct {
    fn told(line: Unended, open: Option<&Path>, code: Option<&Path>) -> Self {
        let [in_open_folder, in_code_folder] =
            [open, code].map(|folder| line.is_in_repository_of(folder?));
        let named =
            ["branch", "folder", "name"].map(|key| line.will.get(key).and_then(Value::as_str));
        let on = named.into_iter().flatten().next().map(str::to_string);
        let port = || Some(format!(":{}", line.will.get("port")?.as_u64()?));
        let on = on.or_else(port);
        Self {
            id: ActLineId(line.id),
            n: Count::of(line.n),
            act: line.act,
            at_ms: Millis::of(u64::try_from(line.at).unwrap_or_default()),
            on,
            is_of_a_newer_atlas: line.is_of_a_newer_atlas,
            in_open_folder,
            in_code_folder,
        }
    }
}

#[cfg(test)]
#[path = "acts_cut_off_tests.rs"]
mod tests;
