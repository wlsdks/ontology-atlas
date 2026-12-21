//! The shape of an organization document (`docs/specs/2026-12-04-organization-shape.md`): the
//! seven types and their folders, the three bases, the relation table, which is data here and
//! nowhere else, and the fact every type may carry.

use icu_normalizer::ComposingNormalizerBorrowed;
use icu_properties::CodePointMapData;
use icu_properties::props::GeneralCategory;
use serde::Serialize;

use crate::source_text::squash;

/// The folder every organization document lives under.
pub const ORGANIZATION_DIR: &str = "organization";

/// The type whose folder holds `slug` when it names an organization document:
/// `organization/<a type's folder>/<name>`, one segment, the name not starting with `_` (the
/// folder's furniture) or `.`.
pub fn type_of_document_slug(slug: &str) -> Option<DocumentType> {
    let mut parts = slug.split('/');
    let (Some(organization), Some(folder), Some(name), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    let plain_name = !name.is_empty() && !name.starts_with(['_', '.']) && !name.contains('\\');
    (organization == ORGANIZATION_DIR && plain_name)
        .then(|| DocumentType::of_folder(folder))
        .flatten()
}

/// The seven kinds of document, in the shape's order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DocumentType {
    Unit,
    Role,
    System,
    Work,
    Decision,
    Commitment,
    Goal,
}

impl DocumentType {
    pub const ALL: [DocumentType; 7] = [
        Self::Unit,
        Self::Role,
        Self::System,
        Self::Work,
        Self::Decision,
        Self::Commitment,
        Self::Goal,
    ];

    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.name() == name)
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Unit => "unit",
            Self::Role => "role",
            Self::System => "system",
            Self::Work => "work",
            Self::Decision => "decision",
            Self::Commitment => "commitment",
            Self::Goal => "goal",
        }
    }

    /// The folder under `organization/` a document of this type lives in.
    pub fn folder(self) -> &'static str {
        match self {
            Self::Unit => "units",
            Self::Role => "roles",
            Self::System => "systems",
            Self::Work => "work",
            Self::Decision => "decisions",
            Self::Commitment => "commitments",
            Self::Goal => "goals",
        }
    }

    pub fn of_folder(folder: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.folder() == folder)
    }

    /// The relations a document of this type is expected to answer; one with no standing claim is
    /// not known yet.
    pub fn expected(self) -> &'static [&'static str] {
        match self {
            Self::Unit => &[],
            Self::Role => &["in"],
            Self::System => &["owned_by"],
            Self::Work => &["done_by"],
            Self::Decision => &["decided_by"],
            Self::Commitment => &["promised_by", "promised_to", "due", "state"],
            Self::Goal => &["wanted_by"],
        }
    }
}

/// How the engineer knows what a claim says.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Basis {
    Written,
    Said,
    Seen,
}

impl Basis {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "written" => Some(Self::Written),
            "said" => Some(Self::Said),
            "seen" => Some(Self::Seen),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Written => "written",
            Self::Said => "said",
            Self::Seen => "seen",
        }
    }
}

/// What a relation's answer is: a link to another document of one of these types, or a literal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnswerKind {
    Link(&'static [DocumentType]),
    Literal,
}

/// One row of the relation table.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Relation {
    pub subject: DocumentType,
    pub says: &'static str,
    pub answer: AnswerKind,
    /// The organization has one answer at a time, so two standing answers differ.
    pub one_at_a_time: bool,
}

impl Relation {
    /// The claim key that holds the answer: `to` for a link, `value` for a literal.
    pub fn answer_key(&self) -> &'static str {
        match self.answer {
            AnswerKind::Link(_) => "to",
            AnswerKind::Literal => "value",
        }
    }
}

const UNIT_OR_ROLE: &[DocumentType] = &[DocumentType::Unit, DocumentType::Role];

const fn link(
    subject: DocumentType,
    says: &'static str,
    targets: &'static [DocumentType],
    one_at_a_time: bool,
) -> Relation {
    Relation {
        subject,
        says,
        answer: AnswerKind::Link(targets),
        one_at_a_time,
    }
}

const fn literal(subject: DocumentType, says: &'static str) -> Relation {
    Relation {
        subject,
        says,
        answer: AnswerKind::Literal,
        one_at_a_time: true,
    }
}

