//! The rules of an `atlas-meaning-transition/v2` record: how one is prepared from a sealed
//! decision, checked, linked to the record before it, written as Markdown and read back.
//!
//! Records written by the TypeScript module this replaces verify byte for byte: digests hash
//! `JSON.stringify` of the value with every object's keys sorted by `localeCompare(…, 'en')`, and
//! the Markdown writes each field in the order the record holds it (`crate::json`). A record is
//! taken as JSON, never as a typed struct, so a field the rules do not name still counts toward
//! its digest, as it did. Each check below keeps the TypeScript check's order and message.

use answer_format::iso_time::{parse_iso, to_iso_string};
use answer_format::whitespace::trim;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fmt::{self, Write as _};

use crate::json::{self, Json, Object, stable, strict_eq, stringify};

const SCHEMA: &str = "atlas-meaning-transition/v2";
/// A record's Markdown, in UTF-8 bytes.
const LIMIT: usize = 1_000_000;
/// Where an artifact sealed here is kept, as the archive stores it.
const ARTIFACT_REF_PREFIX: &str = ".ontology-atlas/meaning-transitions/artifacts/";
const QUESTIONS_HEADING: &str = "\n---\n## Remaining questions\n\n";
const NO_QUESTIONS: &str = "None recorded.";
/// `Number.MAX_SAFE_INTEGER`.
const SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

/// Why a record was not prepared, checked or read. Shown as `<code>: <detail>`; each detail is the
/// sentence the TypeScript module threw.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RecordError {
    /// A rule refuses the record.
    Invalid(&'static str),
    /// Its Markdown would pass the byte budget.
    TooLarge,
    /// The text is no record's Markdown, or not JSON.
    Unreadable(String),
    /// The Markdown reads as a record whose digests do not hold.
    Unverified,
    /// A terminal record does not carry the record it names unchanged.
    ChainBroken,
}

impl RecordError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Invalid(_) => "meaning-transition-invalid",
            Self::TooLarge => "meaning-transition-too-large",
            Self::Unreadable(_) => "meaning-transition-unreadable",
            Self::Unverified => "meaning-transition-unverified",
            Self::ChainBroken => "meaning-transition-chain-broken",
        }
    }

    pub fn detail(&self) -> &str {
        match self {
            Self::Invalid(detail) => detail,
            Self::TooLarge => "Meaning transition v2 exceeds the byte budget.",
            Self::Unreadable(detail) => detail,
            Self::Unverified => "Meaning transition v2 digest is invalid.",
            Self::ChainBroken => "Meaning transition v2 chain changed or lost its sealed basis.",
        }
    }
}

impl fmt::Display for RecordError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}: {}", self.code(), self.detail())
    }
}

/// `meaning_transition_prepare`'s answer.
#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PrepareAnswer {
    /// The input carries no meaning decision (`meaningDecision: null`).
    NotCreated { reason: &'static str },
    Snapshot {
        record: Json,
        /// The decision artifact's text, which the record's `decision` artifact names by digest.
        #[serde(rename = "decisionArtifact")]
        decision_artifact: String,
    },
}

/// `meaning_transition_verify`'s answer.
#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum VerifyAnswer {
    Verified {
        markdown: String,
        #[serde(rename = "decisionArtifact")]
        decision_artifact: String,
    },
    Unverified,
}

fn read_json(text: &str) -> Result<Json, RecordError> {
    json::parse(text).map_err(|error| RecordError::Unreadable(format!("not JSON: {error}")))
}

/// Prepares a record from the JSON text of its input.
pub fn prepare_text(input: &str) -> Result<PrepareAnswer, RecordError> {
    prepare(&read_json(input)?)
}

/// Checks the JSON text of a record and, when it holds, gives its Markdown.
pub fn verify_text(record: &str) -> Result<VerifyAnswer, RecordError> {
    let Some(record) = read_json(record)
        .ok()
        .and_then(|value| value.as_object().cloned())
    else {
        return Ok(VerifyAnswer::Unverified);
    };
    if !verifies(&record) {
        return Ok(VerifyAnswer::Unverified);
    }
    Ok(VerifyAnswer::Verified {
        markdown: serialize(&record)?,
        decision_artifact: decision_artifact(&record),
    })
}

