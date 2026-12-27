//! Where everything in the guide stands and what it says there, and nothing drawn. The numbers are points
//! from the guide's top left corner.

pub(super) use self::pictures::VIOLET;
mod pictures;
#[cfg(test)]
mod tests;

use crate::hand_permission::{Says, Then};
use objc2_foundation::{NSPoint, NSRect, NSSize};

use super::lines::lines;
use super::words::{APP, Phrase};
use crate::app_shell::paint::{Colour, rect};
use crate::app_shell::tray::Language;

/// With pictures of what macOS shows, and with a row for each press.
const WIDE: f64 = 360.0;
const NARROW: f64 = 304.0;
const PADDING: f64 = 16.0;
const HEAD: f64 = 24.0;
const APP_ICON: f64 = 20.0;
const CLOSE: f64 = 32.0;
const CLOSE_GLYPH: f64 = 14.0;
const TITLE_LINE: f64 = 24.0;
const LINE: f64 = 20.0;
const NOTE_LINE: f64 = 18.0;
const STEP_LINE: f64 = 22.0;
const NUMBER: f64 = 28.0;
const TILE: f64 = 36.0;
const BESIDE_TILE: f64 = 12.0;
const TICK: f64 = 20.0;
const BUTTON: f64 = 32.0;
const BUTTON_AROUND: f64 = 14.0;
pub(super) const BUTTON_CORNER: f64 = 6.0;

/// Size and weight of the system's font.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Style {
    pub(super) size: f64,
    pub(super) is_strong: bool,
}

const fn plain(size: f64) -> Style {
    Style {
        size,
        is_strong: false,
    }
}

const fn strong(size: f64) -> Style {
    Style {
        size,
        is_strong: true,
    }
}

const TITLE: Style = strong(16.0);
const BODY: Style = plain(13.0);
const BODY_STRONG: Style = strong(13.0);

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Ink {
    First,
    Second,
    Third,
    /// In a picture of macOS, which looks the same whatever the person chose for contrast.
    Of(Colour),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Glyph {
    Plus,
    Minus,
    Shield,
    Lock,
    Tick,
    Close,
    /// From the plus to what it opens.
    Leads,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) enum Drawn {
    Words {
        words: String,
        frame: NSRect,
        style: Style,
        ink: Ink,
    },
    Glyph {
        glyph: Glyph,
        frame: NSRect,
        ink: Ink,
    },
    AppIcon(NSRect),
    Filled {
        frame: NSRect,
        corner: f64,
        colour: Colour,
    },
    /// Around `frame`, which it does not cover.
    Ringed {
        frame: NSRect,
        corner: f64,
    },
    Edged {
        frame: NSRect,
        corner: f64,
        colour: Colour,
    },
    /// A tile of the guide's own, under the glyph of a press.
    Tile(NSRect),
    Switch(NSRect),
    Hairline(NSRect),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Press {
    Close,
    UseChosenApps,
}

/// What VoiceOver reads as one.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Part {
    pub(super) frame: NSRect,
    pub(super) spoken: String,
    pub(super) draws: Vec<Drawn>,
    pub(super) press: Option<Press>,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Layout {
    pub(super) size: NSSize,
    pub(super) parts: Vec<Part>,
}

/// How much of it stands on a screen that is too low for all.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Leaves {
    Nothing,
    Reasons,
    /// The last picture stays: what stands in it is what people missed.
    FirstPictures,
}

pub(super) struct Setting<'a> {
    pub(super) language: Language,
    pub(super) width: &'a dyn Fn(&str, Style) -> f64,
    /// The height of the screen it stands on.
    pub(super) room: f64,
}

pub(super) fn layout(says: Says, setting: &Setting<'_>) -> Layout {
    match says {
        Says::Add => {
            let all = [Leaves::Nothing, Leaves::Reasons, Leaves::FirstPictures];
            let mut least = three_steps(setting, Leaves::Nothing);
            for leaves in all {
                least = three_steps(setting, leaves);
                if least.size.height <= setting.room {
                    break;
                }
            }
            least
        }
        Says::SwitchOn => switch_on(setting),
        Says::OnlyChosenApps => only_chosen_apps(setting),
        Says::Allowed(then) => allowed(setting, then),
    }
}

