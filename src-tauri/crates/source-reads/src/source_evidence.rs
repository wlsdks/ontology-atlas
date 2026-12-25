//! The rows a call's selectors ask for, held to the text one call may carry.

use std::collections::HashSet;
use std::sync::Arc;

use confined_files::SourceRoot;
use repository_survey::Survey;

use crate::path_policy::ignored_names;
use crate::read_environment::ReadEnvironment;
use crate::read_one::{CallBudget, read_one};
use crate::refusal_reason::RefusalReason;
use crate::selector::{ReadTarget, SourceReadSelector};
use crate::source_row::{AskedFor, SourceEvidence, SourceRow};

/// The source text all the reads of one call may carry together; an outline draws on none of it,
/// because the answer is held to its own size.
pub const AGGREGATE_TEXT_BYTES: usize = 32 * 1024;

/// What one call reads, and what its caller already knows of the repository.
pub struct ReadRequest<'a> {
    pub root: &'a SourceRoot,
    pub selectors: &'a [SourceReadSelector],
    /// Names the caller leaves out, besides the ones no read serves.
    pub ignore: &'a [String],
    /// The folder of the map being built, `/`-separated below the root: no code of the product.
    pub vault_exclusion: Option<String>,
    /// A survey of this root, asked the same way, that is still true. Without one, a symbol read
    /// walks the repository.
    pub current_survey: &'a dyn Fn() -> Option<Arc<Survey>>,
    /// Asked before each selector: once it answers true the rows made so far are returned and no
    /// more are read, because nobody waits for the answer.
    pub cancelled: &'a dyn Fn() -> bool,
}

/// The rows the selectors ask for. A read the aggregate cannot hold is not returned, and named so a
/// later call can ask for it.
pub fn read_source_evidence(request: &ReadRequest<'_>) -> SourceEvidence {
    let ignore: HashSet<String> = ignored_names(request.ignore);
    let environment = ReadEnvironment::new(request, &ignore);
    let selectors = request.selectors;
    let mut evidence = SourceEvidence::default();
    for (index, selector) in selectors.iter().enumerate() {
        if (request.cancelled)() {
            break;
        }
        let budget = CallBudget {
            remaining_bytes: AGGREGATE_TEXT_BYTES.saturating_sub(evidence.total_returned_bytes),
            reads_left: selectors
                .iter()
                .skip(index)
                .filter(|candidate| candidate.target != ReadTarget::Outline)
                .count(),
        };
        let mut row = read_one(&environment, selector, budget);
        if let SourceRow::Read(read) = &row
            && evidence.total_returned_bytes + read.returned_bytes > AGGREGATE_TEXT_BYTES
        {
            row = SourceRow::Omitted {
                asked: AskedFor::of(selector),
                reason: RefusalReason::AggregateTextBudget,
            };
        }
        if let SourceRow::Read(read) = &row {
            evidence.total_returned_bytes += read.returned_bytes;
        }
        evidence.rows.push(row);
    }
    evidence
}