/// Reads a record's Markdown; with `next`, the JSON text of the record after it, also checks that
/// `next` links to it.
pub fn parse_text(markdown: &str, next: Option<&str>) -> Result<Json, RecordError> {
    let record = parse(markdown)?;
    if let Some(next) = next {
        let next = read_json(next)?;
        let next = next.as_object().ok_or(RecordError::Invalid(
            "Meaning transition v2 record is not an object.",
        ))?;
        assert_link(&record, next)?;
    }
    Ok(Json::Object(record))
}

pub(crate) fn text_digest(text: &str) -> String {
    let digest = Sha256::digest(text.as_bytes());
    let mut hex = String::with_capacity(7 + 64);
    hex.push_str("sha256:");
    for byte in &digest {
        // Writing into a `String` cannot fail.
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// The digest of a value: its text with sorted keys.
fn hash(value: &Json) -> String {
    text_digest(&stringify(&stable(value)))
}

fn hash_object(object: &Object) -> Json {
    Json::String(hash(&Json::Object(object.clone())))
}

fn at<'a>(value: Option<&'a Json>, key: &str) -> Option<&'a Json> {
    value.and_then(|value| value.get(key))
}

fn is(value: Option<&Json>, text: &str) -> bool {
    value.and_then(Json::as_str) == Some(text)
}

fn one_of(value: Option<&Json>, texts: &[&str]) -> bool {
    value
        .and_then(Json::as_str)
        .is_some_and(|value| texts.contains(&value))
}

fn is_null(value: Option<&Json>) -> bool {
    matches!(value, Some(Json::Null))
}

fn nonblank(value: Option<&Json>) -> bool {
    value
        .and_then(Json::as_str)
        .is_some_and(|text| !trim(text).is_empty())
}