fn three_steps(setting: &Setting<'_>, leaves: Leaves) -> Layout {
    let mut guide = Guide::new(setting, WIDE);
    guide.title(Phrase::ThreeSteps);
    guide.paragraph(Phrase::NotYet, BODY, LINE, Ink::Third);
    let has_first = leaves < Leaves::FirstPictures;
    guide.step(1, Phrase::AddIt, None, has_first.then_some(pictures::add));
    let note = Some(Phrase::NotChosenApps);
    let picture = has_first.then_some(pictures::choose as Picture);
    guide.step(2, Phrase::Override, note, picture);
    let note = Some(Phrase::ThenAllow);
    guide.step(3, Phrase::ConfirmAll, note, Some(pictures::confirm));
    if leaves == Leaves::Nothing {
        guide.divides();
        guide.paragraph(Phrase::WhySoMuch, BODY_STRONG, LINE, Ink::First);
        guide.paragraph(Phrase::Because, BODY, LINE, Ink::Second);
    }
    guide.ends()
}

fn switch_on(setting: &Setting<'_>) -> Layout {
    let mut guide = Guide::new(setting, NARROW);
    guide.title(Phrase::Once);
    guide.press(Tile::Switch, Phrase::SwitchItOn, None);
    guide.press(Tile::Glyph(Glyph::Lock), Phrase::Password, None);
    guide.divides();
    guide.paragraph(Phrase::ClosesByItself, BODY, LINE, Ink::Third);
    guide.ends()
}

fn only_chosen_apps(setting: &Setting<'_>) -> Layout {
    let mut guide = Guide::new(setting, NARROW);
    guide.title(Phrase::OnlyChosenApps);
    guide.down += 2.0;
    guide.paragraph(Phrase::ForEveryApp, BODY, LINE, Ink::Third);
    guide.press(Tile::Glyph(Glyph::Minus), Phrase::RemoveIt, None);
    guide.press(Tile::Glyph(Glyph::Plus), Phrase::PressAdd, None);
    guide.press(Tile::AppIcon, Phrase::PickIt, None);
    let note = Some(Phrase::ChosenAreAllowed);
    guide.press(Tile::Glyph(Glyph::Shield), Phrase::Override, note);
    guide.press(Tile::Glyph(Glyph::Lock), Phrase::ConfirmAll, None);
    guide.divides();
    guide.button(Phrase::UseChosenApps, Press::UseChosenApps);
    guide.ends()
}

fn allowed(setting: &Setting<'_>, then: Then) -> Layout {
    let mut guide = Guide::new(setting, NARROW);
    guide.down += BESIDE_TILE;
    let words = Phrase::Allowed.in_(setting.language);
    let tick = rect(PADDING, guide.down + 2.0, TICK, TICK);
    let left = PADDING + TICK + 8.0;
    guide.parts.push(Part {
        frame: rect(PADDING, guide.down, guide.across(), TITLE_LINE),
        spoken: words.to_owned(),
        draws: vec![
            Drawn::Glyph {
                glyph: Glyph::Tick,
                frame: tick,
                ink: Ink::First,
            },
            Drawn::Words {
                words: words.to_owned(),
                frame: rect(left, guide.down, guide.wide - PADDING - left, TITLE_LINE),
                style: TITLE,
                ink: Ink::First,
            },
        ],
        press: None,
    });
    guide.down += TITLE_LINE;
    if then != Then::Nothing {
        guide.down += 4.0;
        guide.paragraph(Phrase::Then(then), BODY, LINE, Ink::Second);
        guide.paragraph(Phrase::AtlasAsks, BODY, LINE, Ink::Second);
    }
    guide.ends()
}

