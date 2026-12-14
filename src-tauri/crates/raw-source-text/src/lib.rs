//! The text of a raw vault source cut into the units a wiki citation names. See `README.md`.

mod citable_unit;
mod docx_units;
mod heading_slug;
mod markup_scan;
mod office_xml;
mod plain_units;
mod read_units;
mod source_format;
mod source_outline;
mod source_passage;
mod source_reply;
mod unit_sink;
mod unit_window;
mod units_error;
mod whole_source;
mod xlsx_units;
mod zip_archive;

pub use citable_unit::{Unit, UnitKind, UnitPlace};
pub use office_xml::{PartStop, StopReason};
pub use read_units::{read_units, CitableUnits};
pub use source_format::SourceFormat;
pub use source_outline::{read_source_outline, OutlineHeading, OutlineSheet, SourceOutline};
pub use source_passage::{read_source_passage, PassageState, SourcePassage};
pub use source_reply::{
    refuse_past_limit, reply_for, SourceFile, SourceRefusal, SourceReply, SOURCE_MAX_BYTES,
};
pub use unit_window::{UnitWindow, DEFAULT_UNIT_LIMIT, MAX_UNIT_LIMIT, MAX_WINDOW_CHARS};
pub use units_error::UnitsError;
pub use whole_source::{
    read_whole_source, WholeSource, WHOLE_READ_MAX_BYTES, WHOLE_READ_MAX_UNITS,
};
pub use zip_archive::{ArchiveFault, UNPACK_BUDGET_BYTES};
