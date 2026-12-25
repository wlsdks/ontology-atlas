//! Whether one read or write an agent asks for in a vault goes without a card, for the built-in agent
//! and the hosted ones. It reads no disk and fails closed: a field it cannot read, a tool or a kind it
//! does not know, and the person is asked. [`tool_table`] has the one line of each tool.

#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod built_in;
mod facts;
mod file_filter;
mod hosted;
mod opened_folders;
mod tool_table;
mod written_files;

pub use built_in::{Because, ToolCall, WriteVerdict};
pub use facts::{Asking, Copies, Undo};
pub use file_filter::{SECRET_FRAGMENTS, SECRET_WORDS};
pub use hosted::{
    HostedRequest, HostedVerdict, Placed, PlainCommand, REMOVALS_WITHOUT_CARD, ReadIn, Review,
    ToolName, TurnRemovals,
};
pub use opened_folders::OpenedFolders;
pub use tool_table::Arguments;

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

pub(crate) fn path_arguments(arguments: &Arguments) -> impl Iterator<Item = &Value> {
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