/// What each type may say, in the shape's order; the overview lists relations in this order.
pub const RELATIONS: [Relation; 28] = {
    use DocumentType::{Commitment, Decision, Goal, Role, System, Unit, Work};
    [
        link(Unit, "part_of", &[Unit], true),
        literal(Unit, "ended"),
        link(Role, "in", &[Unit], true),
        link(Role, "reports_to", &[Role], true),
        literal(Role, "held_by"),
        literal(Role, "ended"),
        link(System, "owned_by", UNIT_OR_ROLE, true),
        link(System, "access_granted_by", UNIT_OR_ROLE, false),
        link(Work, "done_by", UNIT_OR_ROLE, false),
        link(Work, "uses", &[System], false),
        link(Work, "needs", &[Decision], false),
        literal(Work, "steps"),
        literal(Work, "takes"),
        link(Work, PART_OF, &[Work], true),
        link(Work, THEN, &[Work], false),
        link(Decision, "decided_by", UNIT_OR_ROLE, true),
        literal(Decision, "threshold"),
        literal(Decision, "outcome"),
        link(Decision, "about", &[Work, System, Goal], false),
        link(Commitment, "promised_by", UNIT_OR_ROLE, true),
        link(Commitment, "promised_to", UNIT_OR_ROLE, true),
        literal(Commitment, "due"),
        literal(Commitment, "state"),
        link(Commitment, "about", &[System, Work, Decision, Goal], false),
        link(Goal, "wanted_by", UNIT_OR_ROLE, false),
        link(Goal, "opposed_by", UNIT_OR_ROLE, false),
        link(Goal, "pulls_against", &[Goal], false),
        link(Goal, CHANGES, &[Work], false),
    ]
};

/// The row for `says` on a document of `subject`, and its place in the table. A linear look over
/// 28 rows, cheaper than building a map.
pub fn relation(subject: DocumentType, says: &str) -> Option<(usize, &'static Relation)> {
    RELATIONS
        .iter()
        .enumerate()
        .find(|(_, row)| row.subject == subject && row.says == says)
}

/// What a fact says: a named value about its own document's subject, on a document of any type,
/// with one answer at a time and never expected.
pub const FACT: &str = "fact";
pub const FACT_NAME_MIN_CHARS: usize = 2;
pub const FACT_NAME_MAX_CHARS: usize = 40;
pub const FACT_VALUE_MAX_CHARS: usize = 80;

/// A fact's `says` in every answer: `fact:` and the name shown, the one written first in its
/// document.
pub fn fact_says(name: &str) -> String {
    format!("{FACT}:{name}")
}

/// The name in a fact's `says`, `None` for any other relation's word.
pub fn fact_name(says: &str) -> Option<&str> {
    says.strip_prefix(FACT)?.strip_prefix(':')
}

/// A fact's name or value as written, without the characters nobody sees: every control and format
/// character (zero-width space, byte-order mark, direction overrides) is dropped, white space
/// aside, which [`squash`] then joins into single spaces.
pub fn visible_text(text: &str) -> String {
    let categories = CodePointMapData::<GeneralCategory>::new();
    let shown = text
        .chars()
        .filter(|character| {
            character.is_whitespace()
                || !matches!(
                    categories.get(*character),
                    GeneralCategory::Control | GeneralCategory::Format
                )
        })
        .collect::<String>();
    squash(&shown)
}

/// What two fact names are compared as: their visible text in compatibility form (NFKC, so a
/// fullwidth letter is its plain one) and lowercased, so names that differ only by those, by
/// spacing or by invisible characters are one fact.
pub fn fact_name_key(name: &str) -> String {
    let visible = visible_text(name);
    let compatible = ComposingNormalizerBorrowed::new_nfkc().normalize(&visible);
    squash(&compatible.to_lowercase())
}

/// What a goal's measure says (`docs/specs/2026-12-05-organization-measures.md`, "The shape"):
/// what is counted, one value read on one day, or the value to reach. Said on a goal only, each
/// with a `name` (compared as a fact's name is) and a `value`, never a `to`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MeasureWord {
    Measure,
    Reading,
    AtMost,
    AtLeast,
}

impl MeasureWord {
    pub const ALL: [MeasureWord; 4] = [Self::Measure, Self::Reading, Self::AtMost, Self::AtLeast];

    pub fn parse(says: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|word| word.name() == says)
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Measure => "measure",
            Self::Reading => "reading",
            Self::AtMost => "at_most",
            Self::AtLeast => "at_least",
        }
    }

    /// `at_most` or `at_least`: the value a measure must reach.
    pub fn is_target(self) -> bool {
        matches!(self, Self::AtMost | Self::AtLeast)
    }
}