fn hex_digits(text: &str, length: usize) -> bool {
    text.len() == length
        && text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn sha(value: Option<&Json>) -> bool {
    value
        .and_then(Json::as_str)
        .and_then(|text| text.strip_prefix("sha256:"))
        .is_some_and(|hex| hex_digits(hex, 64))
}

/// A lower-case UUIDv4.
fn uuid(value: Option<&Json>) -> bool {
    let Some(text) = value.and_then(Json::as_str) else {
        return false;
    };
    let parts: Vec<&str> = text.split('-').collect();
    let [first, second, third, fourth, fifth] = parts.as_slice() else {
        return false;
    };
    hex_digits(first, 8)
        && hex_digits(second, 4)
        && hex_digits(third, 4)
        && third.starts_with('4')
        && hex_digits(fourth, 4)
        && fourth.starts_with(['8', '9', 'a', 'b'])
        && hex_digits(fifth, 12)
}

/// A time exactly as `toISOString` writes it.
fn exact_time(value: Option<&Json>) -> bool {
    value
        .and_then(Json::as_str)
        .is_some_and(|text| parse_iso(text).is_some_and(|moment| to_iso_string(moment) == text))
}

fn safe_integer(value: Option<&Json>) -> bool {
    matches!(value, Some(Json::Number(number))
        if number.is_finite() && number.fract() == 0.0 && number.abs() <= SAFE_INTEGER)
}

fn request_id(value: Option<&Json>) -> bool {
    matches!(value, Some(Json::String(_))) || safe_integer(value)
}

fn exact_keys(object: &Object, keys: &[&str]) -> bool {
    object.len() == keys.len() && keys.iter().all(|key| object.contains(key))
}

/// Every number in it is finite.
fn json_value(value: &Json) -> bool {
    match value {
        Json::Number(number) => number.is_finite(),
        Json::Array(items) => items.iter().all(json_value),
        Json::Object(object) => object.values().all(json_value),
        _ => true,
    }
}

fn same_identity(left: Option<&Json>, right: Option<&Json>) -> bool {
    [
        "vaultId",
        "sessionGeneration",
        "userEventId",
        "requestId",
        "toolCallId",
    ]
    .iter()
    .all(|key| strict_eq(at(left, key), at(right, key)))
}

/// The two values' sorted texts are equal.
fn same(left: Option<&Json>, right: Option<&Json>) -> bool {
    match (left, right) {
        (Some(left), Some(right)) => stringify(&stable(left)) == stringify(&stable(right)),
        (None, None) => true,
        _ => false,
    }
}

fn rows_of(record: &Object) -> &[Json] {
    at(record.get("proposal"), "rows")
        .and_then(Json::as_array)
        .unwrap_or_default()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn validate(record: &Object) -> Result<(), &'static str> {
    let field = |key: &str| record.get(key);
    let decision = field("meaningDecision");
    if !is(field("schema"), SCHEMA)
        || !uuid(field("eventId"))
        || !uuid(field("decisionId"))
        || !strict_eq(field("decisionId"), at(decision, "decisionId"))
    {
        return Err("Meaning transition v2 identity is invalid.");
    }
    if !exact_time(field("createdAt")) || !exact_time(at(decision, "actionAt")) {
        return Err("Snapshot and action timestamps must be exact UTC times.");
    }
    let phase = field("phase");
    if !one_of(phase, &["decision", "terminal"]) {
        return Err("Meaning transition v2 phase is invalid.");
    }
    let identity = field("identity");
    if !nonblank(at(identity, "vaultId"))
        || !safe_integer(at(identity, "sessionGeneration"))
        || matches!(at(identity, "sessionGeneration"), Some(Json::Number(generation)) if *generation < 0.0)
        || !nonblank(at(identity, "userEventId"))
        || !request_id(at(identity, "requestId"))
        || !nonblank(at(identity, "toolCallId"))
    {
        return Err("Task identity is invalid.");
    }
    let task = field("task");
    let proposal = field("proposal");
    let rows = at(proposal, "rows").and_then(Json::as_array);
    if !nonblank(at(task, "label"))
        || !sha(at(task, "digest"))
        || !sha(at(proposal, "digest"))
        || !sha(at(proposal, "rowManifestDigest"))
        || !nonblank(at(proposal, "operation"))
        || !rows.is_some_and(|rows| (1..=100).contains(&rows.len()))
    {
        return Err("Proposal is invalid.");
    }
    let mut row_ids = HashSet::new();
    for row in rows.unwrap_or_default() {
        let row = Some(row);
        if !nonblank(at(row, "rowId"))
            || !nonblank(at(row, "operation"))
            || !nonblank(at(row, "target"))
            || !sha(at(row, "rawGuardDigest"))
            || !sha(at(row, "expectedPersistedDigest"))
            || !row_ids.insert(at(row, "rowId").and_then(Json::as_str).unwrap_or_default())
        {
            return Err("Proposal row is invalid.");
        }
    }
    let artifacts = at(proposal, "artifacts").and_then(Json::as_object);
    // TypeScript read the three roles by name, so a record without one failed every check.
    if !artifacts.is_some_and(|artifacts| {
        ["retainedBefore", "preview", "decision"]
            .iter()
            .all(|role| artifacts.get(role).and_then(Json::as_object).is_some())
            && artifacts
                .values()
                .all(|artifact| nonblank(artifact.get("ref")) && sha(artifact.get("contentDigest")))
    }) {
        return Err("Retained artifact is invalid.");
    }
    if !one_of(
        at(decision, "action"),
        &["accept_meaning", "reject_meaning", "defer_meaning"],
    ) || !is(at(decision, "actor"), "user_action")
        || !is(at(decision, "authentication"), "unverified")
        || !(is_null(at(decision, "rationale")) || nonblank(at(decision, "rationale")))
        || !at(decision, "acceptedGaps")
            .and_then(Json::as_array)
            .is_some_and(|gaps| gaps.iter().all(|gap| nonblank(Some(gap))))
    {
        return Err("Meaning decision is invalid.");
    }
    validate_review(record)?;
    let correlation = field("acpCorrelation");
    if !one_of(at(correlation, "status"), &["observed", "unavailable"]) {
        return Err("ACP correlation status is invalid.");
    }
    let observed = is(at(correlation, "status"), "observed");
    let permission = at(correlation, "executionPermission");
    if observed {
        if !nonblank(at(correlation, "sessionId"))
            || !request_id(at(correlation, "requestId"))
            || !nonblank(at(correlation, "toolCallId"))
            || !is(at(correlation, "evidence"), "structured_mcp_approval")
            || !strict_eq(at(correlation, "toolCallId"), at(identity, "toolCallId"))
            || !one_of(permission, &["pending", "allowed", "rejected"])
            || !strict_eq(at(correlation, "requestId"), at(identity, "requestId"))
        {
            return Err("ACP correlation does not match task identity.");
        }
    } else if !nonblank(at(correlation, "reason")) || !is(permission, "unknown") {
        return Err("Unavailable ACP correlation is invalid.");
    }
    let git = field("git");
    for observation in [at(git, "source"), at(git, "vault")] {
        let valid = match at(observation, "status").and_then(Json::as_str) {
            Some("observed") => {
                nonblank(at(observation, "repositoryId"))
                    && nonblank(at(observation, "revision"))
                    && matches!(at(observation, "dirty"), Some(Json::Bool(_)))
            }
            Some("unavailable") => nonblank(at(observation, "reason")),
            _ => false,
        };
        if !valid {
            return Err("Git observation is invalid.");
        }
    }
    let receipts = field("receipts");
    if !["codeChecks", "merge", "deployment"]
        .iter()
        .all(|key| is(at(receipts, key), "unknown"))
    {
        return Err("Unsupported authority receipt.");
    }
    let evidence = field("rowEvidence")
        .and_then(Json::as_array)
        .ok_or("Row evidence is invalid.")?;
    let mut evidence_ids = HashSet::new();
    for row in evidence {
        let row = Some(row);
        let execution = at(row, "execution");
        let readback = at(row, "readback");
        let persisted = at(row, "persistedDigest");
        let row_id = at(row, "rowId").and_then(Json::as_str);
        if !row_id.is_some_and(|id| row_ids.contains(id))
            || !evidence_ids.insert(row_id.unwrap_or_default())
            || !one_of(execution, &["completed", "failed", "not_run", "unknown"])
            || !one_of(readback, &["matched", "mismatched", "missing", "unknown"])
            || !(is_null(persisted) || sha(persisted))
            || !(is_null(at(row, "error")) || nonblank(at(row, "error")))
            || (is(readback, "matched") && (is_null(persisted) || !is(execution, "completed")))
            || (one_of(execution, &["not_run", "unknown"])
                && (!is(readback, "unknown") || !is_null(persisted)))
        {
            return Err("Row evidence is invalid.");
        }
    }
    let row_count = rows.map_or(0, <[Json]>::len);
    let previous = field("previous");
    if is(phase, "decision") {
        if !is_null(previous)
            || evidence.len() != row_count
            || evidence.iter().any(|row| {
                let row = Some(row);
                !is(at(row, "execution"), "not_run")
                    || !is(at(row, "readback"), "unknown")
                    || !is_null(at(row, "persistedDigest"))
            })
        {
            return Err("Decision snapshot must precede execution.");
        }
    } else {
        if previous.is_none_or(|previous| previous.as_object().is_none())
            || !uuid(at(previous, "eventId"))
            || !exact_time(at(previous, "createdAt"))
            || !sha(at(previous, "recordDigest"))
            || strict_eq(at(previous, "eventId"), field("eventId"))
        {
            return Err("Terminal snapshot previous link is invalid.");
        }
        if evidence.len() != row_count {
            return Err("Terminal snapshot row coverage is incomplete.");
        }
    }
    if is(phase, "decision") && observed && !is(permission, "pending") {
        return Err("Decision snapshot cannot claim an execution permission result.");
    }
    if is(phase, "terminal") && observed && is(permission, "pending") {
        return Err("Terminal snapshot requires an actual execution permission result.");
    }
    if observed
        && is(permission, "rejected")
        && evidence
            .iter()
            .any(|row| !is(at(Some(row), "execution"), "not_run"))
    {
        return Err("Rejected execution permission cannot report writer execution.");
    }
    if !field("remainingQuestions")
        .and_then(Json::as_array)
        .is_some_and(|questions| questions.iter().all(|question| nonblank(Some(question))))
        || !sha(field("recordDigest"))
    {
        return Err("Transition remainder or digest is invalid.");
    }
    if !is(field("outcome"), derive_outcome(record)) {
        return Err("Meaning transition v2 outcome is inconsistent.");
    }
    Ok(())
}

fn validate_review(record: &Object) -> Result<(), &'static str> {
    let Some(review) = record.get("reviewEvidence").and_then(Json::as_object) else {
        return Err("Meaning review evidence status is invalid.");
    };
    match review.get("status").and_then(Json::as_str) {
        Some("unavailable") => {
            if !exact_keys(review, &["status", "reason"]) || !nonblank(review.get("reason")) {
                return Err("Unavailable meaning review evidence is invalid.");
            }
            Ok(())
        }
        Some("observed") => {
            let binding = review.get("proposalBinding").and_then(Json::as_object);
            let source = review.get("source").and_then(Json::as_object);
            let (Some(binding), Some(source)) = (binding, source) else {
                return Err("Observed meaning review evidence shape is invalid.");
            };
            if !exact_keys(review, &["status", "proposalBinding", "source"]) {
                return Err("Observed meaning review evidence shape is invalid.");
            }
            validate_binding(binding, record.get("identity"))?;
            let field = |key: &str| source.get(key);
            if !exact_keys(
                source,
                &[
                    "status",
                    "rootPath",
                    "sourceId",
                    "kind",
                    "revision",
                    "fingerprint",
                    "dirty",
                    "sourceBasisId",
                ],
            ) || !is(field("status"), "observed")
                || !nonblank(field("rootPath"))
                || !sha(field("sourceId"))
                || !one_of(field("kind"), &["git", "folder"])
                || !nonblank(field("revision"))
                || !sha(field("fingerprint"))
                || !matches!(field("dirty"), Some(Json::Null | Json::Bool(_)))
                || !field("sourceBasisId")
                    .and_then(Json::as_str)
                    .and_then(|basis| basis.strip_prefix("source:sha256:"))
                    .is_some_and(|hex| hex_digits(hex, 64))
                || !strict_eq(binding.get("sourceRevision"), field("sourceBasisId"))
            {
                return Err("Observed source review evidence is invalid.");
            }
            Ok(())
        }
        _ => Err("Meaning review evidence status is invalid."),
    }
}

