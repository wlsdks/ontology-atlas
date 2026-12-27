//! What a round may do. Nobody waits at its terminal, so a call goes or is refused and none is a question.

use std::path::{Path, PathBuf};

use agent_talk::WhyHeldBack;
use confined_files::{names_agent_instructions, segments_below, where_it_leads};
use serde_json::{Map, Value};
use terminal_host::{CallToJudge, Goes};
use turn_judge::{CallDoes, ServerFrom, TalkCall, TalkRuling, path_arguments};

use crate::claude_calls::{text_after, written_file};
use crate::library::page_write_judgement::{a_round_may_leave, is_from_a_service};
use crate::turn_keeper::{TextThere, text_there};

use super::operations::RoundChanges;
use super::service_tool::ServiceTool;

pub(super) const OF_A_SERVER: &str = "mcp__";
/// They look at nothing in the folder: at the web, at what the person would say, or at a server's own files.
const READS_OF_ANOTHER_PLACE: [&str; 7] = [
    "WebFetch",
    "WebSearch",
    "AskUserQuestion",
    "EnterPlanMode",
    "ExitPlanMode",
    "ListMcpResourcesTool",
    "ReadMcpResourceTool",
];

const HELPERS: [&str; 2] = ["Agent", "Task"];
/// Any other may put it in a folder of its own, or make it one that a file of the folder describes.
const OF_A_PLAIN_HELPER: [&str; 3] = ["description", "prompt", "model"];

fn is_a_plain_helper(input: &Map<String, Value>) -> bool {
    input
        .keys()
        .all(|name| OF_A_PLAIN_HELPER.contains(&name.as_str()))
}

fn is_gits_own(part: &str) -> bool {
    part.eq_ignore_ascii_case(".git")
}

/// Whether a pattern of file names finds none above the folder it is looked for in, and none that is hidden.
fn stays_below(pattern: &str) -> bool {
    let parts = pattern.split(['/', '\\', ',']);
    let mut parts = parts.map(|part| part.trim_start_matches(['{', '!']));
    !pattern.starts_with(['/', '~', '\\'])
        && parts.all(|part| part == "." || !part.starts_with(['.', '[', '?', '/']))
}

pub(super) struct RoundRules {
    pub(super) vault: String,
    pub(super) may_change: RoundChanges,
    /// The folder of the code that the map is of.
    pub(super) code: Option<PathBuf>,
    /// As the person calls them.
    pub(super) connectors: Vec<String>,
}

impl RoundRules {
    /// `ruling`: what is let go of Atlas's own tools. `lands`: where the file is that the call writes.
    pub(super) fn goes(
        &self,
        call: &CallToJudge<'_>,
        of_it: &TalkCall<'_>,
        ruling: TalkRuling,
        lands: Option<&Path>,
    ) -> Goes {
        let is_of_the_round = match ruling {
            TalkRuling::HeldBack(why) => return Goes::No(why),
            TalkRuling::Goes => of_it.does() == CallDoes::Reads,
            TalkRuling::Asks => false,
            TalkRuling::LeftToTheAgent
                if call.tool.starts_with(OF_A_SERVER)
                    && of_it.server_from == ServerFrom::TheRun =>
            {
                if !self.reads_a_service(call) {
                    return Goes::No(WhyHeldBack::NotARead);
                }
                true
            }
            TalkRuling::LeftToTheAgent if call.tool.starts_with(OF_A_SERVER) => false,
            TalkRuling::LeftToTheAgent => match of_it.does() {
                CallDoes::Reads => self.reads_the_folder(call),
                CallDoes::Writes => lands.is_some_and(|lands| self.may_leave(call, lands)),
                CallDoes::WritesItsPlan | CallDoes::Runs | CallDoes::NotKnown => false,
            },
        };
        if is_of_the_round {
            Goes::Unasked
        } else {
            Goes::No(WhyHeldBack::NotOfTheRound)
        }
    }

    fn folder(&self) -> Option<PathBuf> {
        where_it_leads(Path::new(&self.vault))
    }

