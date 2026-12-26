//! What a round may do. Nobody waits at its terminal, so a call goes or is refused and none is a question.

use std::path::{Path, PathBuf};

use agent_talk::WhyHeldBack;
use confined_files::{is_within, segments_below, where_it_leads};
use serde_json::Value;
use terminal_host::{CallToJudge, Goes};
use turn_judge::{CallDoes, ServerFrom, TalkCall, TalkRuling, path_arguments};

use crate::claude_calls::{text_after, written_file};
use crate::library::page_write_judgement::a_round_may_leave;
use crate::turn_keeper::{TextThere, text_there};

use super::operations::RoundChanges;

const OF_A_SERVER: &str = "mcp__";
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

pub(super) struct RoundRules {
    vault: String,
    may_change: RoundChanges,
}

impl RoundRules {
    pub(super) fn of(vault: &str, may_change: RoundChanges) -> Self {
        let vault = vault.to_owned();
        Self { vault, may_change }
    }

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
            TalkRuling::LeftToTheAgent if call.tool.starts_with(OF_A_SERVER) => {
                of_it.server_from == ServerFrom::TheRun
            }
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
        if READS_OF_ANOTHER_PLACE.contains(&call.tool) {
            return false;
        }
        let from = call.folder.map_or(vault.as_path(), Path::new);
        let is_below = |named: &str| {
            let lands = where_it_leads(&from.join(named));
            !named.starts_with('~') && lands.is_some_and(|lands| is_within(&vault, &lands))
        };
        let pattern = call.input.get("pattern").and_then(Value::as_str);
        let stays = |pattern: &str| {
            let names = pattern.split(['/', '\\', '{', ',']);
            !pattern.starts_with(['/', '~', '\\']) && !names.into_iter().any(|name| name == "..")
        };
        is_below(".")
            && path_arguments(call.input).all(|path| path.as_str().is_some_and(is_below))
            && (call.tool != "Glob" || pattern.is_some_and(stays))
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
            Some("sources") => self.may_change == RoundChanges::PagesAndSources && place.len() > 1,
            _ => false,
        }
    }

    /// A draft that fits the contract of the wiki.
    fn fits(&self, call: &CallToJudge<'_>, page: &str) -> bool {
        let now = match text_there(Path::new(&self.vault), page) {
            TextThere::NotRead => return false,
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
