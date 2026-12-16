//! The plan for absorbing a rules document into typed vault nodes. See `README.md`.

mod absorption_plan;
mod injection_scan;
mod section_class;
mod sections;
mod slim_pointer;
mod slug_choice;

pub use absorption_plan::{AbsorptionPlan, Action, PlanSummary, PlannedSection, plan_absorption};
pub use injection_scan::{InjectionScan, scan_for_injection};
pub use section_class::{Category, SectionClass, classify_section};
pub use sections::{DocumentSections, RawSection, split_document};
pub use slim_pointer::slim_pointer;
pub use slug_choice::slugify;

/// The characters JavaScript's `\s` matches, as the body of a regex class.
pub(crate) const JS_SPACE: &str = r"\t\n\x0B\x0C\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}";
