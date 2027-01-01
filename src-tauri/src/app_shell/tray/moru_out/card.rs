//! What Moru says on the screen: a card over his head with a line on who it is, one on what is the matter,
//! and two buttons. It takes no keyboard.

use objc2::rc::Retained;
use objc2_app_kit::{NSBezierPath, NSFont};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize};

use super::calls::{Call, Matter, Why};
use super::{is_under_the_pointer, shows};
use crate::app_shell::dark_panel::{
    FIRST, GROUND, IVORY, ON_IVORY, Palette, SECOND, floating_window, in_each_space, part_view,
    wash,
};
use crate::app_shell::occasions::News;
use crate::app_shell::paint::{black, fill, rect, rounded, stroke, white};
use crate::app_shell::system_calls::macos::panel::{
    KeyPanel, PartView, ReadAs, draw_words, system_font, words_size,
};
use crate::app_shell::tray::rows::{Wish, cut_to_fit, short};
use crate::app_shell::tray::spelled_out::on_one_line;
use crate::app_shell::tray::words::{Language, Phrase};

const WIDE: f64 = 272.0;
const HIGH: f64 = 112.0;
const TIP: f64 = 9.0;
const CORNER: f64 = 12.0;
const MARGIN: f64 = 16.0;
/// For a line of words.
const ROOM: f64 = WIDE - 2.0 * MARGIN;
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
    pub(super) fn of(matter: &Matter, is_long: bool, language: Language) -> Self {
        let (name, what) = match matter {
            Matter::Of(call) => of_a_session(call, is_long, language),
            Matter::Is(news) => of_news(news, language),
        };
        let leaves = if matter.waits().is_some() {
            Phrase::Later
        } else {
            Phrase::Close
        };
        Self {
            name: on_one_line(&name),
            what,
            opens: Phrase::Open.say(language),
            leaves: leaves.say(language),
        }
    }

    pub(super) fn spoken(&self) -> String {
        format!("{}. {}", short(&self.name), self.what)
    }

    /// As much of the name as one line of the card has room for.
    fn name_on_the_card(&self, font: &NSFont) -> String {
        cut_to_fit(&self.name, |name| words_size(name, font).width <= ROOM)
    }
}

fn of_a_session(call: &Call, is_long: bool, language: Language) -> (String, String) {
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
    (name, what)
}

fn of_news(news: &News, language: Language) -> (String, String) {
    let say = |phrase: Phrase<'_>| phrase.say(language);
    let (name, what) = match news {
        News::MemoryRunsOut => (say(Phrase::Memory), Phrase::MemoryRunsOut),
        News::Overheats => (say(Phrase::Heat), Phrase::SlowedByHeat),
        News::FansRace => (say(Phrase::Fans), Phrase::FansRace),
        News::DiskRunsOut { free_gigabytes } => {
            let gigabytes = *free_gigabytes;
            (say(Phrase::Disk), Phrase::DiskHasLeft { gigabytes })
        }
        News::MergeStopped { project, .. } => (project.clone(), Phrase::MergeStopped),
        News::PlanRunsOut { whose, percent } => {
            let percent = *percent;
            (whose.clone(), Phrase::PlanIsUsed { percent })
        }
        News::RunFailed { name } => (name.clone(), Phrase::StoppedByAnError),
        News::ProcessorFull => ("CPU".to_owned(), Phrase::ProcessorFull),
        News::ToCheck { name, count } => (name.clone(), Phrase::ToCheck { count: *count }),
        News::ToRead { name, count } => (name.clone(), Phrase::ToRead { count: *count }),
        News::PlanStartsAnew { whose } => (whose.clone(), Phrase::PlanStartsAnew),
        News::UpdateInstalled { version } => (format!("Atlas {version}"), Phrase::Installed),
        News::Cleared { gigabytes } => {
            let gigabytes = *gigabytes;
            (say(Phrase::BuildCache), Phrase::ClearedAlone { gigabytes })
        }
    };
    (name, what.say(language))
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

    pub(super) fn is_under_the_pointer(&self) -> bool {
        is_under_the_pointer(&self.window)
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
    let name = system_font(NAME, true, false);
    draw_words(
        &says.name_on_the_card(&name),
        rect(MARGIN, 14.0, ROOM, 20.0),
        &name,
        &FIRST.shown(),
    );
    let what = system_font(WHAT, false, true);
    let ink = palette.third.shown();
    draw_words(&says.what, rect(MARGIN, 35.0, ROOM, 18.0), &what, &ink);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app_shell::tray::moru_out::acts::tests::each_news;
    use crate::app_shell::tray::moru_out::calls::tests::session;
    use crate::app_shell::tray::rows::State;

    const LANGUAGES: [Language; 4] = [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ];

    #[test]
    fn a_name_in_wide_letters_is_cut_to_the_card_and_keeps_both_ends() {
        let mut session = session("1", State::Idle);
        session.project = "주문과 결제를 처리하는 서버".into();
        session.worktree = Some("환불 화면 다시 그리기".into());
        let why = Why::Waits(Wish::Leave);
        let others = 0;
        let call = Call {
            session,
            why,
            others,
        };
        let says = Says::of(&Matter::Of(Box::new(call)), false, Language::Korean);
        let font = system_font(NAME, true, false);
        let name = says.name_on_the_card(&font);
        assert!(words_size(&name, &font).width <= ROOM, "{name}");
        assert!(name.starts_with("주문과 결제"), "{name}");
        assert!(name.ends_with("다시 그리기"), "{name}");
    }

    #[test]
    fn each_line_has_room_on_the_card_in_every_language() {
        let whys = [
            Why::Waits(Wish::Leave),
            Why::Waits(Wish::Answer),
            Why::Failed,
            Why::Ended { minutes: 754 },
        ];
        let of_sessions = whys.into_iter().flat_map(|why| {
            [0, 12].map(|others| {
                let mut session = session("1", State::Idle);
                session.worktree = Some("a-worktree-with-a-long-name-of-its-own".into());
                Matter::Of(Box::new(Call {
                    session,
                    why,
                    others,
                }))
            })
        });
        let matters: Vec<Matter> = of_sessions.chain(each_news().map(Matter::Is)).collect();
        for language in LANGUAGES {
            for matter in &matters {
                let says = Says::of(matter, true, language);
                let name = says.name_on_the_card(&system_font(NAME, true, false));
                let lines = [
                    (&name, NAME, true, ROOM),
                    (&says.what, WHAT, false, ROOM),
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
