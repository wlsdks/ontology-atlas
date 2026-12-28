//! What Moru says on the screen: a card over his head with a line on who it is, one on what is the matter,
//! and two buttons. It takes no keyboard.

use objc2::rc::Retained;
use objc2_app_kit::NSBezierPath;
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize};

use super::calls::{Call, Why};
use super::shows;
use crate::app_shell::dark_panel::{
    FIRST, GROUND, IVORY, ON_IVORY, Palette, SECOND, floating_window, in_each_space, part_view,
    wash,
};
use crate::app_shell::paint::{black, fill, rect, rounded, stroke, white};
use crate::app_shell::system_calls::macos::panel::{
    KeyPanel, PartView, ReadAs, draw_words, system_font, words_size,
};
use crate::app_shell::tray::rows::{Wish, short};
use crate::app_shell::tray::words::{Language, Phrase};

const WIDE: f64 = 272.0;
const HIGH: f64 = 112.0;
const TIP: f64 = 9.0;
const CORNER: f64 = 12.0;
const MARGIN: f64 = 16.0;
const BUTTON: NSSize = NSSize::new(116.0, 32.0);
const BUTTON_CORNER: f64 = 8.0;
const NAME: f64 = 14.0;
const WHAT: f64 = 12.5;
const PRESSED: f64 = 13.0;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Says {
    pub(super) name: String,
    pub(super) what: String,
    pub(super) opens: String,
    pub(super) leaves: String,
}

impl Says {
    pub(super) fn of(call: &Call, is_long: bool, language: Language) -> Self {
        let session = &call.session;
        let name = match &session.worktree {
            Some(worktree) => format!("{} · {worktree}", session.project),
            None => session.project.clone(),
        };
        let what = match call.why {
            Why::Waits(wish) => {
                // With more of them the length would have no room.
                let what = match (wish, is_long && call.others == 0) {
                    (Wish::Leave, false) => Phrase::WaitsForLeave { since: None },
                    (Wish::Answer, false) => Phrase::WaitsForAnswer { since: None },
                    (Wish::Leave, true) => Phrase::StillWaitsForLeave,
                    (Wish::Answer, true) => Phrase::StillWaitsForAnswer,
                };
                let what = language.sentence(&what.say(language));
                if call.others > 0 {
                    let count = call.others;
                    format!("{what} · {}", Phrase::MoreWait { count }.say(language))
                } else {
                    what
                }
            }
            Why::Failed => Phrase::StoppedByAnError.say(language),
            Why::Ended { minutes } => {
                language.sentence(&Phrase::FinishedAfter { minutes }.say(language))
            }
        };
        let leaves = match call.why {
            Why::Waits(_) => Phrase::Later,
            Why::Failed | Why::Ended { .. } => Phrase::Close,
        };
        Self {
            name: short(&name),
            what,
            opens: Phrase::Open.say(language),
            leaves: leaves.say(language),
        }
    }

    pub(super) fn spoken(&self) -> String {
        format!("{}. {}", self.name, self.what)
    }
}

pub(super) struct Card {
    window: Retained<KeyPanel>,
}

impl Card {
    /// `tip` is the point over his head, as AppKit measures.
    pub(super) fn new(
        mtm: MainThreadMarker,
        says: &Says,
        tip: NSPoint,
        opens: fn(),
        leaves: fn(),
    ) -> Self {
        let window = floating_window(mtm);
        window.setCollectionBehavior(in_each_space(false));
        let size = NSSize::new(WIDE, HIGH + TIP);
        let origin = NSPoint::new((tip.x - WIDE / 2.0).round(), tip.y.round());
        window.setFrame_display(NSRect::new(origin, size), false);
        window.setContentView(Some(&ground(mtm, says, [opens, leaves])));
        window.setAlphaValue(1.0);
        shows(&window);
        window.invalidateShadow();
        Self { window }
    }

    /// Off the screen. It may still be handling the press that sent it off.
    pub(super) fn hides(&self) {
        self.window.orderOut(None);
    }
}

impl Drop for Card {
    fn drop(&mut self) {
        self.hides();
    }
}

