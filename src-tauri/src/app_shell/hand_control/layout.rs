//! Where everything in the control stands and what it says there, and nothing drawn. The numbers are points
//! from its top left corner.

use std::path::PathBuf;

use objc2_foundation::NSRect;

use super::timing::Now;
use super::words::{Phrase, said, waits_beside};
use crate::app_shell::paint::rect;
use crate::app_shell::tray::Language;
use crate::hand_control::Shows;

pub(super) const HIGH: f64 = 44.0;
const NARROW: f64 = 216.0;
pub(super) const WIDE: f64 = 320.0;

const LEAD: NSRect = rect(7.0, 6.0, 32.0, 32.0);
const ICON: NSRect = rect(9.0, 8.0, 28.0, 28.0);
const RINGED_ICON: NSRect = rect(11.0, 10.0, 24.0, 24.0);
const POINTER: NSRect = rect(14.0, 13.0, 18.0, 18.0);
const DOT: NSRect = rect(30.0, 5.0, 10.0, 10.0);
const WORDS_FROM: f64 = 47.0;
const BESIDE: f64 = 8.0;
const LINE: f64 = 18.0;
const AT_THE_RIGHT: f64 = 11.0;
const SWITCH: (f64, f64) = (38.0, 24.0);
const BUTTON: f64 = 28.0;
const BUTTON_AROUND: f64 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Ink {
    First,
    Second,
    Third,
    Fourth,
}