    fn reads_the_folder(&self, call: &CallToJudge<'_>) -> bool {
        let Some(vault) = self.folder() else {
            return false;
        };
        if READS_OF_ANOTHER_PLACE.contains(&call.tool)
            || (HELPERS.contains(&call.tool) && !is_a_plain_helper(call.input))
        {
            return false;
        }
        let from = call.folder.map_or(vault.as_path(), Path::new);
        let code = self.code.as_deref().and_then(where_it_leads);
        let roots = [Some(&vault), code.as_ref()];
        let is_read = |named: &str| {
            let lands = where_it_leads(&from.join(named));
            let below = |lands: &Path| {
                let mut roots = roots.into_iter().flatten();
                roots.find_map(|root| segments_below(root, lands))
            };
            let below = lands.as_deref().and_then(below);
            !named.starts_with('~')
                && below.is_some_and(|parts| !parts.iter().any(|part| is_gits_own(part)))
        };
        let notebook = call.input.get("notebook_path");
        let mut paths = path_arguments(call.input).chain(notebook);
        let pattern = |name: &str| call.input.get(name).map(Value::as_str);
        let of_names = [
            pattern("glob"),
            (call.tool == "Glob").then(|| pattern("pattern").flatten()),
        ];
        is_read(".")
            && paths.all(|path| path.as_str().is_some_and(is_read))
            && of_names
                .into_iter()
                .flatten()
                .all(|pattern| pattern.is_some_and(stays_below))
    }

    fn reads_a_service(&self, call: &CallToJudge<'_>) -> bool {
        ServiceTool::of(call.tool, &self.connectors)
            .is_some_and(|tool| tool.says_that_it_only_reads())
    }

    fn may_leave(&self, call: &CallToJudge<'_>, lands: &Path) -> bool {
        let Some(vault) = self.folder() else {
            return false;
        };
        let Some(place) = segments_below(&vault, lands) else {
            return false;
        };
        // Through a link it would land under another name than the one that was judged.
        let named = written_file(call.tool, call.input);
        let as_named = named.map(|file| call.folder.map_or(vault.as_path(), Path::new).join(file));
        let stands_as_named = as_named.is_some_and(|file| {
            [Path::new(&self.vault), vault.as_path()]
                .iter()
                .any(|root| {
                    file.strip_prefix(root)
                        .is_ok_and(|rest| vault.join(rest) == lands)
                })
        });
        if !stands_as_named {
            return false;
        }
        match place.first().map(AsRef::as_ref) {
            Some("wiki") => {
                self.may_change != RoundChanges::Nothing && self.fits(call, &place.join("/"))
            }
            Some("sources") => {
                self.may_change == RoundChanges::PagesAndSources && self.is_a_copy(&place)
            }
            _ => false,
        }
    }

    /// Whether a service's document may stand there: over an earlier copy of one, or where nothing stands. Of
    /// anything else that was there before, nothing would be left.
    fn is_a_copy(&self, place: &[String]) -> bool {
        let Some(stem) = place.last().and_then(|file| file.strip_suffix(".md")) else {
            return false;
        };
        if place.len() < 2
            || place.iter().any(|part| part.starts_with('.'))
            || names_agent_instructions(stem)
        {
            return false;
        }
        match text_there(Path::new(&self.vault), &place.join("/")) {
            TextThere::Bytes(_) | TextThere::NotRead => false,
            TextThere::NoFile => true,
            TextThere::Text(now) => is_from_a_service(&now),
        }
    }

    /// A draft that fits the contract of the wiki.
    fn fits(&self, call: &CallToJudge<'_>, page: &str) -> bool {
        let now = match text_there(Path::new(&self.vault), page) {
            TextThere::Bytes(_) | TextThere::NotRead => return false,
            TextThere::NoFile => None,
            TextThere::Text(text) => Some(text),
        };
        let left = text_after(call.tool, call.input, now.as_deref());
        left.is_some_and(|left| a_round_may_leave(&self.vault, page, now.as_deref(), &left))
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "round_judge_tests.rs"]
mod tests;
