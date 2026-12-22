//! The programs running outside every session, by name.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProgramSum {
    pub(crate) count: u32,
    pub(crate) cpu_cores: Option<f64>,
    pub(crate) memory_bytes: u64,
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsideProgram {
    pub(crate) name: String,
    #[serde(flatten)]
    pub(crate) sum: ProgramSum,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for OutsideProgram {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("OutsideProgram")
            .field("sum", &self.sum)
            .finish_non_exhaustive()
    }
}

/// A program under an agent program the page did not send is left out.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OutsidePrograms {
    /// Largest memory first, at most 40.
    pub(crate) programs: Vec<OutsideProgram>,
    /// Those past 40 as one sum; `None` when none.
    pub(crate) rest: Option<ProgramSum>,
}