fn validate_binding(binding: &Object, identity: Option<&Json>) -> Result<(), &'static str> {
    const INVALID: &str = "Observed proposal binding is invalid.";
    let field = |key: &str| binding.get(key);
    let bound_identity = field("identity").and_then(Json::as_object).ok_or(INVALID)?;
    let request = field("request").and_then(Json::as_object).ok_or(INVALID)?;
    let non_goals = request.get("nonGoals");
    if !exact_keys(
        binding,
        &[
            "identity",
            "request",
            "sourceRevision",
            "meaningRevision",
            "contentDigest",
            "rawInput",
            "digest",
        ],
    ) || !exact_keys(
        bound_identity,
        &[
            "vaultId",
            "sessionGeneration",
            "userEventId",
            "requestId",
            "toolCallId",
        ],
    ) || !same_identity(field("identity"), identity)
        || !exact_keys(request, &["outcome", "nonGoals"])
        || !nonblank(request.get("outcome"))
        || !(is_null(non_goals)
            || non_goals
                .and_then(Json::as_array)
                .is_some_and(|goals| goals.iter().all(|goal| nonblank(Some(goal)))))
        || !nonblank(field("sourceRevision"))
        || !nonblank(field("meaningRevision"))
        || !sha(field("contentDigest"))
        || !field("rawInput").is_some_and(|raw| raw.as_object().is_some() && json_value(raw))
        || !sha(field("digest"))
    {
        return Err(INVALID);
    }
    Ok(())
}