/// The longest definition of what a measure counts, in visible characters.
pub const MEASURE_VALUE_MAX_CHARS: usize = 200;
/// The longest unit, in visible characters.
pub const UNIT_MAX_CHARS: usize = 12;
/// The keys only one of the measure words may carry: `unit` on `measure`, `sample` on `reading`,
/// `judged` on a target.
pub const UNIT: &str = "unit";
pub const SAMPLE: &str = "sample";
pub const JUDGED: &str = "judged";

/// The most significant digits a reading's or a target's value may have: a double holds 15
/// decimal digits exactly, so a longer value would be drawn and compared rounded.
pub const NUMBER_DIGITS_MAX: usize = 15;

/// A reading's or a target's value as a number: an optional leading minus, ASCII digits, and an
/// optional decimal point with digits after it, at most [`NUMBER_DIGITS_MAX`] of them after the
/// leading zeros. Nothing else (`about 14`, `14 days`, `3,500`, `1e3`, `.5`, `14.`).
pub fn plain_number(text: &str) -> Option<f64> {
    let digits = text.strip_prefix('-').unwrap_or(text);
    let (whole, fraction) = match digits.split_once('.') {
        Some((whole, fraction)) => (whole, Some(fraction)),
        None => (digits, None),
    };
    let all_digits =
        |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    let significant = whole
        .bytes()
        .chain(fraction.unwrap_or_default().bytes())
        .skip_while(|byte| *byte == b'0')
        .count();
    let shaped =
        all_digits(whole) && fraction.is_none_or(all_digits) && significant <= NUMBER_DIGITS_MAX;
    shaped
        .then(|| text.parse::<f64>().ok())
        .flatten()
        .filter(|number| number.is_finite())
}

/// A reading's `sample`: a whole number of cases, at least one, in ASCII digits.
pub fn positive_whole_number(text: &str) -> Option<u32> {
    let digits = !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit());
    digits
        .then(|| text.parse::<u32>().ok())
        .flatten()
        .filter(|number| *number > 0)
}

/// The order of work (`docs/specs/2026-12-05-organization-flow.md`, "The shape"): a step is a
/// work `part_of` its process, a step says `then` of the step a case goes to next, and a goal says
/// `changes` of the step or process it means to change. A unit's `part_of` is the same word in
/// another row of the table.
pub const PART_OF: &str = "part_of";
pub const THEN: &str = "then";
pub const CHANGES: &str = "changes";
/// The key only a `then` claim may carry: the condition under which a case goes that way, one
/// line as the source gives it, at most [`IF_MAX_CHARS`] visible characters.
pub const IF: &str = "if";
/// The longest condition, in visible characters: a short label on an arrow, as long as a fact's
/// value and shorter than a measure's definition.
pub const IF_MAX_CHARS: usize = 80;

/// Whether `says` on a document of `kind` gives the order of work: a step's `part_of` or a `then`.
/// The report and the brief before a meeting list no step.
pub fn is_order_word(kind: DocumentType, says: &str) -> bool {
    kind == DocumentType::Work && (says == PART_OF || says == THEN)
}

/// The relation whose newest claim is its answer: a commitment moves forward by nature.
pub const STATE: &str = "state";
pub const ENDED: &str = "ended";
pub const DUE: &str = "due";
pub const IN: &str = "in";
pub const HELD_BY: &str = "held_by";
/// A relation that is a stance: who wants or opposes a goal.
pub const STANCES: [&str; 2] = ["wanted_by", "opposed_by"];
/// `ended: unknown`: a source says it is gone and gives no date.
pub const ENDED_WITHOUT_DATE: &str = "unknown";

/// A commitment's states and how far along each is; on one day the furthest is its answer.
pub fn commitment_state_rank(state: &str) -> Option<u8> {
    match state {
        "asked" => Some(0),
        "promised" => Some(1),
        "done" | "dropped" => Some(2),
        _ => None,
    }
}

pub fn is_closed_state(state: &str) -> bool {
    matches!(state, "done" | "dropped")
}

/// The frontmatter keys a document may carry.
pub const DOCUMENT_KEYS: [&str; 4] = ["type", "title", "summary", "claims"];
/// The keys a claim may carry.
pub const CLAIM_KEYS: [&str; 16] = [
    "says",
    "name",
    "to",
    "value",
    "basis",
    "by",
    "when",
    "source",
    "quote",
    "since",
    "until",
    "ruled_out",
    UNIT,
    SAMPLE,
    JUDGED,
    IF,
];
pub const RULED_OUT: &str = "ruled_out";
/// The body's sections, always, in this order.
pub const SECTIONS: [&str; 3] = ["Summary", "Open questions", "My reading"];
pub const OPEN_QUESTIONS: &str = "Open questions";
pub const MY_READING: &str = "My reading";
/// The longest quote, in characters after whitespace is squashed.
pub const QUOTE_MAX_CHARS: usize = 200;
/// The shortest quote, in characters that are not whitespace: a few characters are found in almost
/// any source, so they prove nothing.
pub const QUOTE_MIN_CHARS: usize = 4;

