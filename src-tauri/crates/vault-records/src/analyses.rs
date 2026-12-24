//! `analyses/`: one file for each question an agent answered from the map, and for each decision a
//! person made about a finding. The page writes them
//! (`src/entities/analysis-record/lib/analysis-store.ts`); `analysis-archive-format` judges them, as
//! it does for agents.

use analysis_archive_format::{AnalysisRecord, NewestFiles, RecordFault, RecordKind, RecordValue};
use atlas_contract::{Count, Moment, wire};

use crate::fields::Word;
use crate::log::Pass;

/// As many files as the question a person looks at is compared with.
pub const FILES_TOLD: usize = 30;

/// The newest answers of a vault. The counts are of the files read, not of the whole archive.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Analyses {
    /// No question was answered here yet.
    Absent,
    Read {
        /// The newest first.
        runs: Vec<RecordedAnalysis>,
        /// Whether the archive holds files older than those read.
        has_older: bool,
        /// Files a newer Atlas wrote.
        newer: Count,
        /// Files that do not read, or no longer hold what they were stamped with.
        damaged: Count,
    },
}

/// One question and its answer.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedAnalysis {
    pub id: RecordedAnalysisId,
    pub created_at: Moment,
    pub mode: AnalysisMode,
    pub scope: RecordedScope,
    pub request: RecordedRequest,
    pub origin: RecordedOrigin,
    pub basis: RecordedBasis,
    /// In Markdown.
    pub answer: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedAnalysisId(String);

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnalysisMode {
    Meaning,
    Architecture,
}

impl Word for AnalysisMode {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("meaning", Self::Meaning),
        ("architecture", Self::Architecture),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedScope {
    pub project_slug: Option<String>,
    pub project_uid: Option<String>,
    pub target_slugs: Vec<String>,
}

/// What was asked, whole.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedRequest {
    pub id: TurnEventId,
    pub text: String,
}

/// A message of the conversation the answer came from.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnEventId(String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentSessionId(String);

/// The program that runs the agent, `claude-acp`.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentRuntimeId(String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedOrigin {
    pub surface: AnalysisSurface,
    pub runtime_id: AgentRuntimeId,
    pub session_id: Option<AgentSessionId>,
    pub user_event_id: TurnEventId,
    pub outcome: TurnOutcome,
}

/// Where it was asked.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnalysisSurface {
    Map,
    Analysis,
    Architecture,
}

impl Word for AnalysisSurface {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("map", Self::Map),
        ("analysis", Self::Analysis),
        ("architecture", Self::Architecture),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnOutcome {
    Completed,
    Cancelled,
    Failed,
}

impl Word for TurnOutcome {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("completed", Self::Completed),
        ("cancelled", Self::Cancelled),
        ("failed", Self::Failed),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedBasis {
    pub source_fingerprint: Option<String>,
}

impl Analyses {
    /// What `read` makes of `newest`, one file at a time.
    pub fn of(
        newest: NewestFiles,
        mut read: impl FnMut(&str) -> Result<AnalysisRecord, RecordFault>,
        mut is_out_of_time: impl FnMut() -> bool,
    ) -> Pass<Self> {
        if newest.is_empty() {
            return Pass::ToTheEnd(Self::Absent);
        }
        let has_older = newest.has_older();
        let mut runs = Vec::new();
        let (mut newer, mut damaged) = (0_u64, 0_u64);
        for name in newest.names() {
            if is_out_of_time() {
                return Pass::OutOfTime;
            }
            match read(&name) {
                Ok(record) if record.kind() == RecordKind::Review => {}
                Ok(record) => match run(&record) {
                    Some(told) => runs.push(told),
                    None => damaged += 1,
                },
                Err(RecordFault::Newer) => newer += 1,
                Err(RecordFault::Broken(_)) => damaged += 1,
            }
        }
        Pass::ToTheEnd(Self::Read {
            runs,
            has_older,
            newer: Count::of(newer),
            damaged: Count::of(damaged),
        })
    }
}

/// None for no record that passed its checks.
fn run(record: &AnalysisRecord) -> Option<RecordedAnalysis> {
    let (scope, request, origin) = (
        record.at("scope"),
        record.at("request"),
        record.at("origin"),
    );
    Some(RecordedAnalysis {
        id: RecordedAnalysisId(record.id().to_string()),
        created_at: Moment::parse(record.created_at())?,
        mode: AnalysisMode::of(record.text_of("mode"))?,
        scope: RecordedScope {
            project_slug: text(scope, "projectSlug"),
            project_uid: text(scope, "projectUid"),
            target_slugs: scope
                .get("targetSlugs")?
                .as_list()?
                .iter()
                .filter_map(|slug| slug.as_text().map(str::to_string))
                .collect(),
        },
        request: RecordedRequest {
            id: text(request, "id").map(TurnEventId)?,
            text: text(request, "text")?,
        },
        origin: RecordedOrigin {
            surface: word(origin, "surface")?,
            runtime_id: text(origin, "runtimeId").map(AgentRuntimeId)?,
            session_id: text(origin, "sessionId").map(AgentSessionId),
            user_event_id: text(origin, "userEventId").map(TurnEventId)?,
            outcome: word(origin, "outcome")?,
        },
        basis: RecordedBasis {
            source_fingerprint: text(record.at("basis"), "sourceFingerprint"),
        },
        answer: record.text_of("answer").to_string(),
    })
}

fn text(fields: &RecordValue, name: &str) -> Option<String> {
    fields.get(name)?.as_text().map(str::to_string)
}

fn word<W: Word>(fields: &RecordValue, name: &str) -> Option<W> {
    fields.get(name)?.as_text().and_then(W::of)
}

#[cfg(test)]
mod tests {
    use analysis_archive_format::record_of_file;
    use serde_json::json;