/// What the record's facts let it claim.
fn derive_outcome(record: &Object) -> &'static str {
    let action = at(record.get("meaningDecision"), "action");
    if is(action, "reject_meaning") {
        return "rejected";
    }
    if is(action, "defer_meaning") {
        return "deferred";
    }
    if !is(action, "accept_meaning") {
        return "unknown";
    }
    if is(record.get("phase"), "decision") {
        return "accepted_unverified";
    }
    let evidence_rows = record
        .get("rowEvidence")
        .and_then(Json::as_array)
        .unwrap_or_default();
    let evidence: HashMap<&str, &Json> = evidence_rows
        .iter()
        .filter_map(|row| Some((row.get("rowId")?.as_str()?, row)))
        .collect();
    let correlation = record.get("acpCorrelation");
    let complete = is(at(record.get("reviewEvidence"), "status"), "observed")
        && is(at(correlation, "status"), "observed")
        && is(at(correlation, "executionPermission"), "allowed")
        && rows_of(record).iter().all(|row| {
            let observed = row
                .get("rowId")
                .and_then(Json::as_str)
                .and_then(|id| evidence.get(id).copied());
            is(at(observed, "execution"), "completed")
                && is(at(observed, "readback"), "matched")
                && strict_eq(
                    at(observed, "persistedDigest"),
                    row.get("expectedPersistedDigest"),
                )
        });
    if complete {
        "accepted_complete"
    } else if evidence_rows
        .iter()
        .any(|row| !one_of(row.get("execution"), &["not_run", "unknown"]))
    {
        "accepted_partial"
    } else {
        "accepted_unverified"
    }
}

