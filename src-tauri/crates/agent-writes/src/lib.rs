//! Whether one read or write an agent asks for in a vault goes without a card, for the built-in agent
//! and the hosted ones. It reads no disk and fails closed: a field it cannot read, a tool or a kind it
//! does not know, and the person is asked. [`tool_table`] has the one line of each tool.
//!
//! The page still lets three requests of a hosted agent through by itself: a read in the vault
//! (`permission-answer.ts`), a lookup in the code folder (`code-folder-read.ts`) and an edit in a fix's
//! own worktree (`fix-worktree-edit.ts`).

#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod built_in;
mod facts;
mod hosted;
mod opened_folders;
mod tool_table;
mod written_files;

pub use built_in::{Because, ToolCall, WriteVerdict};
pub use facts::{Asking, Copies, Undo};
pub use hosted::{
    HostedRequest, HostedVerdict, Placed, REMOVALS_WITHOUT_CARD, Review, ToolName, TurnRemovals,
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

/// Every path a read names must lie in an opened folder.
pub(crate) fn reads_stay_inside(arguments: &Arguments, opened: &OpenedFolders) -> bool {
    path_arguments(arguments).all(|path| path.as_str().is_some_and(|path| opened.hold(path)))
}
