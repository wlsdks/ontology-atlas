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
    AiStep, Block, BranchTest, Connect, DayOfWeek, MOST_DAYS_AHEAD, MOST_ITEMS, MOST_TRIES,
    MakeWhat, ReadWhat, ResultShape, Schedule, StartWhen, Step, StepKind, TimeOfDay,
};
pub use file_names::{
    FILE_NAME_MAX_CHARS, FileName, WRITABLE_ROOT, WritableFolder, is_branch_name, is_segment,
};
pub use file_read::FRONTMATTER_MAX_BYTES;
pub use file_write::write_automation;
pub use folder::{
    AUTOMATION_FILE_MAX_BYTES, AUTOMATIONS_DIR, Answer, AutomationListing, ListedAutomation,
    MOST_AUTOMATIONS_LISTED, MOST_REFUSALS_PER_FILE, read_automations,
};
pub use judge::{Automation, Line, MOST_BLOCKS, judge};
pub use layout_order::{LayoutOrder, layout_order};
pub use ready_made::{ReadyMadeLanguage, ready_made, ready_made_text};
pub use refusal::{Exit, Field, Refusal, Unreadable};
pub use sentence::{
    AiStepPart, BranchPart, ReadPart, SendTo, SentenceParts, StartPart, WayPart, sentence_parts,
};
pub use values::{BlockId, FolderKind, FolderPath, Text, TextPart};