/// The proposal's `{ operation, rows }`, which `rowManifestDigest` seals.
fn row_manifest(proposal: Option<&Json>) -> Json {
    let mut manifest = Object::new();
    for key in ["operation", "rows"] {
        if let Some(value) = at(proposal, key) {
            manifest.set(key, value.clone());
        }
    }
    Json::Object(manifest)
}

fn copy_fields(source: &Object, keys: &[&str], into: &mut Object) {
    for key in keys {
        if let Some(value) = source.get(key) {
            into.set(*key, value.clone());
        }
    }
}

/// The text of the decision artifact: what the person decided about which proposal.
pub(crate) fn decision_artifact(record: &Object) -> String {
    let proposal = record.get("proposal");
    let mut sealed_proposal = Object::new();
    if let Some(digest) = at(proposal, "digest") {
        sealed_proposal.set("digest", digest.clone());
    }
    sealed_proposal.set("rowManifest", row_manifest(proposal));
    let mut artifact = Object::new();
    copy_fields(record, &["decisionId", "identity", "task"], &mut artifact);
    artifact.set("proposal", Json::Object(sealed_proposal));
    copy_fields(
        record,
        &["meaningDecision", "reviewEvidence"],
        &mut artifact,
    );
    stringify(&stable(&Json::Object(artifact)))
}

fn binding_digest_holds(binding: &Object) -> bool {
    strict_eq(
        binding.get("digest"),
        Some(&Json::String(hash(&Json::Object(
            binding.without("digest"),
        )))),
    )
}

/// Whether the observed review evidence is the evidence of this task and proposal.
fn review_matches_proposal(record: &Object) -> bool {
    let review = record.get("reviewEvidence");
    if is(at(review, "status"), "unavailable") {
        return true;
    }
    let binding = at(review, "proposalBinding");
    let proposal = record.get("proposal");
    let task = record.get("task");
    let request = at(binding, "request");
    let Some(row) = rows_of(record).first() else {
        return false;
    };
    strict_eq(at(binding, "digest"), at(proposal, "digest"))
        && strict_eq(at(binding, "contentDigest"), row.get("rawGuardDigest"))
        && strict_eq(at(at(binding, "rawInput"), "slug"), row.get("target"))
        && strict_eq(at(task, "label"), at(request, "outcome"))
        && request.is_some_and(|request| {
            strict_eq(
                at(task, "digest"),
                Some(&Json::String(text_digest(&stringify(request)))),
            )
        })
        && same_identity(at(binding, "identity"), record.get("identity"))
}

fn artifact_digest<'a>(record: &'a Object, role: &str) -> Option<&'a Json> {
    at(
        at(at(record.get("proposal"), "artifacts"), role),
        "contentDigest",
    )
}

/// The artifacts name the first row's bytes and the decision's text.
fn artifacts_bound(record: &Object) -> bool {
    let row = rows_of(record).first();
    strict_eq(
        artifact_digest(record, "retainedBefore"),
        at(row, "rawGuardDigest"),
    ) && strict_eq(
        artifact_digest(record, "preview"),
        at(row, "expectedPersistedDigest"),
    ) && strict_eq(
        artifact_digest(record, "decision"),
        Some(&Json::String(text_digest(&decision_artifact(record)))),
    )
}

