//! What the hand read, in the words of the wire. Nothing of an app leaves the helper any other way.

use hand_rules::seen::{ActSeen, AsAsked, LookSeen, Outcome, PartSeen};
use quiet_hand::{Asked, Look, Part, Report};

const LONGEST: usize = 80;
const MOST_NEW: usize = 20;

/// The text, and whether nothing was cut off.
fn cut(text: &str) -> (String, bool) {
    match text.char_indices().nth(LONGEST) {
        Some((end, _)) => (text[..end].to_owned(), false),
        None => (text.to_owned(), true),
    }
}

fn part_seen(part: &Part) -> PartSeen {
    let (name, is_whole_name) = cut(&part.name);
    // The hand never asks for the value of a password field; it would not pass here either.
    let value = part.value.as_deref().filter(|_| !part.secret).map(cut);
    let is_whole_value = value.as_ref().is_none_or(|(_, whole)| *whole);
    PartSeen {
        id: part.id,
        depth: part.depth,
        role: part.role.clone(),
        name,
        value: value.map(|(value, _)| value),
        whole: is_whole_name && is_whole_value,
    }
}

pub(crate) fn look_seen(look: &Look) -> LookSeen {
    LookSeen {
        parts: look.parts.iter().map(part_seen).collect(),
        cut_short: look.cut_short,
        covered: look.covered,
    }
}

/// `part` is the number of the part that was meant.
pub(crate) fn act_seen(report: &Report, after: Option<&Look>, part: Option<u32>) -> ActSeen {
    let as_asked = match &report.asked {
        Asked::NoEnd => AsAsked::NoEnd,
        Asked::So => AsAsked::So,
        Asked::NotSo { now } => AsAsked::NotSo { now: cut(now).0 },
        Asked::Unknown => AsAsked::Unknown,
    };
    ActSeen {
        outcome: match report.outcome {
            quiet_hand::Outcome::Changed => Outcome::Changed,
            quiet_hand::Outcome::NothingChanged => Outcome::NothingChanged,
            quiet_hand::Outcome::Unknown => Outcome::Unknown,
        },
        as_asked,
        part: part.filter(|id| after.is_some_and(|look| holds(look, *id))),
        new: report
            .change
            .new
            .iter()
            .take(MOST_NEW)
            .map(part_seen)
            .collect(),
        after: after.map(look_seen),
        still_changing: report.still_changing,
        came_forward: report.came_forward,
        took_ms: report.took_ms,
    }
}

/// Something went into a field and the field then held something else. That is no refusal: the app is not
/// as it was.
pub(crate) fn not_taken(now: &str, after: Option<&Look>, part: Option<u32>) -> ActSeen {
    ActSeen {
        as_asked: AsAsked::NotSo { now: cut(now).0 },
        part: part.filter(|id| after.is_some_and(|look| holds(look, *id))),
        ..cannot_tell(after.map(look_seen))
    }
}

/// Of an act that went out and whose end nobody saw.
pub(crate) const fn cannot_tell(after: Option<LookSeen>) -> ActSeen {
    ActSeen {
        outcome: Outcome::Unknown,
        as_asked: AsAsked::Unknown,
        part: None,
        new: Vec::new(),
        after,
        still_changing: false,
        came_forward: false,
        took_ms: 0,
    }
}

fn holds(look: &Look, id: u32) -> bool {
    look.parts.iter().any(|part| part.id == id)
}

/// Whether an agent that says `said` may have read it on this part. It may have been given the beginning
/// of a long text only.
pub(crate) fn reads_as(part: &Part, said: &str) -> bool {
    let said = said.trim();
    let is_a_beginning = said.chars().count() >= LONGEST;
    let same = |text: &str| {
        let text = text.trim();
        text == said || is_a_beginning && text.starts_with(said)
    };
    !said.is_empty()
        && (same(&part.name)
            || part.value.as_deref().is_some_and(same)
            || part.beside.as_deref().is_some_and(same))
}

