//! The three pictures of what macOS 27.3 shows, light as System Settings is drawn there. A violet ring stands
//! around each thing to press.

use objc2_foundation::NSRect;

use super::super::words::{HELPER, Phrase, ROWS};
use super::{Drawn, Glyph, Ink, Setting, Style, plain};
use crate::app_shell::paint::{Colour, black, rect};

const PAPER: Colour = Colour(0xEC, 0xEC, 0xEF, 1.0);
const WHITE: Colour = Colour(0xFF, 0xFF, 0xFF, 1.0);
const CHOSEN: Colour = Colour(0xF1, 0xEB, 0xFF, 1.0);
const LINE: Colour = Colour(0xDE, 0xDE, 0xE2, 1.0);
const INK: Ink = Ink::Of(Colour(0x22, 0x22, 0x22, 1.0));
const QUIET: Ink = Ink::Of(Colour(0x77, 0x77, 0x7C, 1.0));
/// A button that is not the one to press.
const FAINT: Ink = Ink::Of(Colour(0x6E, 0x6E, 0x73, 1.0));
pub(in super::super) const VIOLET: Colour = Colour(0x8C, 0x54, 0xFF, 1.0);

const PAPER_CORNER: f64 = 8.0;
const CORNER: f64 = 7.0;
const WORDS: Style = plain(12.0);
const SMALL: Style = plain(11.0);
const SIDE: f64 = 16.0;
const BUTTON: f64 = 26.0;
const AROUND_WORD: f64 = 10.0;
const ROW: f64 = 24.0;
const CONFIRM: f64 = 17.0;
const AROUND_CONFIRM: f64 = 8.0;

/// The plus under the list, and the helper among what it opens.
pub(super) fn add(setting: &Setting<'_>, at: NSRect) -> (f64, Vec<Drawn>) {
    let mut drawn = Picture::new(setting, at, 92.0);
    let plus = drawn.at(18.0, 56.0, 28.0, 24.0);
    drawn.button(plus, CORNER);
    drawn.rings(plus, CORNER);
    drawn.glyph(Glyph::Plus, drawn.at(24.0, 60.0, 16.0, 16.0), INK);
    let leads = drawn.at(56.0, 46.0, 48.0, 24.0);
    drawn.glyph(Glyph::Leads, leads, Ink::Of(VIOLET));
    let menu = drawn.at(112.0, 12.0, 182.0, 52.0);
    for (spread, share) in [(5.0, 0.03), (3.0, 0.04), (1.5, 0.05)] {
        let NSRect { origin, size } = menu;
        let shadow = rect(
            origin.x - spread,
            origin.y - spread + 3.0,
            2.0f64.mul_add(spread, size.width),
            2.0f64.mul_add(spread, size.height),
        );
        drawn.fills(shadow, CORNER + spread, black(share));
    }
    drawn.button(menu, CORNER);
    let recent = Phrase::RecentlyRequested.in_(setting.language);
    drawn.words(recent, drawn.at(124.0, 15.0, 160.0, 16.0), SMALL, QUIET);
    let helper = drawn.at(116.0, 36.0, 174.0, 24.0);
    drawn.fills(helper, 5.0, CHOSEN);
    drawn.rings(helper, 5.0);
    let icon = drawn.at(124.0, 40.0, 16.0, 16.0);
    drawn.draws.push(Drawn::AppIcon(icon));
    drawn.words(HELPER, drawn.at(146.0, 40.0, 138.0, 16.0), WORDS, INK);
    drawn.ends()
}

/// The two buttons of the question that comes next.
pub(super) fn choose(setting: &Setting<'_>, at: NSRect) -> (f64, Vec<Drawn>) {
    let mut drawn = Picture::new(setting, at, 56.0);
    let chosen = Phrase::ChooseApps.in_(setting.language);
    let chosen_at = drawn.at(18.0, 15.0, drawn.around(chosen), BUTTON);
    drawn.names(chosen, chosen_at, FAINT);
    let all = Phrase::OverrideButton.in_(setting.language);
    let wide = drawn.around(all);
    let all_at = drawn.at(at.size.width - 18.0 - wide, 15.0, wide, BUTTON);
    drawn.names(all, all_at, INK);
    drawn.rings(all_at, CORNER);
    drawn.ends()
}

