//! An automation is a Markdown file in the folder (`docs/specs/2026-12-05-block-automations.md`):
//! its frontmatter holds the title, the blocks and the lines between them; its body holds the
//! instruction of each AI step under a `## <id>` heading. This crate reads that file, judges it for
//! an organization folder or a codebase folder, lays its blocks out in order, gives the parts of
//! the sentence a screen words, and writes it back. Whether an automation is switched on, and
//! whether a send is allowed on this computer, are not in the file.

mod blocks;
mod fetch_address;
mod file_names;
mod file_read;
mod file_write;
mod folder;
mod judge;
mod layout_order;
mod ready_made;
mod refusal;
mod sentence;
mod structure;
mod values;

pub use blocks::{
    AiStep, Block, BranchTest, Connect, DayOfWeek, MakeWhat, ReadWhat, ResultShape, Schedule,
    StartWhen, Step, StepKind, TimeOfDay, MOST_DAYS_AHEAD, MOST_ITEMS, MOST_TRIES,
};
pub use file_names::{
    is_branch_name, is_segment, FileName, WritableFolder, FILE_NAME_MAX_CHARS, WRITABLE_ROOT,
};
pub use file_read::FRONTMATTER_MAX_BYTES;
pub use file_write::write_automation;
pub use folder::{
    read_automations, Answer, AutomationListing, ListedAutomation, AUTOMATIONS_DIR,
    AUTOMATION_FILE_MAX_BYTES, MOST_AUTOMATIONS_LISTED, MOST_REFUSALS_PER_FILE,
};
pub use judge::{judge, Automation, Line, MOST_BLOCKS};
pub use layout_order::{layout_order, LayoutOrder};
pub use ready_made::{ready_made, ready_made_text, ReadyMadeLanguage};
pub use refusal::{Exit, Field, Refusal, Unreadable};
pub use sentence::{
    sentence_parts, AiStepPart, BranchPart, ReadPart, SendTo, SentenceParts, StartPart, WayPart,
};
pub use values::{BlockId, FolderKind, FolderPath, Text, TextPart};
