//! The two lists the Library opens on: the wiki pages by group, and the table of source folders.

mod recorded_date;
mod source_groups;
mod source_table;
mod wiki_facts;
mod wiki_index;

pub use recorded_date::{ReaderClock, recorded_instant_ms};
pub use source_groups::{
    SourceGroup, SourceGroupKey, SourceGrouping, SourceGroups, SourceRow, SourceState, SourcesShape,
};
pub use source_table::{SourceSort, SourceSortColumn, SourceTableRow, source_table};
pub use wiki_facts::{
    AgentFinding, AgentFindings, SourceDoubt, WriteUpLink, agent_findings, source_doubts,
};
pub use wiki_index::{WikiEntry, WikiGroup, WikiGroupView, WikiIndex, WikiPage, WikiReason};

use std::borrow::Cow;

use icu_normalizer::ComposingNormalizerBorrowed;

/// The composed form of a name, which is how a folder walk names files.
fn composed(text: &str) -> Cow<'_, str> {
    if text.is_ascii() {
        return Cow::Borrowed(text);
    }
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}
