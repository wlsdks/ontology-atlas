//! What proves that an agent saw the text a write replaces: `expected_revision`, compared with the
//! file's bytes, or the older `expected_mtime`, compared as `expected_mtime` says. A write that
//! replaces text on disk needs one of them. A write without it, or with one that names another
//! version, changes nothing, and its refusal carries the revision and the text of the file now, so the
//! next call can succeed without another read. A body longer than a read shows is never replaced: no
//! caller can have seen all of it.

use confined_files::{ConfinedPath, ModifiedTime};
use vault_document::{BodyMode, FULL_BODY_MAX_CHARS, describe_body_delivery};
use vault_edit::{
    FieldPatch, NodeFields, Setting, SourceDocument, check_identity_patch, stored_setting,
};

use super::expected_mtime::is_current;
use super::object_checks::member;
use super::size_caps::grouped;
use crate::arguments::Arguments;
use crate::error::{CurrentDetails, CurrentText, ErrorCode, ToolError};
use crate::revision::Revision;
use crate::tools::argument_checks::{argument, optional_non_negative_number};
use crate::tools::get_concepts::full_body_hint;
use crate::write_checkpoint::Permit;

/// The arguments that guard one file of a call.
#[derive(Debug, Clone, Copy)]
pub struct GuardNames {
    revision: &'static str,
    /// The older guard by time, where the tool ever had one.
    time: Option<&'static str>,
}

/// The fields of a batch row that guard the node it names.
pub const REVISION: &str = "expected_revision";
pub const TIME: &str = "expected_mtime";

/// The guards of the node a call names.
pub const NODE: GuardNames = GuardNames {
    revision: REVISION,
    time: Some(TIME),
};

/// The guards of the node a merge keeps.
pub const SURVIVOR: GuardNames = GuardNames {
    revision: "expected_into_revision",
    time: Some("expected_into_mtime"),
};

/// The guard of the file a rename replaces.
pub const OVERWRITTEN: GuardNames = GuardNames {
    revision: "expected_target_revision",
    time: None,
};

/// What of a file a write needs its guard for, as the refusal names it: the text it replaces, or for
/// a finalize the body its receipt vouches for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Replaced {
    Body,
    Keys(Vec<String>),
    File,
    CertifiedBody,
    /// The `## Competency answers` section of a project.
    Answers,
    /// The note about the node of this slug in `relation_notes`.
    Note(String),
}

impl Replaced {
    /// What `patch` and `body` replace of `source`, or `None` when they only add keys or set the
    /// values it already has. A removed key is replaced by nothing, so it counts, and so does a list
    /// put in another order than a person wrote it in. A patch that changes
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
                    matches!(value, Setting::Null) || *now != stored_setting(key, value.clone())
                })
            })
            .map(|(key, _)| key.clone())
            .collect();
        (!keys.is_empty()).then_some(Self::Keys(keys))
    }

    fn words(&self) -> String {
        match self {
            Self::Body => "replaces its body".to_string(),
            Self::Keys(keys) => format!("replaces {} on disk", keys.join(", ")),
            Self::File => "replaces the file".to_string(),
            Self::CertifiedBody => "certifies its body".to_string(),
            Self::Answers => "replaces its ## Competency answers section".to_string(),
            Self::Note(target) => format!("replaces its note about {target}"),
        }
    }

    /// The refusal of a call that stands for the whole body of `source`, which no read shows whole: a
    /// full read cuts a body this long, and its text sent back would erase the rest.
    pub fn of_unseen_text(&self, slug: &str, source: &SourceDocument) -> Option<ToolError> {
        if !matches!(self, Self::Body | Self::CertifiedBody | Self::Answers) {
            return None;
        }
        let length = chars_past_a_read(source)?;
        Some(ToolError::new(
            ErrorCode::TooLarge,
            format!(
                "{slug} has a body of {} characters and a read shows the first {}, so this call {} without the rest having been read. Nothing was changed. {WHAT_STILL_WORKS}",
                grouped(length),
                grouped(FULL_BODY_MAX_CHARS),
                self.words()
            ),
        ))
    }
}

/// What to do about a body longer than a read shows.
pub const WHAT_STILL_WORKS: &str = "Keys and relations can still be changed: patch_concept with frontmatter alone, add_relations, remove_relation. The body itself is for a person to shorten in the file.";

/// The characters of the body of `source` when a full read cuts it.
pub fn chars_past_a_read(source: &SourceDocument) -> Option<usize> {
    let length = answer_format::utf16::len(&source.body());
    (length > FULL_BODY_MAX_CHARS).then_some(length)
}

/// What `current` holds of `source`, as a refusal names it.
fn shown(source: &SourceDocument) -> String {
    match chars_past_a_read(source) {
        None => "its whole text".to_string(),
        Some(_) => format!(
            "its text, the body cut at {} characters,",
            grouped(FULL_BODY_MAX_CHARS)
        ),
    }
}

/// The guard a call sent for one file, either, both or neither.
#[derive(Debug, Clone, Copy)]
pub struct SentGuard {
    names: GuardNames,
    revision: Option<Revision>,
    time: Option<f64>,
}

fn full_read_of(slug: &str) -> String {
    format!(
        "get_concepts({{slugs:[{}], body:\"full\"}})",
        answer_format::json::quote(slug)
    )
}

fn not_a_revision(name: &str) -> ToolError {
    ToolError::invalid(format!(
        "{name} must be the revision a full read answered: 16 characters from 0-9 and a-f."
    ))
}

