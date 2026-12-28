use std::time::Duration;

use agent_programs::codex_models::{OfferedModel, OfferedModels};
use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};

use super::talk_open::{ModelId, StandInModel, TalkProgram};
use crate::compositions::task_asks::codex_models::Wants;
use crate::compositions::task_asks::reads::Reads;
use crate::vault::AskedVault;

pub(crate) struct TalkModels;

#[wire(input)]
pub(crate) struct TalkModelsInput {
    program: TalkProgram,
    /// The settings that name a model may be of the folder.
    folder: AskedVault,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TalkModel {
    id: ModelId,
    name: String,
    /// How long it can think, by the program's own words, the shortest first. Empty where it told none.
    efforts: Vec<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TalkModelsOffered {
    /// Those a person picks from, in the program's own order.
    models: Vec<TalkModel>,
    /// The one that answers where nobody picks any. `None` where the program did not say.
    answers: Option<TalkModel>,
    /// Where that is not the one the person's settings name, as the account does not have it.
    stands_in: Option<StandInModel>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkModelsFailure {
    NoFolder,
    /// The program is not here, answered nothing in time, or runs on models of another maker.
    NotTold,
}

#[lists_codes]
impl FailureCode for TalkModelsFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoFolder => "talk-models-no-folder",
            Self::NotTold => "talk-models-not-told",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoFolder => FailureClass::Changed,
            Self::NotTold => FailureClass::Outside,
        }
    }
}

impl Operation for TalkModels {
    const NAME: &'static str = "talk_models";
    const SUMMARY: &'static str =
        "Which models the program of a conversation offers the account it is signed in with.";
}

impl Fetch for TalkModels {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = TalkModelsInput;
    type Output = TalkModelsOffered;
    type Failure = TalkModelsFailure;

    fn subject(input: &TalkModelsInput) -> Option<Subject> {
        Some(input.folder.subject())
    }
}

impl Fetches<TalkModels> for Reads {
    fn fetch(
        &self,
        input: TalkModelsInput,
        _: &Budget,
    ) -> Result<TalkModelsOffered, Halt<TalkModelsFailure>> {
        let folder = input.folder.granted();
        let folder = folder.map_err(|_| Halt::Refused(TalkModelsFailure::NoFolder))?;
        let offered = self
            .app
            .models_of(input.program, &folder.into_path(), Wants::AsItIsNow);
        let offered = offered.ok_or(Halt::Refused(TalkModelsFailure::NotTold))?;
        Ok(TalkModelsOffered::of(&offered))
    }
}

impl TalkModelsOffered {
    fn of(offered: &OfferedModels) -> Self {
        let told = |model: &OfferedModel| TalkModel {
            id: ModelId(model.id.clone()),
            name: model.name.clone(),
            efforts: model.efforts.clone(),
        };
        let listed = offered.models.iter().filter(|model| !model.is_unlisted);
        let named = offered.named.as_deref();
        let stands_in = named.and_then(|named| StandInModel::of(offered, named));
        let answers = offered
            .models
            .iter()
            .find(|model| match (named, &stands_in) {
                (Some(named), None) => model.id == named,
                _ => model.is_default,
            });
        Self {
            models: listed.map(told).collect(),
            answers: answers.map(told),
            stands_in,
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "talk_models_tests.rs"]
mod tests;
