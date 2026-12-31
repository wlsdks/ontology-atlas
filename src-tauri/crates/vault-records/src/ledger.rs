//! `rounds-ledger.jsonl`: one line for each run of a schedule and each gap the clock slept through.
//! Until S22 of `docs/architecture/migration.md` the page writes it
//! (`src/entities/library-round/model/round-ledger.ts`), a map check's line in
//! `map-check-run.ts` beside it.

use std::io::{self, Read};

use atlas_contract::{ByteSize, Count, Millis, Moment, wire};
use serde_json::Value;

use crate::VaultRecord;
use crate::fields::{Fields, Word, unless_empty};
use crate::last_lines::{LastLines, LogFormat, Written};
use crate::log::Pass;

/// As many lines as the writer keeps; a ledger merged by hand can hold more.
const LINES_TOLD: usize = 500;
/// The most the lines told may weigh together: 32 KB for each of them.
const LINES_MAX_BYTES: usize = 16 * 1024 * 1024;
/// The `v` this build writes.
const FORMAT: u32 = 1;
/// What older builds wrote as the summary of an ontology review that had none.
const LEGACY_ONTOLOGY_FILLER: &str = "Read-only refinement review completed.";

/// The run history of one vault. The counts are of the whole file.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoundsLedger {
    /// Nothing has run here yet.
    Absent,
    Read {
        /// The passes and gaps among the last lines, the newest at the end.
        passes: Vec<RoundPass>,
        /// The map checks among the last lines, the newest at the end.
        map_checks: Vec<MapCheckRun>,
        /// Lines a newer Atlas wrote.
        newer: Count,
        /// Lines that do not read.
        damaged: Count,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunId(String);

impl RunId {
    pub(crate) fn of(id: String) -> Self {
        Self(id)
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScheduleId(String);

/// One pass of a schedule, or a gap.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoundPass {
    pub id: RunId,
    /// None for an `asleep` gap, which belongs to no schedule.
    pub round_id: Option<ScheduleId>,
    pub round_name: Option<String>,
    pub kind: Option<PassKind>,
    pub started_at: Moment,
    pub ended_at: Moment,
    pub outcome: PassOutcome,
    pub checked: Count,
    /// Pages whose source changed under them.
    pub stale: Vec<String>,
    /// The changed sources and the pages of `stale` resting on each; none on a line that did not
    /// record them.
    pub changed_sources: Option<Vec<ChangedSource>>,
    /// Paths written by the pass.
    pub written: Vec<String>,
    /// Tool names or paths the standing scope refused.
    pub refused: Vec<String>,
    /// Tools the pass called.
    pub called: Vec<String>,
    /// Place labels; none on a line that did not record them.
    pub places: Option<Vec<String>>,
    pub agent_turns: u8,
    /// In the locale the pass ran under.
    pub summary: String,
    pub trigger: PassTrigger,
    pub note: Option<PassNote>,
    pub undone: Option<Vec<PageUndone>>,
    pub left_as_is: Option<Vec<String>>,
    /// A recheck run, or the undo of one (`undoOf`).
    pub recheck: Option<RecheckRecord>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PassKind {
    Consistency,
    Service,
    Ontology,
    Recheck,
}

impl Word for PassKind {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("consistency", Self::Consistency),
        ("service", Self::Service),
        ("ontology", Self::Ontology),
        ("recheck", Self::Recheck),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PassOutcome {
    Rechecked,
    Held,
    Reviewed,
    Stale,
    Redrafted,
    Refused,
    Failed,
    /// The computer slept: an entry, so that it is told apart from a paused schedule.
    Asleep,
}

impl Word for PassOutcome {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("rechecked", Self::Rechecked),
        ("held", Self::Held),
        ("reviewed", Self::Reviewed),
        ("stale", Self::Stale),
        ("redrafted", Self::Redrafted),
        ("refused", Self::Refused),
        ("failed", Self::Failed),
        ("asleep", Self::Asleep),
    ];
}

/// What started a run; one this build does not know is the clock's.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PassTrigger {
    Clock,
    Manual,
    CatchUp,
    /// The first run, which saving the schedule starts.
    Saved,
}

impl Word for PassTrigger {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("clock", Self::Clock),
        ("manual", Self::Manual),
        ("catch-up", Self::CatchUp),
        ("saved", Self::Saved),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PassNote {
    /// No guarded agent was ready, so nothing was written.
    NoAgent,
    /// The schedule was removed or paused during the pass.
    Stopped,
    /// Atlas closed before the run ended, so what its agent did is not known.
    CutShort,
}

impl Word for PassNote {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("no-agent", Self::NoAgent),
        ("stopped", Self::Stopped),
        ("cut-short", Self::CutShort),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangedSource {
    pub path: String,
    /// Slugs.
    pub pages: Vec<String>,
}

/// A page a pass left as it must not, and what Atlas did with it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageUndone {
    pub path: String,
    pub reason: UndoReason,
    pub key: Option<String>,
    pub action: UndoAction,
    /// Where the text taken out was kept.
    pub copy: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UndoReason {
    NotDraft,
    DuplicateKey,
    ForbiddenKey,
    NoFrontmatter,
    Unreadable,
}

impl Word for UndoReason {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("not-draft", Self::NotDraft),
        ("duplicate-key", Self::DuplicateKey),
        ("forbidden-key", Self::ForbiddenKey),
        ("no-frontmatter", Self::NoFrontmatter),
        ("unreadable", Self::Unreadable),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UndoAction {
    Restored,
    Removed,
    Failed,
    Left,
}

impl Word for UndoAction {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("restored", Self::Restored),
        ("removed", Self::Removed),
        ("failed", Self::Failed),
        ("left", Self::Left),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecheckRecord {
    /// HEAD when the run started.
    pub head: Option<String>,
    /// The run's own commit, when it committed.
    pub commit: Option<String>,
    pub concepts: Vec<RecheckConcept>,
    pub sent_bytes: ByteSize,
    pub waiting: Count,
    pub skipped_uncommitted: Count,
    pub ignored: Count,
    pub hold: Option<RecheckHold>,
    pub error: Option<RecheckError>,
    /// Git's words for a refusal.
    pub detail: Option<String>,
    /// After a refused commit or an interrupted run: documents put back, and where the taken-out
    /// text was kept.
    pub restored: Option<Count>,
    pub copy: Option<String>,
    /// On the line that undid part or all of the run with this id.
    pub undo_of: Option<RunId>,
    /// On an undo line: the documents it put back.
    pub undone: Option<Vec<String>>,
    /// After `commit-rewritten`: documents whose commit holds what someone saved meanwhile.
    pub rewritten: Option<Vec<String>>,
    /// After `commit-rewritten`: documents whose text on disk is not the committed one. An older line
    /// names them in `rewritten`.
    pub disk_differs: Option<Vec<String>>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecheckConcept {
    pub slug: String,
    /// Vault-relative document.
    pub path: String,
    pub outcome: RecheckConceptOutcome,
    /// Cited files whose change was sent to the agent.
    pub files: Vec<String>,
    /// The agent's reason, cut.
    pub reason: Option<String>,
    /// The passage the agent named as out of date, cut.
    pub passage: Option<String>,
    pub left_reason: Option<RecheckLeftReason>,
    /// The cited path that was refused or not read, for the two reasons that name one.
    pub left_path: Option<String>,
    /// The document's dating commit and its files' commits, so an unchanged concept left undecided
    /// is not sent again.
    pub basis: Option<String>,
    /// The connected code folder its files are in; none for the repository around the vault.
    pub source: Option<String>,
    /// The commit there whose files the agent's changes were read from.
    pub compared_from: Option<String>,
    /// The corrections the agent proposed.
    pub edits: Option<Vec<RecheckEdit>>,
}

/// A passage of a document and what an agent would write in its place.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecheckEdit {
    pub passage: String,
    pub replacement: String,
    pub check: RecheckEditCheck,
    /// What the second agent found, when `check` is `doubted`.
    pub doubt: Option<String>,
}

/// What a second agent, reading the code, said of a proposed correction.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecheckEditCheck {
    /// It found nothing against it.
    Holds,
    Doubted,
    /// Nobody answered.
    Unchecked,
}

impl Word for RecheckEditCheck {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("holds", Self::Holds),
        ("doubted", Self::Doubted),
        ("unchecked", Self::Unchecked),
    ];
}

/// How Atlas settled one concept of a recheck run.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecheckConceptOutcome {
    Accurate,
    Outdated,
    Left,
}

impl Word for RecheckConceptOutcome {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("accurate", Self::Accurate),
        ("outdated", Self::Outdated),
        ("left", Self::Left),
    ];
}

/// Why a concept was left "Not decided", when the agent's own reason is not the reason.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecheckLeftReason {
    NoAnswer,
    ChangedMeanwhile,
    RefusedPath,
    CutUnread,
    CannotTell,
    TooLarge,
    MarkFailed,
}

impl Word for RecheckLeftReason {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("no-answer", Self::NoAnswer),
        ("changed-meanwhile", Self::ChangedMeanwhile),
        ("refused-path", Self::RefusedPath),
        ("cut-unread", Self::CutUnread),
        ("cannot-tell", Self::CannotTell),
        ("too-large", Self::TooLarge),
        ("mark-failed", Self::MarkFailed),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecheckHold {
    pub reason: RecheckHoldReason,
    pub detail: String,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecheckHoldReason {
    Git,
    Branch,
    /// The branch results go to beside the default one cannot take them.
    Aside,
    Refused,
}

impl Word for RecheckHoldReason {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("git", Self::Git),
        ("branch", Self::Branch),
        ("aside", Self::Aside),
        ("refused", Self::Refused),
    ];
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecheckError {
    ReplyUnreadable,
    HeadMoved,
    CommitHeld,
    CommitRefused,
    CommitRewritten,
    Interrupted,
}

impl Word for RecheckError {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("reply-unreadable", Self::ReplyUnreadable),
        ("head-moved", Self::HeadMoved),
        ("commit-held", Self::CommitHeld),
        ("commit-refused", Self::CommitRefused),
        ("commit-rewritten", Self::CommitRewritten),
        ("interrupted", Self::Interrupted),
    ];
}

/// One run of the map check.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapCheckRun {
    pub id: RunId,
    pub round_id: ScheduleId,
    pub round_name: String,
    pub trigger: PassTrigger,
    pub started_at: Moment,
    pub ended_at: Moment,
    pub end: MapCheckEnd,
    /// Present exactly when `end` is `checked`.
    pub counts: Option<MapCheckCounts>,
    pub branch: Option<String>,
    /// The branch the check before this one ran on, when it was another one.
    pub other_branch: Option<String>,
    /// Git's own words for a failure, cut, or the code of a record that was not saved.
    pub detail: Option<String>,
    pub wall_ms: Millis,
    pub cpu_ms: Millis,
}

/// Only `checked` counts: any other end left the last finished check as it was.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MapCheckEnd {
    Checked,
    NothingCompared,
    NoGit,
    Stopped,
    OverTime,
    FailedFolder,
    FailedGit,
    FailedRecord,
}

