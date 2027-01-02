//! What an agent says at the end of its work, in the form Atlas asked it for.

use atlas_contract::wire;

/// An answer that ends in a report, as a person is shown it: the report apart from the other words.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct WithReport {
    /// All the other words, with what may be a secret masked.
    pub others: String,
    pub report: Report,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Report {
    pub did: Section,
    pub decided: Section,
    pub left_out: Section,
    pub not_checked: Section,
    pub whole: Whole,
}

/// Whether all of it is here. The agent's terminal has the rest.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Whole {
    Yes,
    No,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Section {
    Told {
        lines: Vec<ReportLine>,
    },
    /// The agent says that there is nothing.
    SaidNone,
    /// The heading is missing or empty. That is no word that there is nothing.
    NotSaid,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportLine {
    pub text: String,
    /// In the order of the text. That it is there, or changed, nobody checked.
    pub names: Vec<Named>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Named {
    /// Written in backticks, with a folder or an ending, as a path of the repository.
    File { path: String },
    /// Written as `[[concept]]`.
    Concept { concept: String },
}
