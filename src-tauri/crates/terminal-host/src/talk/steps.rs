use agent_talk::program::{TalkProgram, ToolGiven};
use agent_talk::{Brief, HelperAgent, Step, Wanted};
use serde_json::{Map, Value};

use crate::work_folder::WorkFolder;

/// What of a run its reports are read by.
pub(super) struct OfRun {
    pub(super) program: &'static dyn TalkProgram,
    pub(super) folder: WorkFolder,
    /// The name Atlas's server has in this run alone. `None` where the run was handed none.
    pub(super) atlas_server: Option<String>,
    /// Until it was heard of, or is known to have never begun.
    pub(super) begins: Option<Begins>,
    pub(super) offers: Offers,
}

/// Whether the person may answer a question with what the program offers beside it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Offers {
    ArePassedOn,
    /// They stand in the terminal, as those of a task do.
    AreLeftOut,
}

/// How a run was to begin whose opener is told where it never did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Begins {
    Anew,
    GoesOn,
}

impl OfRun {
    /// A name can be taken by a server somebody else set up. Where the program says the server is from decides.
    pub(super) fn is_atlas(&self, tool: &str, is_of_the_run: bool) -> bool {
        is_of_the_run && self.is_named_as_atlas(tool)
    }

    fn is_named_as_atlas(&self, tool: &str) -> bool {
        let server = self.atlas_server.as_deref();
        server.is_some_and(|server| self.program.is_tool_of(tool, server))
    }

    pub(super) fn step(
        &self,
        tool: &str,
        input: &Map<String, Value>,
        is_of_the_run: bool,
        helper: Option<HelperAgent>,
    ) -> Step {
        let given = ToolGiven {
            tool,
            input,
            places: &|file| self.folder.name(file),
        };
        let step = self
            .program
            .step(&given, self.is_atlas(tool, is_of_the_run));
        Step { helper, ..step }
    }

    pub(super) fn wanted(&self, tool: &str, input: &Map<String, Value>) -> Option<Wanted> {
        wanted(self.program, tool, input, &self.folder)
    }
}

pub(super) fn wanted(
    program: &dyn TalkProgram,
    tool: &str,
    input: &Map<String, Value>,
    folder: &WorkFolder,
) -> Option<Wanted> {
    program.wanted(&ToolGiven {
        tool,
        input,
        places: &|file| folder.name(file),
    })
}

pub(super) fn brief(what: &Wanted, step: impl FnOnce() -> Step) -> Brief {
    match what {
        Wanted::Plan { plan } => Brief::Plan { plan: plan.clone() },
        Wanted::Choice { questions } => Brief::Choice {
            questions: questions.clone(),
        },
        _ => Brief::Leave { step: step() },
    }
}

#[cfg(test)]
#[path = "tool_words_tests.rs"]
mod tool_words_tests;

#[cfg(test)]
mod tests {
    use agent_programs::ClaudeCode;
    use agent_talk::Does;
    use serde_json::json;

    use super::*;

    #[test]
    fn only_the_name_of_this_very_run_makes_a_tool_atlas_s() {
        let of = |atlas_server: Option<&str>, tool: &str| {
            let folder = WorkFolder::of(std::path::Path::new("/work"));
            let atlas_server = atlas_server.map(str::to_owned);
            OfRun {
                program: &ClaudeCode,
                folder,
                atlas_server,
                begins: None,
                offers: Offers::AreLeftOut,
            }
            .is_named_as_atlas(tool)
        };
        let ours = Some("atlas-vault-0f3a");
        assert!(of(ours, "mcp__atlas-vault-0f3a__add_concept"));
        for other in [
            "mcp__atlas-vault__add_concept",
            "mcp__atlas-vault-0f3a",
            "mcp__atlas-vault-0f3a__",
            "mcp__atlas-vault-0f3ab__add_concept",
            "atlas-vault-0f3a__add_concept",
            "Edit",
        ] {
            assert!(!of(ours, other), "{other}");
        }
        assert!(!of(None, "mcp__atlas-vault__add_concept"));
    }

    #[test]
    fn an_edit_of_every_place_and_a_whole_file_are_not_counted() {
        let run = OfRun {
            program: &ClaudeCode,
            folder: WorkFolder::of(std::path::Path::new("/work")),
            atlas_server: None,
            begins: None,
            offers: Offers::AreLeftOut,
        };
        let edit = json!({
            "file_path": "/work/a", "old_string": "a", "new_string": "b", "replace_all": true
        });
        let write = json!({ "file_path": "/work/b", "content": "a" });
        for (tool, input, file) in [("Edit", edit, "a"), ("Write", write, "b")] {
            let step = run.step(tool, input.as_object().unwrap(), false, None);
            assert!(step.changed.is_none() && step.does == Does::Change);
            assert_eq!(step.files, [file]);
        }
    }
}