type Picture = fn(&Setting<'_>, NSRect) -> (f64, Vec<Drawn>);

#[derive(Debug, Clone, Copy)]
enum Tile {
    Glyph(Glyph),
    AppIcon,
    Switch,
}

struct Guide<'a> {
    setting: &'a Setting<'a>,
    wide: f64,
    /// Where the next part begins.
    down: f64,
    parts: Vec<Part>,
}

impl<'a> Guide<'a> {
    fn new(setting: &'a Setting<'a>, wide: f64) -> Self {
        let icon = rect(PADDING, PADDING + 2.0, APP_ICON, APP_ICON);
        let left = PADDING + APP_ICON + 8.0;
        let head = Part {
            frame: rect(PADDING, PADDING, wide - 2.0 * PADDING - CLOSE, HEAD),
            spoken: APP.to_owned(),
            draws: vec![
                Drawn::AppIcon(icon),
                Drawn::Words {
                    words: APP.to_owned(),
                    frame: rect(left, PADDING, wide - CLOSE - PADDING - left, HEAD),
                    style: plain(11.5),
                    ink: Ink::Third,
                },
            ],
            press: None,
        };
        // Its cross stands where the padding begins, and the press around it reaches further.
        let middle = NSPoint::new(wide - PADDING - HEAD / 2.0, PADDING + HEAD / 2.0);
        let around = |size: f64| {
            let half = size / 2.0;
            rect(middle.x - half, middle.y - half, size, size)
        };
        let close = Part {
            frame: around(CLOSE),
            spoken: Phrase::Close.in_(setting.language).to_owned(),
            draws: vec![Drawn::Glyph {
                glyph: Glyph::Close,
                frame: around(CLOSE_GLYPH),
                ink: Ink::Third,
            }],
            press: Some(Press::Close),
        };
        Self {
            setting,
            wide,
            down: PADDING + HEAD,
            parts: vec![head, close],
        }
    }

    const fn across(&self) -> f64 {
        self.wide - 2.0 * PADDING
    }

    fn title(&mut self, phrase: Phrase) {
        self.down += 12.0;
        self.paragraph(phrase, TITLE, TITLE_LINE, Ink::First);
    }

    fn paragraph(&mut self, phrase: Phrase, style: Style, line: f64, ink: Ink) {
        let words = phrase.in_(self.setting.language);
        let top = self.down;
        let (height, draws) = self.set(words, PADDING, top, self.across(), (style, line, ink));
        self.parts.push(Part {
            frame: rect(PADDING, top, self.across(), height),
            spoken: words.replace('\n', " "),
            draws,
            press: None,
        });
        self.down += height;
    }

    /// The lines of `words` from `top` on, and how high they are.
    fn set(
        &self,
        words: &str,
        left: f64,
        top: f64,
        room: f64,
        (style, line, ink): (Style, f64, Ink),
    ) -> (f64, Vec<Drawn>) {
        let mut down = top;
        let mut drawn = Vec::new();
        for words in lines(words, room, &|words| (self.setting.width)(words, style)) {
            let frame = rect(left, down, room, line);
            drawn.push(Drawn::Words {
                words,
                frame,
                style,
                ink,
            });
            down += line;
        }
        (down - top, drawn)
    }

    fn step(
        &mut self,
        number: usize,
        says: Phrase,
        note: Option<Phrase>,
        picture: Option<Picture>,
    ) {
        self.down += PADDING;
        let top = self.down;
        let left = PADDING + NUMBER;
        let room = self.wide - PADDING - left;
        let says = says.in_(self.setting.language);
        let mut draws = vec![Drawn::Words {
            words: number.to_string(),
            frame: rect(PADDING, top, NUMBER, STEP_LINE),
            style: BODY_STRONG,
            ink: Ink::Third,
        }];
        let style = (BODY_STRONG, STEP_LINE, Ink::First);
        let (height, set) = self.set(says, left, top, room, style);
        draws.extend(set);
        self.down += height;
        let mut spoken = format!("{number}. {says}");
        if let Some(note) = note.map(|note| note.in_(self.setting.language)) {
            let style = (BODY, NOTE_LINE, Ink::Third);
            let (height, set) = self.set(note, left, self.down, room, style);
            draws.extend(set);
            self.down += height;
            spoken = format!("{spoken}. {note}");
        }
        if let Some(picture) = picture {
            self.down += 8.0;
            let place = rect(PADDING, self.down, self.across(), 0.0);
            let (height, shows) = picture(self.setting, place);
            draws.extend(shows);
            self.down += height;
        }
        self.parts.push(Part {
            frame: rect(PADDING, top, self.across(), self.down - top),
            spoken,
            draws,
            press: None,
        });
    }