impl Word for MapCheckEnd {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("checked", Self::Checked),
        ("nothingCompared", Self::NothingCompared),
        ("noGit", Self::NoGit),
        ("stopped", Self::Stopped),
        ("overTime", Self::OverTime),
        ("failedFolder", Self::FailedFolder),
        ("failedGit", Self::FailedGit),
        ("failedRecord", Self::FailedRecord),
    ];
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "the yes or no facts of the file, each told under its own name"
)]
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapCheckCounts {
    pub concepts: Count,
    pub compared: Count,
    pub not_dated: Count,
    pub partly_listed: bool,
    pub has_code: bool,
    pub total_findings: Count,
    pub new_findings: Count,
    /// Distinct concepts with a finding; none when `tooMany`.
    pub found_concepts: Option<Count>,
    /// Those whose code changed, which Review counts; none when `tooMany` or not written.
    pub changed_concepts: Option<Count>,
    /// Distinct concepts with a new one.
    pub new_concepts: Count,
    pub too_many: bool,
    /// No check had finished before this one.
    pub is_first: bool,
    pub new_known: bool,
}

enum Entry {
    Pass(Box<RoundPass>),
    MapCheck(Box<MapCheckRun>),
}

impl VaultRecord for RoundsLedger {
    const FILE: &'static str = "rounds-ledger.jsonl";
    const ABSENT: Self = Self::Absent;

