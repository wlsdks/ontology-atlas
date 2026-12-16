//! What proves that an agent saw the text a write replaces: `expected_revision`, compared with the
//! file's bytes, or the older `expected_mtime`, compared as `expected_mtime` says. A write that
//! replaces text on disk needs one of them. A write without it, or with one that names another
//! version, changes nothing, and its refusal carries the revision and the whole text of the file now,
//! so the next call can succeed without another read.

use confined_files::{ConfinedPath, ModifiedTime};
use vault_document::{BodyMode, FULL_BODY_MAX_CHARS, describe_body_delivery};
use vault_edit::{
    FieldPatch, NodeFields, Setting, SourceDocument, check_identity_patch, stored_setting,
};

use super::expected_mtime::is_current;
use super::object_checks::member;
use crate::arguments::Arguments;
use crate::error::{CurrentDetails, CurrentText, ErrorCode, ToolError};
use crate::revision::Revision;
use crate::tools::argument_checks::{argument, optional_non_negative_number};
use crate::tools::get_concepts::full_body_hint;
use crate::write_checkpoint::Permit;

/// The two arguments that guard one file of a call.
#[derive(Debug, Clone, Copy)]
pub struct GuardNames {
    pub revision: &'static str,
    pub time: &'static str,
}

/// The guards of the node a call names.
pub const NODE: GuardNames = GuardNames {
    revision: "expected_revision",
    time: "expected_mtime",
};

/// The guards of the node a merge keeps.
pub const SURVIVOR: GuardNames = GuardNames {
    revision: "expected_into_revision",
    time: "expected_into_mtime",
};

/// What a write without a guard would replace, as its refusal names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Replaced {
    Body,
    Keys(Vec<String>),
    File,
}

impl Replaced {
    /// What `patch` and `body` replace of `source`, or `None` when they only add keys or set the
    /// values it already has. A removed key is replaced by nothing, so it counts. A patch that changes
    /// the node's identity is refused whatever it sends, so it is not told to send a guard first.
    pub fn by_patch(
        source: &SourceDocument,
        patch: &FieldPatch,
        body: Option<&str>,
    ) -> Option<Self> {
        let held = NodeFields::from_frontmatter(source.document.frontmatter());
        if check_identity_patch(&held, patch).is_err() {
            return None;
        }
        if body.is_some() {
            return Some(Self::Body);
        }
        let keys: Vec<String> = patch
            .iter()
            .filter(|(key, value)| {
                held.get(key).is_some_and(|now| {
                    matches!(value, Setting::Null)
                        || stored_setting(key, now.clone()) != stored_setting(key, value.clone())
                })
            })
            .map(|(key, _)| key.clone())
            .collect();
        (!keys.is_empty()).then_some(Self::Keys(keys))
    }

    fn words(&self) -> String {
        match self {
            Self::Body => "its body".to_string(),
            Self::Keys(keys) => format!("{} on disk", keys.join(", ")),
            Self::File => "the file".to_string(),
        }
    }
}

/// The guard a call sent for one file, either, both or neither.
#[derive(Debug, Clone, Copy)]
pub struct SentGuard {
    names: GuardNames,
    revision: Option<Revision>,
    time: Option<f64>,
}

fn not_a_revision(name: &str) -> ToolError {
    ToolError::invalid(format!(
        "{name} must be the revision a full read answered: 16 characters from 0-9 and a-f."
    ))
}

impl SentGuard {
    pub fn of(arguments: &Arguments, names: GuardNames) -> Result<Self, ToolError> {
        let time = optional_non_negative_number(arguments, names.time)?;
        let revision = argument(arguments, names.revision)?
            .map(|sent| {
                sent.as_str()
                    .and_then(Revision::parse)
                    .ok_or_else(|| not_a_revision(names.revision))
            })
            .transpose()?;
        Ok(Self {
            names,
            revision,
            time,
        })
    }

    /// The guard of one row of a batch, which `label` names.
    pub fn of_row(members: &[(String, Setting)], label: &str) -> Result<Self, ToolError> {
        let names = NODE;
        let time = match member(members, names.time) {
            None => None,
            Some(Setting::Number(number)) if number.is_finite() && *number >= 0.0 => Some(*number),
            Some(_) => {
                return Err(ToolError::invalid(format!(
                    "{label}.{} must be a non-negative finite number.",
                    names.time
                )));
            }
        };
        let revision = member(members, names.revision)
            .map(|sent| {
                sent.as_text()
                    .and_then(Revision::parse)
                    .ok_or_else(|| not_a_revision(&format!("{label}.{}", names.revision)))
            })
            .transpose()?;
        Ok(Self {
            names,
            revision,
            time,
        })
    }

