use std::time::Duration;

use act_door::{Failure, Unended};
use atlas_contract::{Budget, Count, DoorCode, Fetch, Fetches, Halt, Millis, Operation, wire};
use serde_json::Value;

use crate::compositions::cut_off_acts::reads::Reads;

pub(crate) struct ActsCutOff;

#[wire(input)]
pub(crate) struct ActsCutOffInput {}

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
    fn fetch(&self, _: ActsCutOffInput, _: &Budget) -> Result<Vec<CutOffAct>, Halt<DoorCode>> {
        let unended = self.door.unended().map_err(|failure| {
            Halt::Refused(match failure {
                Failure::Door { code, .. } => code,
                _ => DoorCode::AtlasDefect,
            })
        })?;
        Ok(unended.into_iter().map(CutOffAct::from).collect())
    }
}

impl From<Unended> for CutOffAct {
    fn from(line: Unended) -> Self {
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
        }
    }
}

#[cfg(test)]
#[path = "acts_cut_off_tests.rs"]
mod tests;
