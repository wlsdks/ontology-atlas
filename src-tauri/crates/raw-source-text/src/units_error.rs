//! Why a source that is a DOCX or an XLSX could not be cut into units: the file is not what its
//! extension says, or it asks for more than one read gives.

use crate::whole_source::{WHOLE_READ_MAX_BYTES, WHOLE_READ_MAX_UNITS};
use crate::zip_archive::{ArchiveFault, UNPACK_BUDGET_BYTES};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum UnitsError {
    #[error("{0}")]
    Archive(#[from] ArchiveFault),
    #[error(
        "the row `{anchor}` holds more than {UNPACK_BUDGET_BYTES} characters, the most one read unpacks"
    )]
    RowPastBudget { anchor: String },
    #[error(
        "it holds more than {WHOLE_READ_MAX_UNITS} units or {WHOLE_READ_MAX_BYTES} bytes of text, the most one whole read keeps"
    )]
    WholePastBudget,
    #[error(
        "it holds more than {WHOLE_READ_MAX_UNITS} units, or more text than a search takes from a file of its size"
    )]
    SearchPastLimit,
    #[error("the part `{part}` is missing from it")]
    MissingPart { part: &'static str },
}

impl UnitsError {
    /// The file is sound and holds more text than the read asked for gives; otherwise it is damaged.
    pub fn is_too_much(&self) -> bool {
        match self {
            Self::WholePastBudget
            | Self::SearchPastLimit
            | Self::RowPastBudget { .. }
            | Self::Archive(ArchiveFault::PastUnpackBudget { .. }) => true,
            Self::Archive(_) | Self::MissingPart { .. } => false,
        }
    }
}
