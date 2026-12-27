//! Whether what an agent asks for goes this one time, is refused or waits for the person: [`judge`],
//! asked with the mandate of the turn and the facts its holder read. It reads nothing itself and
//! fails closed: a field it cannot read, a tool or a kind it does not know, a fact nobody can tell,
//! and nothing goes. [`tool_table`] has the one line of each tool.

#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod built_in;
mod facts;
mod file_filter;
mod hosted;
mod judge;
mod mandate;
mod opened_folders;
mod talk_call;
mod tool_table;
mod verdict;
mod written_files;

pub use actor_kit::Known;
pub use built_in::{BuiltInCall, ListedAs};
pub use facts::{AgentRuns, CardSlot, Copies, Fact, JudgeFacts, Placed, TurnRemovals, Undo};
pub use file_filter::{SECRET_FRAGMENTS, SECRET_WORDS};
pub use hosted::{HostedCall, PlainCommand, Review, ToolName};
pub use judge::{Call, REMOVALS_WITHOUT_CARD, judge, turns_on};
pub use mandate::{
    Asking, Mandate, Narrowing, StartedBy, TurnId, TurnStart, TurnTools, Within, Work,
};
pub use opened_folders::OpenedFolders;
pub use talk_call::{
    AgentAsks, CallDoes, REGISTERED_SERVER, ServerFrom, TalkCall, TalkRuling, tools_open_in_a_talk,
};
pub use tool_table::Arguments;
pub use verdict::{Allowed, Because, JudgedAllow, ReadIn, Refusal, Verdict};

use serde_json::Value;

/// The argument that names a file or a folder differs with the tool.
const PATH_ARGUMENTS: [&str; 6] = [
    "file_path",
    "filePath",
    "rootPath",
    "root_path",
    "path",
    "targetPath",
];

/// The arguments that name a file or a folder.
pub fn path_arguments(arguments: &Arguments) -> impl Iterator<Item = &Value> {
    PATH_ARGUMENTS
        .iter()
        .filter_map(|name| arguments.get(*name))
}

/// The first path the arguments name in words.
pub fn first_path(arguments: &Arguments) -> Option<&str> {
    path_arguments(arguments)
        .filter_map(Value::as_str)
        .find(|path| !opened_folders::trimmed(path).is_empty())
}

/// Every path a read names must lie in an opened folder.
pub(crate) fn reads_stay_inside(arguments: &Arguments, opened: &OpenedFolders) -> bool {
    path_arguments(arguments).all(|path| path.as_str().is_some_and(|path| opened.hold(path)))
}