    pub fn is_sent(&self) -> bool {
        self.revision.is_some() || self.time.is_some()
    }

    /// Whether the bytes of the file were compared, not only its time: only such a write answers the
    /// revision it leaves.
    pub fn compares_bytes(&self) -> bool {
        self.revision.is_some()
    }

    /// Whether the guard names another version than `source`, which is `file` as the write read it.
    /// The revision decides when both were sent.
    pub fn is_stale(
        &self,
        permit: &Permit<'_>,
        file: &ConfinedPath,
        source: &SourceDocument,
    ) -> bool {
        match (self.revision, self.time) {
            (Some(revision), _) => revision != revision_of(source),
            (None, Some(time)) => !is_current(permit, time, file, source),
            (None, None) => false,
        }
    }

    /// Refuses a write that replaces text with no guard, and one whose guard names another version.
    pub fn check(
        &self,
        permit: &Permit<'_>,
        slug: &str,
        replaced: Option<&Replaced>,
        file: &ConfinedPath,
        source: &SourceDocument,
    ) -> Result<(), ToolError> {
        if let Some(refusal) = self.missing(slug, replaced, source) {
            return Err(refusal);
        }
        if self.is_stale(permit, file, source) {
            return Err(self.stale(slug, source));
        }
        Ok(())
    }

    /// The refusal of a write that replaces text and sent no guard.
    pub fn missing(
        &self,
        slug: &str,
        replaced: Option<&Replaced>,
        source: &SourceDocument,
    ) -> Option<ToolError> {
        let replaced = replaced.filter(|_| !self.is_sent())?;
        let name = self.names.revision;
        let now = revision_of(source);
        Some(ToolError::with_current(
            ErrorCode::GuardRequired,
            format!(
                "{slug} needs {name}: this call replaces {}. It is at revision {now} now, and its whole text is in current. If your change still fits that text, send the same call with {name}: \"{now}\".",
                replaced.words()
            ),
            current_text(source),
        ))
    }

    fn stale(&self, slug: &str, source: &SourceDocument) -> ToolError {
        let name = self.names.revision;
        let now = revision_of(source);
        let sent = match (self.revision, self.time) {
            (Some(revision), _) => format!("revision {revision}"),
            (None, time) => format!(
                "the time {} names ({})",
                self.names.time,
                ModifiedTime::from_milliseconds(time.unwrap_or_default()).javascript_text()
            ),
        };
        ToolError::with_current(
            ErrorCode::VaultConflict,
            format!(
                "{slug} changed after {sent}; it is at {now} now. Nothing was changed. Its whole text is in current: merge your change into it, then send the call again with {name}: \"{now}\"."
            ),
            current_text(source),
        )
    }

    /// What an answer says of a time that was sent: that it can miss an edit, or that it was not read.
    pub fn notice(&self) -> Option<String> {
        self.time?;
        let GuardNames { revision, time } = self.names;
        Some(if self.revision.is_some() {
            format!("{time} was not compared: {revision} decides when both are sent.")
        } else {
            format!(
                "{time} compares times and can miss an edit that keeps the time. Read the node with get_concepts(body:\"full\") and send its revision as {revision}."
            )
        })
    }
}

/// The revision of the bytes `source` was read from; a source document is exact UTF-8, so its text is
/// its bytes.
pub fn revision_of(source: &SourceDocument) -> Revision {
    Revision::of(source.raw.as_bytes())
}

/// `notices` as the one `notice` an answer has room for.
pub fn joined(notices: impl IntoIterator<Item = Option<String>>) -> Option<Setting> {
    let said: Vec<String> = notices.into_iter().flatten().collect();
    (!said.is_empty()).then(|| Setting::Text(said.join(" ")))
}

/// The file as `get_concepts` with `body: "full"` gives it, beside its revision: both from the one
/// read in `source`.
fn current_text(source: &SourceDocument) -> CurrentDetails {
    let delivery = describe_body_delivery(
        &source.body(),
        BodyMode::Full,
        FULL_BODY_MAX_CHARS,
        Some(&full_body_hint()),
    );
    CurrentDetails {
        revision: revision_of(source),
        current: CurrentText {
            frontmatter: source.document.frontmatter().clone(),
            body: delivery.text,
            body_info: delivery.info,
        },
    }
}