pub(crate) fn prepare(input: &Json) -> Result<PrepareAnswer, RecordError> {
    let raw = input.as_object().ok_or(RecordError::Invalid(
        "Meaning transition v2 input is not an object.",
    ))?;
    if is_null(raw.get("meaningDecision")) {
        return Ok(PrepareAnswer::NotCreated {
            reason: "meaning_decision_unavailable",
        });
    }
    let raw_proposal = raw.get("proposal");
    let mut proposal = raw_proposal
        .and_then(Json::as_object)
        .cloned()
        .ok_or(RecordError::Invalid("Proposal is invalid."))?;
    proposal.set(
        "rowManifestDigest",
        Json::String(hash(&row_manifest(raw_proposal))),
    );
    let mut content = Object::new();
    content.set("schema", Json::text(SCHEMA));
    for (key, value) in raw.iter() {
        content.set(key, value.clone());
    }
    content.set("proposal", Json::Object(proposal.clone()));
    let decision_text = decision_artifact(&content);
    let unsealed = proposal
        .get("artifacts")
        .and_then(Json::as_object)
        .filter(|artifacts| !artifacts.contains("decision"))
        .cloned();
    if let Some(mut artifacts) = unsealed {
        // No decision artifact yet: seal the one this decision writes.
        let digest = text_digest(&decision_text);
        let mut sealed = Object::new();
        sealed.set(
            "ref",
            Json::String(format!(
                "{ARTIFACT_REF_PREFIX}{}.artifact",
                digest.trim_start_matches("sha256:")
            )),
        );
        sealed.set("contentDigest", Json::String(digest));
        artifacts.set("decision", Json::Object(sealed));
        proposal.set("artifacts", Json::Object(artifacts));
        content.set("proposal", Json::Object(proposal));
    }
    let review = content.get("reviewEvidence");
    if is(at(review, "status"), "observed")
        && !at(review, "proposalBinding")
            .and_then(Json::as_object)
            .is_some_and(binding_digest_holds)
    {
        return Err(RecordError::Invalid(
            "Meaning transition v2 proposal binding digest is invalid.",
        ));
    }
    if rows_of(&content).len() != 1 || !artifacts_bound(&content) {
        return Err(RecordError::Invalid(
            "Meaning transition v2 artifact roles are not bound to the sealed row and decision bytes.",
        ));
    }
    let mut record = content;
    record.set("outcome", Json::text(derive_outcome(&record)));
    let digest = hash_object(&record);
    record.set("recordDigest", digest);
    validate(&record).map_err(RecordError::Invalid)?;
    if !review_matches_proposal(&record) {
        return Err(RecordError::Invalid(
            "Meaning transition v2 review evidence does not match its task and proposal.",
        ));
    }
    Ok(PrepareAnswer::Snapshot {
        record: Json::Object(record),
        decision_artifact: decision_text,
    })
}

/// Every digest the record carries holds.
pub(crate) fn verifies(record: &Object) -> bool {
    let review = at(record.get("reviewEvidence"), "proposalBinding");
    validate(record).is_ok()
        && artifacts_bound(record)
        && strict_eq(
            at(record.get("proposal"), "rowManifestDigest"),
            Some(&Json::String(hash(&row_manifest(record.get("proposal"))))),
        )
        && (!is(at(record.get("reviewEvidence"), "status"), "observed")
            || review
                .and_then(Json::as_object)
                .is_some_and(binding_digest_holds))
        && review_matches_proposal(record)
        && strict_eq(
            record.get("recordDigest"),
            Some(&hash_object(&record.without("recordDigest"))),
        )
}

/// The Markdown header name of a record field.
fn header_name(key: &str) -> &str {
    match key {
        "eventId" => "event_id",
        "createdAt" => "created_at",
        "decisionId" => "decision_id",
        "recordDigest" => "record_digest",
        other => other,
    }
}

fn field_name(header: &str) -> &str {
    match header {
        "event_id" => "eventId",
        "created_at" => "createdAt",
        "decision_id" => "decisionId",
        "record_digest" => "recordDigest",
        other => other,
    }
}

pub(crate) fn serialize(record: &Object) -> Result<String, RecordError> {
    validate(record).map_err(RecordError::Invalid)?;
    let mut markdown = String::from("---\n");
    for (index, (key, value)) in record.without("remainingQuestions").iter().enumerate() {
        if index > 0 {
            markdown.push('\n');
        }
        markdown.push_str(header_name(key));
        markdown.push_str(": ");
        markdown.push_str(&stringify(value));
    }
    markdown.push_str(QUESTIONS_HEADING);
    let questions = record
        .get("remainingQuestions")
        .and_then(Json::as_array)
        .unwrap_or_default();
    if questions.is_empty() {
        markdown.push_str(NO_QUESTIONS);
    }
    for (index, question) in questions.iter().enumerate() {
        if index > 0 {
            markdown.push('\n');
        }
        markdown.push_str("- ");
        markdown.push_str(&stringify(question));
    }
    markdown.push('\n');
    if markdown.len() > LIMIT {
        return Err(RecordError::TooLarge);
    }
    Ok(markdown)
}