    fn read(from: impl Read, is_out_of_time: impl FnMut() -> bool) -> io::Result<Pass<Self>> {
        Self::last(from, LINES_TOLD, is_out_of_time)
    }
}

impl RoundsLedger {
    fn last(
        from: impl Read,
        most: usize,
        is_out_of_time: impl FnMut() -> bool,
    ) -> io::Result<Pass<Self>> {
        let format = LogFormat {
            own: FORMAT,
            written: Written::Whole,
            most,
            max_bytes: LINES_MAX_BYTES,
        };
        Ok(
            LastLines::read(from, format, is_out_of_time, entry)?.map(|last| {
                let (mut passes, mut map_checks) = (Vec::new(), Vec::new());
                for entry in last.entries {
                    match entry {
                        Entry::Pass(pass) => keep_newer(&mut passes, *pass),
                        Entry::MapCheck(run) => map_checks.push(*run),
                    }
                }
                Self::Read {
                    passes,
                    map_checks,
                    newer: last.newer,
                    damaged: last.damaged,
                }
            }),
        )
    }
}

/// A recheck tells of its run once its marks are committed and again as it ends: the later line
/// stands for both. A run's lines are near each other, so the search starts at the end.
fn keep_newer(passes: &mut Vec<RoundPass>, pass: RoundPass) {
    if pass.recheck.is_some()
        && let Some(told) = passes.iter().rposition(|earlier| earlier.id == pass.id)
    {
        passes.remove(told);
    }
    passes.push(pass);
}