impl SentGuard {
    pub fn of(arguments: &Arguments, names: GuardNames) -> Result<Self, ToolError> {
        let time = match names.time {
            Some(name) => optional_non_negative_number(arguments, name)?,
            None => None,
        };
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

    /// The guard of one row of a batch; `at` leads the name of its fields in a refusal (`patches[2].`).
    pub fn of_row(members: &[(String, Setting)], at: &str) -> Result<Self, ToolError> {
        let names = NODE;
        let time = match member(members, TIME) {
            None => None,
            Some(Setting::Number(number)) if number.is_finite() && *number >= 0.0 => Some(*number),
            Some(_) => {
                return Err(ToolError::invalid(format!(
                    "{at}{TIME} must be a non-negative finite number."
                )));
            }
        };
        let revision = member(members, REVISION)
            .map(|sent| {
                sent.as_text()
                    .and_then(Revision::parse)
                    .ok_or_else(|| not_a_revision(&format!("{at}{REVISION}")))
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

    /// The refusal of a guard that names another version than `source`, by its revision or its time
    /// alone: what can be told before the write has its permit.
    pub fn stale_as_read(&self, slug: &str, source: &SourceDocument) -> Option<ToolError> {
        let is_stale = match (self.revision, self.time) {
            (Some(revision), _) => revision != revision_of(source),
            (None, Some(time)) => source
                .modified
                .is_none_or(|now| ModifiedTime::from_milliseconds(time).differs_from(now)),
            (None, None) => false,
        };
        is_stale.then(|| self.stale(slug, source))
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

    /// The refusal of a write that replaces text and sent no guard, or that no guard makes safe.
    pub fn missing(
        &self,
        slug: &str,
        replaced: Option<&Replaced>,
        source: &SourceDocument,
    ) -> Option<ToolError> {
        let replaced = replaced?;
        if let Some(refusal) = replaced.of_unseen_text(slug, source) {
            return Some(refusal);
        }
        if self.is_sent() {
            return None;
        }
        let name = self.names.revision;
        let now = revision_of(source);
        Some(ToolError::with_current(
            ErrorCode::GuardRequired,
            format!(
                "{slug} needs {name}: this call {}. It is at revision {now} now, and {} is in current. If your change still fits that text, send the same call with {name}: \"{now}\".",
                replaced.words(),
                shown(source)
            ),
            current_text(source),
        ))
    }

    /// The refusal of a guard that names a file which is not there any more.
    pub fn gone(&self, slug: &str) -> Option<ToolError> {
        let sent = self.revision?;
        let name = self.names.revision;
        Some(ToolError::new(
            ErrorCode::VaultConflict,
            format!(
                "{slug} was at revision {sent} and is not there now. Nothing was changed. Send the call again without {name}."
            ),
        ))
    }

    /// The refusal of one row of a batch whose guard names another version. Like the refusal of
    /// `patches`, it names the read to make and carries no text: fifty rows may be refused at once.
    pub fn stale_row(&self, label: &str, slug: &str) -> ToolError {
        let version = if self.compares_bytes() {
            "revision"
        } else {
            "version"
        };
        ToolError::new(
            ErrorCode::VaultConflict,
            format!(
                "{label} ({slug}) changed after the {version} it sent. This row changed nothing. Read the node with {}, merge your change into it, and send the row again with the revision it returns.",
                full_read_of(slug)
            ),
        )
    }

    /// The refusal of one row that replaces text of `slug` and sent no guard; like
    /// [`Self::stale_row`] it carries no text.
    pub fn missing_row(&self, label: &str, slug: &str, replaced: &Replaced) -> Option<ToolError> {
        if self.is_sent() {
            return None;
        }
        let name = self.names.revision;
        Some(ToolError::new(
            ErrorCode::GuardRequired,
            format!(
                "{label} ({slug}) needs {name}: this row {}. This row changed nothing. Read the node with {} and send the row again with the revision it returns.",
                replaced.words(),
                full_read_of(slug)
            ),
        ))
    }

    /// The revision a write answers for the text it left: only when its guard compared the bytes. One
    /// made without a guard, or on a file's time, may have left text the caller never read.
    pub fn answered(&self, revision: Revision) -> Option<Setting> {
        self.compares_bytes()
            .then(|| Setting::text(revision.to_string()))
    }

    /// What finalize says of a guard sent beside the first `answers` of a project.
    pub fn not_compared_beside_first_answers(&self) -> Option<String> {
        let name = if self.revision.is_some() {
            self.names.revision
        } else {
            self.time.and(self.names.time)?
        };
        Some(format!(
            "{name} was not compared: the body had no ## Competency answers section, so the answers replaced no text."
        ))
    }

    fn stale(&self, slug: &str, source: &SourceDocument) -> ToolError {
        let name = self.names.revision;
        let now = revision_of(source);
        let sent = match (self.revision, self.time) {
            (Some(revision), _) => format!("revision {revision}"),
            (None, time) => format!(
                "the time {} names ({})",
                self.names.time.unwrap_or_default(),
                ModifiedTime::from_milliseconds(time.unwrap_or_default()).javascript_text()
            ),
        };
        ToolError::with_current(
            ErrorCode::VaultConflict,
            format!(
                "{slug} changed after {sent}; it is at {now} now. Nothing was changed. {} is in current: merge your change into it, then send the call again with {name}: \"{now}\".",
                shown(source).replacen("its", "Its", 1)
            ),
            current_text(source),
        )
    }

    /// What an answer says of a time that was sent: that it can miss an edit, or that it was not read.
    pub fn notice(&self) -> Option<String> {
        self.time?;
        let GuardNames { revision, time } = self.names;
        let time = time?;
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

/// The file as `get_concepts` with `body: "full"` gives it, a long body cut, beside its revision:
/// both from the one read in `source`.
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