pub(crate) fn assert_link(previous: &Object, next: &Object) -> Result<(), RecordError> {
    validate(previous).map_err(RecordError::Invalid)?;
    validate(next).map_err(RecordError::Invalid)?;
    let link = next.get("previous");
    let field = |record: &Object, key: &str| record.get(key).cloned();
    let linked = is(next.get("phase"), "terminal")
        && link.is_some_and(|link| link.as_object().is_some())
        && strict_eq(at(link, "eventId"), previous.get("eventId"))
        && strict_eq(at(link, "createdAt"), previous.get("createdAt"))
        && strict_eq(at(link, "recordDigest"), previous.get("recordDigest"))
        && strict_eq(next.get("decisionId"), previous.get("decisionId"))
        && same_identity(next.get("identity"), previous.get("identity"))
        && ["task", "proposal", "meaningDecision", "reviewEvidence"]
            .iter()
            .all(|key| same(field(next, key).as_ref(), field(previous, key).as_ref()))
        && same_correlation_basis(next.get("acpCorrelation"), previous.get("acpCorrelation"));
    if linked {
        Ok(())
    } else {
        Err(RecordError::ChainBroken)
    }
}

/// The correlation a terminal record keeps from its decision: all of it but the permission.
fn same_correlation_basis(left: Option<&Json>, right: Option<&Json>) -> bool {
    if !strict_eq(at(left, "status"), at(right, "status")) {
        return false;
    }
    if is(at(left, "status"), "unavailable") || is(at(right, "status"), "unavailable") {
        return same(left, right);
    }
    ["sessionId", "toolCallId", "requestId", "evidence"]
        .iter()
        .all(|key| strict_eq(at(left, key), at(right, key)))
}

/// `---\n<header>` and the questions, split as the TypeScript reader's pattern split them: the
/// first questions heading after which the text still ends in a line break.
fn split_envelope(markdown: &str) -> Option<(&str, &str)> {
    let body = markdown.strip_prefix("---\n")?;
    let mut from = 0;
    while let Some(found) = body.get(from..)?.find(QUESTIONS_HEADING) {
        let at = from + found;
        let rest = body.get(at + QUESTIONS_HEADING.len()..)?;
        if let Some(questions) = rest.strip_suffix('\n') {
            return Some((body.get(..at)?, questions));
        }
        from = at + 1;
    }
    None
}

/// `name: value` with a name of ASCII letters, digits and `_` that starts with a letter, and a
/// value on one line, where `\r`, U+2028 and U+2029 also end a line.
fn header_line(line: &str) -> Option<(&str, &str)> {
    let (name, value) = line.split_once(": ")?;
    let mut bytes = name.bytes();
    let starts_with_letter = bytes.next().is_some_and(|byte| byte.is_ascii_alphabetic());
    if !starts_with_letter
        || !bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        || value.contains(['\r', '\u{2028}', '\u{2029}'])
    {
        return None;
    }
    Some((name, value))
}

fn unreadable(detail: &str) -> RecordError {
    RecordError::Unreadable(detail.to_string())
}

pub(crate) fn parse(markdown: &str) -> Result<Object, RecordError> {
    if markdown.len() > LIMIT {
        return Err(RecordError::TooLarge);
    }
    let (header, questions) = split_envelope(markdown)
        .ok_or_else(|| unreadable("Meaning transition v2 envelope is invalid."))?;
    let mut record = Object::new();
    for line in header.split('\n') {
        let (name, value) = header_line(line)
            .ok_or_else(|| unreadable("Meaning transition v2 metadata is invalid."))?;
        let key = field_name(name);
        if record.contains(key) {
            return Err(unreadable(
                "Meaning transition v2 metadata repeats a field.",
            ));
        }
        record.set(key, read_json(value)?);
    }
    let questions = if questions == NO_QUESTIONS {
        Vec::new()
    } else {
        questions
            .split('\n')
            .map(|line| {
                line.strip_prefix("- ")
                    .ok_or_else(|| unreadable("Meaning transition v2 questions are invalid."))
                    .and_then(read_json)
            })
            .collect::<Result<_, _>>()?
    };
    record.set("remainingQuestions", Json::Array(questions));
    if !verifies(&record) {
        return Err(RecordError::Unverified);
    }
    Ok(record)
}