fn ground(mtm: MainThreadMarker, says: &Says, acts: [fn(); 2]) -> Retained<PartView> {
    let palette = Palette::of_the_person();
    let words = says.clone();
    let whole = rect(0.0, 0.0, WIDE, HIGH + TIP);
    let ground = PartView::new(mtm, whole, move |_| draw(&words, palette), |_| {});
    ground.is_read(ReadAs::Group, &says.spoken(), None);
    let [opens, leaves] = acts;
    let top = HIGH - MARGIN - BUTTON.height;
    let second = WIDE - MARGIN - BUTTON.width;
    let buttons = [
        (MARGIN, &says.opens, opens, true),
        (second, &says.leaves, leaves, false),
    ];
    for (left, words, acts, is_first) in buttons {
        let frame = NSRect::new(NSPoint::new(left, top), BUTTON);
        let said = words.clone();
        let view = part_view(
            mtm,
            frame,
            move |touched| {
                let (under, ink, over) = if is_first {
                    let dims = if touched.is_held { 0.16 } else { 0.08 };
                    let over = black(if touched.is_over { dims } else { 0.0 });
                    (IVORY, ON_IVORY, over)
                } else {
                    (white(0.1), SECOND, wash(touched))
                };
                fill(frame, BUTTON_CORNER, under);
                fill(frame, BUTTON_CORNER, over);
                let font = system_font(PRESSED, is_first, false);
                let wide = words_size(&said, &font).width;
                let mut line = frame;
                line.origin.x += (frame.size.width - wide) / 2.0;
                line.size.width = wide;
                draw_words(&said, line, &font, &ink.shown());
            },
            Some(Box::new(acts)),
        );
        view.is_read(ReadAs::Button, words, None);
        ground.addSubview(&view);
    }
    ground
}

fn draw(says: &Says, palette: Palette) {
    fill(rect(0.0, 0.0, WIDE, HIGH), CORNER, GROUND);
    let tip = NSBezierPath::new();
    let middle = WIDE / 2.0;
    tip.moveToPoint(NSPoint::new(middle - TIP, HIGH - 0.5));
    tip.lineToPoint(NSPoint::new(middle, HIGH + TIP));
    tip.lineToPoint(NSPoint::new(middle + TIP, HIGH - 0.5));
    tip.closePath();
    GROUND.shown().setFill();
    tip.fill();
    if palette.has_edges {
        let edge = rounded(rect(0.5, 0.5, WIDE - 1.0, HIGH - 1.0), CORNER - 0.5);
        stroke(&edge, 1.0, palette.edge);
    }
    let room = WIDE - 2.0 * MARGIN;
    let name = system_font(NAME, true, false);
    draw_words(
        &says.name,
        rect(MARGIN, 14.0, room, 20.0),
        &name,
        &FIRST.shown(),
    );
    let what = system_font(WHAT, false, true);
    let ink = palette.third.shown();
    draw_words(&says.what, rect(MARGIN, 35.0, room, 18.0), &what, &ink);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app_shell::tray::moru_out::calls::tests::session;
    use crate::app_shell::tray::rows::State;

    const LANGUAGES: [Language; 4] = [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ];

    #[test]
    fn each_line_has_room_on_the_card_in_every_language() {
        let whys = [
            Why::Waits(Wish::Leave),
            Why::Waits(Wish::Answer),
            Why::Failed,
            Why::Ended { minutes: 754 },
        ];
        for language in LANGUAGES {
            for why in whys {
                for (others, is_long) in [(0, true), (12, true)] {
                    let mut session = session("1", State::Idle);
                    session.worktree = Some("a-worktree-with-a-long-name-of-its-own".into());
                    let call = Call {
                        session,
                        why,
                        others,
                    };
                    let says = Says::of(&call, is_long, language);
                    let lines = [
                        (&says.name, NAME, true, WIDE - 2.0 * MARGIN),
                        (&says.what, WHAT, false, WIDE - 2.0 * MARGIN),
                        (&says.opens, PRESSED, true, BUTTON.width - 16.0),
                        (&says.leaves, PRESSED, false, BUTTON.width - 16.0),
                    ];
                    for (words, size, is_strong, room) in lines {
                        let wide = words_size(words, &system_font(size, is_strong, false)).width;
                        assert!(wide <= room, "{language:?} {words}: {wide} in {room}");
                    }
                }
            }
        }
    }
}