    fn press(&mut self, tile: Tile, says: Phrase, note: Option<Phrase>) {
        self.down += BESIDE_TILE;
        let left = PADDING + TILE + BESIDE_TILE;
        let room = self.wide - PADDING - left;
        let says = says.in_(self.setting.language);
        let note = note.map(|note| note.in_(self.setting.language));
        let says_style = (BODY, LINE, Ink::First);
        let note_style = (BODY, NOTE_LINE, Ink::Third);
        let high = self.set(says, left, 0.0, room, says_style).0
            + note.map_or(0.0, |note| self.set(note, left, 0.0, room, note_style).0);
        let row = high.max(TILE);
        let top = self.down + (row - high) / 2.0;
        let stands = rect(PADDING, self.down + (row - TILE) / 2.0, TILE, TILE);
        let mut draws = vec![Drawn::Tile(stands)];
        draws.push(on_tile(tile, stands));
        let (height, set) = self.set(says, left, top, room, says_style);
        draws.extend(set);
        if let Some(note) = note {
            draws.extend(self.set(note, left, top + height, room, note_style).1);
        }
        let spoken = note.map_or_else(|| says.to_owned(), |note| format!("{says}. {note}"));
        self.parts.push(Part {
            frame: rect(PADDING, self.down, self.across(), row),
            spoken,
            draws,
            press: None,
        });
        self.down += row;
    }

    fn divides(&mut self) {
        self.down += PADDING;
        let line = rect(PADDING, self.down, self.across(), 1.0);
        self.parts.push(Part {
            frame: line,
            spoken: String::new(),
            draws: vec![Drawn::Hairline(line)],
            press: None,
        });
        self.down += BESIDE_TILE;
    }

    fn button(&mut self, says: Phrase, press: Press) {
        let words = says.in_(self.setting.language);
        let word = (self.setting.width)(words, BODY_STRONG).ceil();
        let wide = word + 2.0 * BUTTON_AROUND;
        let frame = rect(self.wide - PADDING - wide, self.down, wide, BUTTON);
        self.parts.push(Part {
            frame,
            spoken: words.to_owned(),
            draws: vec![Drawn::Words {
                words: words.to_owned(),
                frame: rect(frame.origin.x + BUTTON_AROUND, self.down, word, BUTTON),
                style: BODY_STRONG,
                ink: Ink::First,
            }],
            press: Some(press),
        });
        self.down += BUTTON;
    }

    fn ends(self) -> Layout {
        Layout {
            size: NSSize::new(self.wide, self.down + PADDING),
            parts: self.parts,
        }
    }
}

fn on_tile(tile: Tile, stands: NSRect) -> Drawn {
    let middle = |wide: f64, high: f64| {
        rect(
            stands.origin.x + (stands.size.width - wide) / 2.0,
            stands.origin.y + (stands.size.height - high) / 2.0,
            wide,
            high,
        )
    };
    match tile {
        Tile::AppIcon => Drawn::AppIcon(middle(26.0, 26.0)),
        Tile::Switch => Drawn::Switch(middle(27.0, 17.0)),
        Tile::Glyph(glyph) => {
            let size = if matches!(glyph, Glyph::Plus | Glyph::Minus) {
                16.0
            } else {
                20.0
            };
            Drawn::Glyph {
                glyph,
                frame: middle(size, size),
                ink: Ink::First,
            }
        }
    }
}