fn entry(line: Fields) -> Option<Entry> {
    if line.get("kind").and_then(Value::as_str) == Some("mapCheck") {
        return map_check(line).map(Box::new).map(Entry::MapCheck);
    }
    pass(line).map(Box::new).map(Entry::Pass)
}

fn pass(mut line: Fields) -> Option<RoundPass> {
    let kind = line.word("kind");
    let summary = line.text("summary").unwrap_or_default();
    let is_filler = kind == Some(PassKind::Ontology) && summary == LEGACY_ONTOLOGY_FILLER;
    Some(RoundPass {
        id: RunId(line.text("id")?),
        round_id: line.text("roundId").map(ScheduleId),
        round_name: line.text("roundName"),
        kind,
        started_at: line.moment("startedAt")?,
        ended_at: line.moment("endedAt")?,
        outcome: line.word("outcome")?,
        checked: line.count("checked"),
        stale: line.texts("stale"),
        changed_sources: unless_empty(line.list("changedSources", changed_source)),
        written: line.texts("written"),
        refused: line.texts("refused"),
        called: line.texts("called"),
        places: unless_empty(line.texts("places")),
        agent_turns: agent_turns(line.whole_number("agentTurns")),
        summary: if is_filler { String::new() } else { summary },
        trigger: line.word("trigger").unwrap_or(PassTrigger::Clock),
        note: line.word("note"),
        undone: unless_empty(line.list("undone", page_undone)),
        left_as_is: unless_empty(line.texts("leftAsIs")),
        recheck: line.record("recheck").map(recheck),
    })
}

/// A recheck has a second agent read what the first would correct; no run starts a third.
fn agent_turns(told: Option<u64>) -> u8 {
    told.and_then(|turns| u8::try_from(turns).ok())
        .filter(|turns| *turns <= 2)
        .unwrap_or_default()
}

fn changed_source(value: Value) -> Option<ChangedSource> {
    let mut source = Fields::of(value)?;
    Some(ChangedSource {
        path: source.text("path")?,
        pages: source.texts("pages"),
    })
}