/// What stands at the left.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Lead {
    Pointer { frame: NSRect, ink: Ink },
    App { frame: NSRect, place: PathBuf },
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Words {
    pub(super) text: String,
    pub(super) frame: NSRect,
    pub(super) is_strong: bool,
    pub(super) ink: Ink,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Press {
    TurnOff,
    TurnOn,
    AskPermission,
    OpenTalk,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) enum Acts {
    Switch { is_on: bool },
    Button { words: String, is_filled: bool },
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Layout {
    pub(super) width: f64,
    pub(super) lead: Lead,
    /// Round the icon of an app an agent works in.
    pub(super) ring: Option<NSRect>,
    /// On the icon while something waits for the person.
    pub(super) dot: Option<NSRect>,
    pub(super) words: Vec<Words>,
    pub(super) acts: Acts,
    pub(super) acts_frame: NSRect,
    pub(super) presses: Press,
    /// What a press beside the button does: the icon and the words are one place then.
    pub(super) row: Option<(NSRect, Press)>,
    pub(super) spoken: String,
}

pub(super) struct Setting<'a> {
    pub(super) language: Language,
    pub(super) width: &'a dyn Fn(&str, bool) -> f64,
    pub(super) now: Now,
}

pub(super) fn layout(shows: &Shows, setting: &Setting<'_>) -> Layout {
    let said = said(shows, setting.now, setting.language);
    let is_narrow = said.second.is_none() && matches!(shows, Shows::AtRest | Shows::Off { .. });
    let width = if is_narrow { NARROW } else { WIDE };
    let is_off = matches!(shows, Shows::Off { .. });
    let (acts, presses) = acts(shows, setting.now.is_guide_open, setting.language);
    let (wide, high) = match &acts {
        Acts::Switch { .. } => SWITCH,
        Acts::Button { words, .. } => {
            let wide = (setting.width)(words, true).ceil();
            (2.0f64.mul_add(BUTTON_AROUND, wide), BUTTON)
        }
    };
    let acts_left = width - AT_THE_RIGHT - wide;
    let acts_frame = rect(acts_left, (HIGH - high) / 2.0, wide, high);

    let room = acts_left - BESIDE - WORDS_FROM;
    let count = if said.second.is_some() { 2.0 } else { 1.0 };
    let top = LINE.mul_add(-count, HIGH) / 2.0;
    let spoken = [Some(&said.first), said.second.as_ref()];
    let spoken: Vec<_> = spoken
        .into_iter()
        .flatten()
        .map(super::words::Line::whole)
        .chain(waits_beside(shows, setting.language).map(str::to_owned))
        .collect();
    let mut words = Vec::new();
    for (line, is_first) in [(Some(said.first), true), (said.second, false)] {
        let Some(line) = line else { continue };
        words.push(Words {
            text: line.cut(|words| (setting.width)(words, is_first) <= room),
            frame: rect(
                WORDS_FROM,
                if is_first { top } else { top + LINE },
                room,
                LINE,
            ),
            is_strong: is_first,
            ink: match (is_first, is_off && is_narrow) {
                (true, false) => Ink::First,
                (true, true) => Ink::Third,
                (false, _) => Ink::Second,
            },
        });
    }
    let is_worked_in = matches!(shows, Shows::Works { .. });
    let asks = matches!(shows, Shows::Asks { .. });
    let is_waited_for = asks || matches!(shows, Shows::Works { waits: Some(_), .. });
    let to_the_words = rect(3.0, 3.0, acts_left - BESIDE - 3.0, HIGH - 6.0);
    Layout {
        width,
        lead: lead(shows, is_worked_in, is_off),
        ring: is_worked_in.then_some(LEAD),
        dot: is_waited_for.then_some(DOT),
        words,
        acts,
        acts_frame,
        presses,
        row: asks.then_some((to_the_words, Press::OpenTalk)),
        spoken: spoken.join(match setting.language {
            Language::English | Language::Korean => ", ",
            Language::Japanese => "、",
            Language::Chinese => "，",
        }),
    }
}

fn lead(shows: &Shows, is_worked_in: bool, is_off: bool) -> Lead {
    let app = match shows {
        Shows::Works { app, .. }
        | Shows::Stops { app }
        | Shows::WaitsForFront { app }
        | Shows::Asks { app, .. } => Some(app),
        Shows::Off { stopped, .. } => stopped.as_ref().map(|(app, _)| app),
        Shows::AtRest | Shows::NeedsPermission { .. } => None,
    };
    let ink = if is_off { Ink::Fourth } else { Ink::Second };
    match app.and_then(|app| app.place.clone()) {
        Some(place) => Lead::App {
            frame: if is_worked_in { RINGED_ICON } else { ICON },
            place,
        },
        None => Lead::Pointer {
            frame: POINTER,
            ink,
        },
    }
}

fn acts(shows: &Shows, is_guide_open: bool, language: Language) -> (Acts, Press) {
    let button = |phrase: Phrase, is_filled| Acts::Button {
        words: phrase.in_(language).to_owned(),
        is_filled,
    };
    match shows {
        Shows::Off { .. } => (Acts::Switch { is_on: false }, Press::TurnOn),
        Shows::NeedsPermission { .. } if !is_guide_open => {
            (button(Phrase::Allow, true), Press::AskPermission)
        }
        Shows::AtRest | Shows::NeedsPermission { .. } => {
            (Acts::Switch { is_on: true }, Press::TurnOff)
        }
        Shows::Works { .. }
        | Shows::Stops { .. }
        | Shows::WaitsForFront { .. }
        | Shows::Asks { .. } => (button(Phrase::TurnOff, false), Press::TurnOff),
    }
}

#[cfg(test)]
mod tests {
    use super::super::drawing;
    use super::super::rendered_tests::{app, states};
    use super::*;
    use crate::hand_control::{Did, Waits};

    const LANGUAGES: [Language; 4] = [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ];

    fn laid_out(shows: &Shows, now: Now, language: Language) -> Layout {
        laid_out_in(&drawing::width, shows, now, language)
    }

    fn laid_out_in(
        width: &dyn Fn(&str, bool) -> f64,
        shows: &Shows,
        now: Now,
        language: Language,
    ) -> Layout {
        let setting = Setting {
            language,
            width,
            now,
        };
        layout(shows, &setting)
    }

    /// The letters of this Mac, and wider ones, as an older macOS has for Japanese.
    #[test]
    fn every_line_fits_beside_its_button_in_every_language() {
        for wider in [1.0, 1.25] {
            every_line_fits(&|words, is_strong| drawing::width(words, is_strong) * wider);
        }
    }

    fn every_line_fits(width: &dyn Fn(&str, bool) -> f64) {
        for language in LANGUAGES {
            let mut all = states(language);
            let unknown = Shows::Works {
                app: app("Notes", "/Notes.app"),
                others: Vec::new(),
                did: Did::CannotTell,
                last_act_ms: 0,
                waits: None,
            };
            all.push(("unknown", unknown, Now::default()));
            for (name, shows, now) in all {
                let laid_out = laid_out_in(width, &shows, now, language);
                for words in &laid_out.words {
                    assert!(!words.text.is_empty(), "{language:?} {name}: nothing said");
                    let wide = width(&words.text, words.is_strong);
                    let room = words.frame.size.width;
                    let text = &words.text;
                    assert!(wide <= room, "{language:?} {name}: {text} {wide} > {room}");
                }
            }
        }
    }

    #[test]
    fn it_is_wide_only_where_it_has_something_to_tell() {
        let width = |shows: &Shows| laid_out(shows, Now::default(), Language::Korean).width;
        let off = |is_kept, stopped| Shows::Off {
            is_kept,
            stopped,
            did_not_turn_on: false,
        };
        let notes = app("메모", "/Notes.app");
        assert_eq!(width(&Shows::AtRest).to_bits(), NARROW.to_bits());
        assert_eq!(width(&off(None, None)).to_bits(), NARROW.to_bits());
        assert_eq!(width(&off(Some(false), None)).to_bits(), WIDE.to_bits());
        let stopped = Some((notes, Did::Nothing));
        assert_eq!(width(&off(Some(true), stopped)).to_bits(), WIDE.to_bits());
    }

    #[test]
    fn what_waits_beside_an_agent_at_work_is_a_dot_and_is_read_aloud() {
        let works = |waits| Shows::Works {
            app: app("Notes", "/Notes.app"),
            others: Vec::new(),
            did: Did::Nothing,
            last_act_ms: 0,
            waits,
        };
        let of = |waits| laid_out(&works(waits), Now::default(), Language::English);
        let alone = of(None);
        assert_eq!(alone.dot, None);
        for waits in [Waits::Answer, Waits::Permission] {
            let beside = of(Some(waits));
            assert_eq!(beside.dot, Some(DOT));
            assert_eq!(beside.words, alone.words);
            assert_eq!(beside.presses, Press::TurnOff);
            assert_ne!(beside.spoken, alone.spoken);
        }
    }

    #[test]
    fn whatever_an_agent_does_one_press_turns_it_off_and_only_then_one_turns_it_on() {
        for (name, shows, now) in states(Language::Korean) {
            let press = laid_out(&shows, now, Language::Korean).presses;
            let wanted = match shows {
                Shows::Off { .. } => Press::TurnOn,
                Shows::NeedsPermission { .. } if !now.is_guide_open => Press::AskPermission,
                _ => Press::TurnOff,
            };
            assert_eq!(press, wanted, "{name}");
        }
    }
}