/// Whether only a look tells which part is meant: the name alone would go for a number, or for a text it
/// is only the beginning of.
pub(crate) fn needs_a_look(name: &str) -> bool {
    name.trim().parse::<u32>().is_ok() || name.chars().count() >= LONGEST
}

#[cfg(test)]
mod tests {
    use quiet_hand::Change;

    use super::*;

    fn part(id: u32, name: &str, value: Option<&str>) -> Part {
        Part {
            id,
            role: "TextField".to_owned(),
            name: name.to_owned(),
            value: value.map(str::to_owned),
            ..Part::default()
        }
    }

    #[test]
    fn a_text_is_whole_only_when_nothing_was_cut_off() {
        let (exact, longer) = ("가".repeat(80), "가".repeat(81));
        for (name, value, whole) in [
            (exact.as_str(), Some(exact.as_str()), true),
            (&exact, None, true),
            (&longer, None, false),
            (&exact, Some(&longer), false),
        ] {
            let seen = part_seen(&part(1, name, value));
            assert_eq!(seen.whole, whole);
            assert_eq!(seen.name, exact);
            assert!(seen.value.is_none_or(|value| value == exact));
        }
    }

    #[test]
    fn the_value_of_a_password_field_is_never_told() {
        let secret = Part {
            secret: true,
            ..part(1, "Password", Some("hunter2"))
        };
        let look = Look {
            parts: vec![secret.clone()],
            ..Look::default()
        };
        let report = Report {
            outcome: quiet_hand::Outcome::Changed,
            asked: Asked::NoEnd,
            change: Change {
                new: vec![secret],
                ..Change::default()
            },
            focus: None,
            still_changing: false,
            came_forward: false,
            took_ms: 1,
        };
        let told = serde_json::to_string(&act_seen(&report, Some(&look), Some(1))).expect("writes");
        assert!(told.contains("Password"));
        assert!(!told.contains("hunter2"), "{told}");
    }

    #[test]
    fn no_more_than_twenty_new_parts_are_told_and_a_part_that_went_has_no_number() {
        let new: Vec<Part> = (0..30).map(|id| part(id, "one", None)).collect();
        let look = Look {
            parts: new.clone(),
            ..Look::default()
        };
        let report = Report {
            outcome: quiet_hand::Outcome::Changed,
            asked: Asked::NotSo {
                now: "x".repeat(90),
            },
            change: Change {
                new,
                ..Change::default()
            },
            focus: None,
            still_changing: true,
            came_forward: true,
            took_ms: 12,
        };
        let seen = act_seen(&report, Some(&look), Some(99));
        assert_eq!((seen.new.len(), seen.part), (20, None));
        assert_eq!(act_seen(&report, Some(&look), Some(7)).part, Some(7));
        assert_eq!(act_seen(&report, None, Some(7)).part, None);
        assert_eq!(
            seen.as_asked,
            AsAsked::NotSo {
                now: "x".repeat(80)
            }
        );
    }

    #[test]
    fn a_part_is_known_by_what_an_agent_could_read_on_it() {
        let long = "a".repeat(200);
        let one = Part {
            beside: Some("Wi-Fi".to_owned()),
            ..part(1, "Save", Some(&long))
        };
        for said in ["Save", " Save ", "Wi-Fi", &long, &long[..80]] {
            assert!(reads_as(&one, said), "{said}");
        }
        for said in ["", " ", "Sav", "save", &long[..79]] {
            assert!(!reads_as(&one, said), "{said}");
        }
    }

    #[test]
    fn a_name_that_is_a_number_is_looked_for_and_never_taken_for_one() {
        assert!(needs_a_look("12"));
        assert!(needs_a_look(&"a".repeat(80)));
        assert!(!needs_a_look("Save"));
        assert!(!needs_a_look("12:30"));
    }
}