    use super::*;

    const RUN: &str =
        include_str!("../../analysis-archive-format/src/fixtures/run-written-by-the-app.txt");
    const REVIEW: &str =
        include_str!("../../analysis-archive-format/src/fixtures/review-written-by-the-app.txt");
    const RUN_FILE: &str = "2026-11-27T09-15-30-123Z-3f2b7c1e-9d4a-4e8b-a1c6-5d0e7f8a9b10.md";
    const REVIEW_FILE: &str = "2026-11-27T10-00-00-000Z-8a6e1d2c-7b3f-4c9a-b5d4-1e2f3a4b5c6d.md";
    const NEWER_FILE: &str = "2026-09-05T08-00-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md";

    fn told(files: &[(&str, &str)]) -> Pass<Analyses> {
        let mut newest = NewestFiles::up_to(FILES_TOLD);
        for (name, _) in files {
            newest.add((*name).to_string());
        }
        let read = |asked: &str| {
            let (name, text) = files.iter().find(|(name, _)| *name == asked).expect("kept");
            record_of_file(name, text)
        };
        Analyses::of(newest, read, || false)
    }

    #[test]
    fn a_run_is_told_as_the_page_uses_it_and_a_review_is_none() {
        let Pass::ToTheEnd(told) = told(&[(RUN_FILE, RUN), (REVIEW_FILE, REVIEW)]) else {
            panic!("the time was never up");
        };
        let told = serde_json::to_value(told).expect("writes");
        assert_eq!((&told["newer"], &told["damaged"]), (&json!(0), &json!(0)));
        assert_eq!(told["runs"].as_array().map(Vec::len), Some(1));
        let run = &told["runs"][0];
        assert_eq!(run["id"], "3f2b7c1e-9d4a-4e8b-a1c6-5d0e7f8a9b10");
        assert_eq!(run["createdAt"], "2026-11-27T09:15:30.123Z");
        assert!(RUN.ends_with(run["answer"].as_str().expect("a text")));
    }

    #[test]
    fn a_file_of_a_newer_atlas_and_one_that_was_changed_are_counted_apart() {
        let newer = include_str!("../../../tests/fixtures/format-plus-one/analysis-record.md");
        let moved = RUN_FILE.replace("09-15", "09-16");
        let files = [(NEWER_FILE, newer), (moved.as_str(), RUN)];
        assert_eq!(
            told(&files),
            Pass::ToTheEnd(Analyses::Read {
                runs: Vec::new(),
                has_older: false,
                newer: Count::of(1),
                damaged: Count::of(1),
            })
        );
        assert_eq!(told(&[]), Pass::ToTheEnd(Analyses::Absent));
    }
}