/// Five things to confirm, and the button at the bottom left that they switch on.
pub(super) fn confirm(setting: &Setting<'_>, at: NSRect) -> (f64, Vec<Drawn>) {
    let mut drawn = Picture::new(setting, at, 180.0);
    let confirm = Phrase::Confirm.in_(setting.language);
    let word = (setting.width)(confirm, SMALL).ceil();
    let wide = 2.0f64.mul_add(AROUND_CONFIRM, word);
    let left = at.size.width - SIDE - wide;
    let mut top = 8.0;
    for row in 0..ROWS {
        let says = Phrase::Row(row).in_(setting.language);
        let room = left - 2.0 * SIDE;
        drawn.words(says, drawn.at(SIDE, top, room, 21.0), SMALL, INK);
        let line = drawn.at(SIDE, top + 21.0, 2.0f64.mul_add(-SIDE, at.size.width), 1.0);
        drawn.fills(line, 0.0, LINE);
        let button = drawn.at(left, top + 2.0, wide, CONFIRM);
        drawn.button(button, 5.0);
        let button = drawn.at(left + AROUND_CONFIRM, top + 2.0, word, CONFIRM);
        drawn.words(confirm, button, SMALL, INK);
        top += ROW;
    }
    let all = drawn.at(left - 7.0, 7.0, wide + 13.0, 120.0);
    drawn.rings(all, 9.0);
    let allow = Phrase::AllowButton.in_(setting.language);
    let allow_at = drawn.at(SIDE, 144.0, drawn.around(allow), BUTTON);
    drawn.names(allow, allow_at, INK);
    drawn.rings(allow_at, CORNER);
    drawn.ends()
}

struct Picture<'a> {
    setting: &'a Setting<'a>,
    place: NSRect,
    draws: Vec<Drawn>,
}

impl<'a> Picture<'a> {
    fn new(setting: &'a Setting<'a>, at: NSRect, high: f64) -> Self {
        let place = rect(at.origin.x, at.origin.y, at.size.width, high);
        let mut picture = Self {
            setting,
            place,
            draws: Vec::new(),
        };
        picture.fills(place, PAPER_CORNER, PAPER);
        picture
    }

    const fn at(&self, left: f64, top: f64, wide: f64, high: f64) -> NSRect {
        let origin = self.place.origin;
        rect(origin.x + left, origin.y + top, wide, high)
    }

    fn around(&self, words: &str) -> f64 {
        2.0f64.mul_add(AROUND_WORD, (self.setting.width)(words, WORDS).ceil())
    }

    fn fills(&mut self, frame: NSRect, corner: f64, colour: Colour) {
        self.draws.push(Drawn::Filled {
            frame,
            corner,
            colour,
        });
    }

    fn button(&mut self, frame: NSRect, corner: f64) {
        self.fills(frame, corner, WHITE);
        self.draws.push(Drawn::Edged {
            frame,
            corner,
            colour: black(0.2),
        });
    }

    fn names(&mut self, words: &str, button: NSRect, ink: Ink) {
        self.button(button, CORNER);
        let NSRect { origin, size } = button;
        let word = 2.0f64.mul_add(-AROUND_WORD, size.width);
        let frame = rect(origin.x + AROUND_WORD, origin.y, word, size.height);
        self.words(words, frame, WORDS, ink);
    }

    fn rings(&mut self, frame: NSRect, corner: f64) {
        self.draws.push(Drawn::Ringed { frame, corner });
    }

    fn glyph(&mut self, glyph: Glyph, frame: NSRect, ink: Ink) {
        self.draws.push(Drawn::Glyph { glyph, frame, ink });
    }

    fn words(&mut self, words: &str, frame: NSRect, style: Style, ink: Ink) {
        self.draws.push(Drawn::Words {
            words: words.to_owned(),
            frame,
            style,
            ink,
        });
    }

    fn ends(self) -> (f64, Vec<Drawn>) {
        (self.place.size.height, self.draws)
    }
}