/// A day of the calendar written `YYYY-MM-DD` in ASCII digits: dates are compared as text, which
/// this shape keeps in order.
pub fn is_date(text: &str) -> bool {
    let bytes = text.as_bytes();
    let shaped = bytes.len() == 10
        && bytes.iter().enumerate().all(|(index, byte)| match index {
            4 | 7 => *byte == b'-',
            _ => byte.is_ascii_digit(),
        });
    let number = |range: std::ops::Range<usize>| {
        text.get(range)
            .and_then(|digits| digits.parse::<u32>().ok())
    };
    let (Some(year), Some(month), Some(day)) = (number(0..4), number(5..7), number(8..10)) else {
        return false;
    };
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => 0,
    };
    shaped && (1..=days_in_month).contains(&day)
}

/// The day a read is judged on or a write is dated with, made only by [`Day::parse`]: every
/// builder takes one, so a day the page sent unpadded, with a time or another separator never
/// reaches a comparison or a file, where it would order as text among the claims' days.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Day(String);

impl Day {
    /// `text` as a day, `None` when it is not a calendar day written `YYYY-MM-DD` ([`is_date`]).
    pub fn parse(text: &str) -> Option<Self> {
        is_date(text).then(|| Self(text.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for Day {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.0)
    }
}

/// A test's day, written right.
#[cfg(test)]
pub(crate) fn day(text: &str) -> Day {
    Day::parse(text).expect("a calendar day written YYYY-MM-DD")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_type_has_a_folder_that_names_it_back() {
        for kind in DocumentType::ALL {
            assert_eq!(DocumentType::of_folder(kind.folder()), Some(kind));
            assert_eq!(DocumentType::parse(kind.name()), Some(kind));
        }
    }

    #[test]
    fn a_relation_is_found_only_on_the_type_that_may_say_it() {
        assert!(relation(DocumentType::Decision, "decided_by").is_some());
        assert!(relation(DocumentType::System, "decided_by").is_none());
    }

    #[test]
    fn a_document_slug_is_one_name_in_a_type_folder_under_organization() {
        assert_eq!(
            type_of_document_slug("organization/roles/finance-lead"),
            Some(DocumentType::Role)
        );
        for outside in [
            "capabilities/x",
            "organization/_log",
            "organization/roles/_draft",
            "organization/people/dana",
            "organization/roles/a/b",
            "organization/roles/",
            "organization/roles/..",
            "wiki/organization/roles/a",
        ] {
            assert_eq!(type_of_document_slug(outside), None, "{outside}");
        }
    }

    #[test]
    fn fact_names_are_one_fact_across_case_spacing_and_unicode_form_and_two_otherwise() {
        let composed = "\u{D55C}\u{AE00} claims";
        let decomposed = "\u{1112}\u{1161}\u{11AB}\u{1100}\u{1173}\u{11AF} claims";
        for (left, right) in [
            ("monthly claims received", "  Monthly   Claims\tReceived "),
            (composed, decomposed),
        ] {
            assert_eq!(fact_name_key(left), fact_name_key(right), "{left:?}");
        }
        assert_ne!(
            fact_name_key("monthly claims received"),
            fact_name_key("monthly claims paid")
        );
        assert_ne!(
            fact_name_key("monthly claims"),
            fact_name_key("monthlyclaims")
        );
        for invisible in [
            "monthly claims\u{200B}",
            "\u{FEFF}monthly claims",
            "month\u{202E}ly claims",
            "\u{FF4D}\u{FF4F}\u{FF4E}\u{FF54}\u{FF48}\u{FF4C}\u{FF59} \u{FF43}\u{FF4C}\u{FF41}\u{FF49}\u{FF4D}\u{FF53}",
            "\u{3000}monthly\u{3000}claims\u{3000}",
        ] {
            assert_eq!(fact_name_key(invisible), "monthly claims", "{invisible:?}");
        }
        assert_eq!(visible_text("\u{200B}\u{FEFF}\u{7}"), "");
        assert_eq!(visible_text("a\nb"), "a b");
    }

    #[test]
    fn a_plain_number_is_digits_with_an_optional_minus_and_decimal_part_and_nothing_else() {
        for (text, number) in [
            ("14", 14.0),
            ("11.2", 11.2),
            ("-3", -3.0),
            ("0.72", 0.72),
            ("007", 7.0),
            ("123456789012345", 123_456_789_012_345.0),
            ("0.000123456789012345", 0.000_123_456_789_012_345),
            ("-1234567890.12345", -1_234_567_890.123_45),
        ] {
            assert_eq!(plain_number(text), Some(number), "{text}");
        }
        let too_large = format!("1{}", "0".repeat(400));
        for refused in [
            "about 14",
            "14 days",
            "3,500",
            "1e3",
            ".5",
            "14.",
            "+14",
            "- 3",
            "",
            "-",
            "1.2.3",
            "\u{661}4",
            "NaN",
            "inf",
            too_large.as_str(),
            "1234567890123456",
            "10.004000000000001",
            "-0.1234567890123456",
        ] {
            assert_eq!(plain_number(refused), None, "{refused:?}");
        }
    }

    #[test]
    fn a_sample_is_a_whole_number_of_one_case_or_more() {
        assert_eq!(positive_whole_number("412"), Some(412));
        assert_eq!(positive_whole_number("1"), Some(1));
        for refused in ["0", "-4", "4.0", "+4", "", "four", "99999999999"] {
            assert_eq!(positive_whole_number(refused), None, "{refused:?}");
        }
    }

    #[test]
    fn the_four_measure_words_name_themselves_back_and_two_are_targets() {
        for word in MeasureWord::ALL {
            assert_eq!(MeasureWord::parse(word.name()), Some(word));
        }
        assert_eq!(MeasureWord::parse("fact"), None);
        let targets: Vec<_> = MeasureWord::ALL
            .into_iter()
            .filter(|word| word.is_target())
            .collect();
        assert_eq!(targets, [MeasureWord::AtMost, MeasureWord::AtLeast]);
    }

    /// The shape file every writer is handed, from the repository's `templates/`.
    const TEMPLATE: &str = include_str!("../../../../templates/organization/_template.md");

    /// Each word, key, section and limit the judge holds that `template` does not name, its
    /// white space joined so a limit broken across two lines still reads as one.
    fn unnamed_in(template: &str) -> Vec<String> {
        let text = template.split_whitespace().collect::<Vec<_>>().join(" ");
        let words = RELATIONS
            .iter()
            .map(|row| row.says)
            .chain([FACT])
            .chain(MeasureWord::ALL.map(MeasureWord::name))
            .chain(CLAIM_KEYS)
            .chain(DOCUMENT_KEYS)
            .map(|word| format!("`{word}`"));
        let sections = SECTIONS.iter().map(|section| format!("## {section}"));
        let limits = [
            format!("{FACT_NAME_MIN_CHARS} to {FACT_NAME_MAX_CHARS} characters"),
            format!("at most {FACT_VALUE_MAX_CHARS} characters"),
            format!("at most {QUOTE_MAX_CHARS} characters"),
            format!("at most {MEASURE_VALUE_MAX_CHARS} characters"),
            format!("at most {UNIT_MAX_CHARS} characters"),
            format!("at most {NUMBER_DIGITS_MAX} significant digits"),
            format!("at most {IF_MAX_CHARS} characters"),
        ];
        words
            .chain(sections)
            .chain(limits)
            .filter(|named| !text.contains(named.as_str()))
            .collect()
    }

    #[test]
    fn the_shape_file_names_every_word_key_section_and_limit_the_judge_holds() {
        assert_eq!(unnamed_in(TEMPLATE), Vec::<String>::new());
        let without_readings = TEMPLATE.replace("`reading`", "a reading");
        assert_eq!(unnamed_in(&without_readings), ["`reading`"]);
        let older_unit_limit = TEMPLATE.replace("at most 12 characters", "at most 20 characters");
        assert_eq!(unnamed_in(&older_unit_limit), ["at most 12 characters"]);
    }

    #[test]
    fn a_date_is_a_calendar_day_in_ten_ascii_characters() {
        for day in ["2026-11-12", "2024-02-29", "2000-02-29", "2026-12-31"] {
            assert!(is_date(day), "{day}");
        }
        for wrong in [
            "2026-13-45",
            "2026-02-30",
            "2026-02-29",
            "1900-02-29",
            "2026-04-31",
            "2026-00-10",
            "2026-11-00",
            "2026-1-12",
            "20261112",
            "2026/11/12",
            "2026-11-12 ",
            "\u{661}026-11-12",
        ] {
            assert!(!is_date(wrong), "{wrong:?}");
        }
    }
}