fn page_undone(value: Value) -> Option<PageUndone> {
    let mut page = Fields::of(value)?;
    Some(PageUndone {
        path: page.text("path")?,
        reason: page.word("reason")?,
        key: page.text("key"),
        action: page.word("action")?,
        copy: page.text("copy"),
    })
}

fn recheck(mut run: Fields) -> RecheckRecord {
    RecheckRecord {
        head: run.text("head"),
        commit: run.text("commit"),
        concepts: run.list("concepts", recheck_concept),
        sent_bytes: ByteSize::of(run.whole_number("sentBytes").unwrap_or(0)),
        waiting: run.count("waiting"),
        skipped_uncommitted: run.count("skippedUncommitted"),
        ignored: run.count("ignored"),
        hold: run.record("hold").and_then(|mut hold| {
            Some(RecheckHold {
                reason: hold.word("reason")?,
                detail: hold.text("detail").unwrap_or_default(),
            })
        }),
        error: run.word("error"),
        detail: run.text("detail"),
        restored: run.whole_number("restored").map(Count::of),
        copy: run.text("copy"),
        undo_of: run.text("undoOf").map(RunId),
        undone: unless_empty(run.texts("undone")),
        rewritten: unless_empty(run.texts("rewritten")),
        disk_differs: unless_empty(run.texts("diskDiffers")),
    }
}

fn recheck_concept(value: Value) -> Option<RecheckConcept> {
    let mut concept = Fields::of(value)?;
    Some(RecheckConcept {
        slug: concept.text("slug")?,
        path: concept.text("path")?,
        outcome: concept.word("outcome")?,
        files: concept.texts("files"),
        reason: concept.text("reason"),
        passage: concept.text("passage"),
        left_reason: concept.word("leftReason"),
        left_path: concept.text("leftPath"),
        basis: concept.text("basis"),
        source: concept.text("source"),
        compared_from: concept.text("comparedFrom"),
        edits: unless_empty(concept.list("edits", recheck_edit)),
    })
}

fn recheck_edit(value: Value) -> Option<RecheckEdit> {
    let mut edit = Fields::of(value)?;
    Some(RecheckEdit {
        passage: edit.text("passage")?,
        replacement: edit.text("replacement")?,
        check: edit.word("check").unwrap_or(RecheckEditCheck::Unchecked),
        doubt: edit.text("doubt"),
    })
}

fn map_check(mut line: Fields) -> Option<MapCheckRun> {
    let end = line.word("end")?;
    let counts = match end {
        MapCheckEnd::Checked => Some(map_check_counts(&line.record("counts")?)),
        _ => None,
    };
    Some(MapCheckRun {
        id: RunId(line.text("id")?),
        round_id: ScheduleId(line.text("roundId")?),
        round_name: line.text("roundName")?,
        trigger: line.word("trigger").unwrap_or(PassTrigger::Clock),
        started_at: line.moment("startedAt")?,
        ended_at: line.moment("endedAt")?,
        end,
        counts,
        branch: line.text("branch"),
        other_branch: line.text("otherBranch"),
        detail: line.text("detail"),
        wall_ms: line.millis("wallMs"),
        cpu_ms: line.millis("cpuMs"),
    })
}

fn map_check_counts(counts: &Fields) -> MapCheckCounts {
    MapCheckCounts {
        concepts: counts.count("concepts"),
        compared: counts.count("compared"),
        not_dated: counts.count("notDated"),
        partly_listed: counts.is_true("partlyListed"),
        has_code: counts.is_true("hasCode"),
        total_findings: counts.count("totalFindings"),
        new_findings: counts.count("newFindings"),
        found_concepts: match counts.get("foundConcepts") {
            Some(Value::Null) => None,
            _ => Some(counts.count("foundConcepts")),
        },
        changed_concepts: counts.whole_number("changedConcepts").map(Count::of),
        new_concepts: counts.count("newConcepts"),
        too_many: counts.is_true("tooMany"),
        is_first: counts.is_true("isFirst"),
        new_known: counts.is_true("newKnown"),
    }
}

#[cfg(test)]
#[path = "ledger_tests.rs"]
mod tests;
