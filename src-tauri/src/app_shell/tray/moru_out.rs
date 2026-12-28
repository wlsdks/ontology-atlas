//! Moru out on the screen: he falls out of the item, runs over and calls the person to a session that waits,
//! and tells of one that failed or ended long work. `calls` says for whom, `acts` what he does, `card` what
//! he says. He takes neither the keyboard nor the front, and once he stands still nothing runs. All of it is
//! on the main thread.

mod acts;
mod calls;
mod card;

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime};

use objc2::rc::Retained;
use objc2_app_kit::{NSApplication, NSGraphicsContext, NSImage, NSImageInterpolation, NSScreen};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize};
use tauri::AppHandle;

use self::acts::{CELL, Clip, Feeling, Places, Scene, Shot, Story, Times};
use self::calls::{Call, Calls, Matter, Why};
use self::card::{Card, Says};
use super::panel::Ask;
use super::rows::Shown;
use super::{NATIVE_TRAY_ID, answers_to, language, place_of};
use crate::app_shell::closed_window::comes_out;
use crate::app_shell::dark_panel::{floating_window, image, in_each_space};
use crate::app_shell::occasions::News;
use crate::app_shell::paint::{black, fill, rect, wants_no_motion};
use crate::app_shell::system_calls::macos::panel::{
    Arrangement, KeyPanel, PartView, ReadAs, Timer, Touch, announce, draw_part,
};

const FRAME_S: f64 = 1.0 / 60.0;
/// Of a fidget, in which nothing moves across the screen.
const FIDGET_FRAME_S: f64 = 1.0 / 20.0;
/// He fidgets often at first, then seldom, as he may stand there for hours.
const FIDGETS_EVERY: Duration = Duration::from_secs(9);
const FIDGETS_LATER: Duration = Duration::from_secs(45);
const LIVELY: Duration = Duration::from_secs(120);
/// The floor of a cell below its top. The rest is empty.
const FEET: f64 = 100.0;
/// His head stands this high over the floor, and the tip of the card over that.
const CARD_OVER: f64 = 93.0;
const FLOOR_OVER_DOCK: f64 = 6.0;
const FROM_THE_EDGE: f64 = 148.0;
const LEFT_OF_THE_ITEM: f64 = 80.0;
const RUNS: f64 = 320.0;
/// Of an item that has no place on the screen the person uses.
const DOOR_FROM_THE_RIGHT: f64 = 200.0;
/// Then he only sits there, and says it again to whoever points at him.
const CARD_STANDS: Duration = Duration::from_secs(20);
const CARD_AGAIN: Duration = Duration::from_secs(8);
/// What asks nothing goes by itself.
const NEWS_STANDS: Duration = Duration::from_secs(14);

static CALLS_NOW: AtomicBool = AtomicBool::new(false);

thread_local! {
    static MORU: RefCell<Option<Moru>> = const { RefCell::new(None) };
}

struct Moru {
    app: AppHandle,
    mtm: MainThreadMarker,
    shown: Shown,
    calls: Calls,
    times: Times,
    out: Option<Out>,
    /// How often he came, so that he does another trick each time.
    turn: usize,
    /// Until there is something else to do.
    next: Option<Timer>,
}

/// While he is on the screen.
struct Out {
    mtm: MainThreadMarker,
    matter: Matter,
    is_long: bool,
    story: Story,
    began: Instant,
    came: Instant,
    fidget_at: Option<Instant>,
    fidgets: usize,
    places: Places,
    screen: NSRect,
    window: Retained<KeyPanel>,
    view: Retained<PartView>,
    drawn: Rc<RefCell<Drawn>>,
    card: Option<Card>,
    /// Hidden by a press on it, which has to end before it goes.
    hidden: Option<Card>,
    /// When the card has stood long enough. `None` before he said it.
    card_until: Option<Instant>,
    /// On his way back, and whether with thanks. It begins once he stands.
    leaves: Option<bool>,
    is_leaving: bool,
    frames: Option<Timer>,
    _arrangement: Arrangement,
}

#[derive(Default)]
struct Drawn {
    shot: Option<Shot>,
    sheet: Option<(Clip, Retained<NSImage>)>,
}

/// Takes what is known of the sessions now.
pub(super) fn follows(app: &AppHandle, shown: &Shown) {
    // A run that checks the app has no item, and he would come from nowhere.
    let (Some(mtm), Some(_)) = (MainThreadMarker::new(), app.tray_by_id(NATIVE_TRAY_ID)) else {
        return;
    };
    MORU.with_borrow_mut(|moru| {
        let moru = moru.get_or_insert_with(|| Moru {
            app: app.clone(),
            mtm,
            shown: shown.clone(),
            calls: Calls::default(),
            times: Times::read(),
            out: None,
            // So that he does not begin with the same trick each time Atlas starts.
            turn: usize::try_from(seconds_now()).unwrap_or_default(),
            next: None,
        });
        moru.shown = shown.clone();
        let failed = moru.calls.follow(shown, Instant::now());
        if let Some(failed) = failed
            && comes_out(app).for_failures
            && moru.may_come()
        {
            moru.comes(Matter::Of(failed), Feeling::Cries);
        }
        moru.looks();
    });
}

/// Work of `agent` is over that took this long. `false` where he does not come out where the person sees it.
pub(super) fn tells(app: &AppHandle, agent: &str, took: Duration) -> bool {
    if comes_out(app).after_work().is_none_or(|after| took < after) {
        return false;
    }
    with_moru(|moru| {
        let Shown { idle, others, .. } = &moru.shown;
        let session = idle.iter().chain(others).find(|one| one.agent == agent);
        let Some(session) = session.filter(|_| moru.may_come()) else {
            return false;
        };
        let call = Call {
            session: session.clone(),
            why: Why::Ended {
                minutes: took.as_secs() / 60,
            },
            others: 0,
        };
        moru.comes(Matter::Of(call), Feeling::IsProud);
        moru.is_seen()
    })
    .unwrap_or(false)
}

/// `false` where he is out for something else, or the person looks at Atlas.
pub(super) fn brings(news: News) -> bool {
    with_moru(|moru| {
        let may_come = moru.may_come();
        if may_come {
            let shows = Feeling::Shows(Scene::of(&news));
            moru.comes(Matter::Is(news), shows);
        }
        may_come && moru.out.is_some()
    })
    .unwrap_or(false)
}

/// He stands where the person sees him, for somebody who waits.
pub(super) fn calls_now() -> bool {
    CALLS_NOW.load(Ordering::Relaxed)
}

/// Free, as it may be told while he moves his own window.
fn seconds_now() -> u64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

fn with_moru<Answer>(does: impl FnOnce(&mut Moru) -> Answer) -> Option<Answer> {
    MORU.with(|moru| {
        let mut moru = moru.try_borrow_mut().ok()?;
        moru.as_mut().map(does)
    })
}

fn frame_passes() {
    with_moru(Moru::moves);
}

fn time_passed() {
    with_moru(Moru::looks);
}

fn the_screen_changed() {
    with_moru(|moru| {
        if let Some(out) = &mut moru.out {
            out.stands_on(&moru.app);
        }
        moru.looks();
    });
}

const fn the_look_was_set() {}

fn is_sent_away() {
    with_moru(|moru| moru.leaves(false));
}

fn is_opened() {
    let opens = with_moru(|moru| {
        let out = moru.out.as_ref().filter(|out| out.leaves.is_none())?;
        let ask = opens_what(&out.matter);
        let says_thanks = out.matter.waits().is_some();
        let app = moru.app.clone();
        moru.leaves(says_thanks);
        Some((app, ask))
    });
    // Once he is free again: Atlas comes to the front, of which macOS tells him.
    if let Some((app, ask)) = opens.flatten() {
        answers_to(&app, ask);
    }
}

fn opens_what(matter: &Matter) -> Ask {
    let session = match matter {
        Matter::Of(call) => &call.session,
        Matter::Is(news) => return shown_where(news),
    };
    match (&session.task, &session.lives) {
        (Some(task), _) => Ask::Task(task.clone()),
        (None, Some(lives)) if session.opens_in_work() => Ask::Session(lives.clone()),
        (None, _) => Ask::Window,
    }
}

fn shown_where(news: &News) -> Ask {
    match news {
        News::MemoryRunsOut
        | News::Overheats
        | News::ProcessorFull
        | News::FansRace
        | News::DiskRunsOut { .. }
        | News::Cleared { .. } => Ask::Resources,
        News::MergeStopped { lives, .. } => Ask::Session(lives.clone()),
        News::PlanRunsOut { .. } | News::PlanStartsAnew { .. } => Ask::Agents,
        News::RunFailed { .. } | News::ToCheck { .. } | News::ToRead { .. } => Ask::Automations,
        News::UpdateInstalled { .. } => Ask::Window,
    }
}

fn is_pointed_at() {
    with_moru(|moru| {
        if let Some(out) = &mut moru.out {
            out.says_again();
        }
        moru.looks();
    });
}

impl Moru {
    fn is_atlas_in_front(&self) -> bool {
        NSApplication::sharedApplication(self.mtm).isActive()
    }

    fn may_come(&self) -> bool {
        self.out.is_none() && !self.is_atlas_in_front()
    }

    fn is_seen(&self) -> bool {
        let out = self.out.as_ref();
        out.is_some_and(|out| out.window.isOnActiveSpace())
    }

    fn comes(&mut self, matter: Matter, feeling: Feeling) {
        self.turn += 1;
        self.out = Out::new(
            self.mtm,
            &self.app,
            &self.times,
            matter,
            (feeling, self.turn),
        );
        self.moves();
    }

    fn leaves(&mut self, says_thanks: bool) {
        if let Some(out) = &mut self.out
            && out.leaves.is_none()
        {
            out.leaves = Some(says_thanks);
            if let Some(card) = out.card.take() {
                card.hides();
                out.hidden = Some(card);
            }
            out.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
        }
        CALLS_NOW.store(false, Ordering::Relaxed);
    }

    /// What there is to do now, and when to look again.
    fn looks(&mut self) {
        let now = Instant::now();
        let is_in_front = self.is_atlas_in_front();
        let wants = comes_out(&self.app);
        let mut again = vec![];
        if let Some(out) = self.out.as_mut().filter(|out| out.leaves.is_none()) {
            let waits = out.matter.waits();
            let is_for_a_wait = waits.is_some();
            let still = waits.and_then(|call| self.calls.still(&self.shown, &call.session.agent));
            let leaves = if is_in_front || (is_for_a_wait && !wants.for_waits) {
                Some(false)
            } else if is_for_a_wait && still.is_none() {
                Some(true)
            } else {
                let is_told = out.card_until.is_some_and(|until| until <= now);
                (!is_for_a_wait && is_told).then_some(false)
            };
            if let Some(says_thanks) = leaves {
                self.leaves(says_thanks);
            } else {
                if is_for_a_wait {
                    let long_at = still
                        .as_ref()
                        .and_then(|call| self.calls.long_at(&call.session));
                    let is_long = long_at.is_some_and(|at| at <= now);
                    out.goes_on(still, is_long, &self.times);
                    again.extend(long_at.filter(|at| *at > now));
                }
                out.folds_the_card(now);
                out.fidgets(now, &self.times);
                again.extend(out.fidget_at);
                again.extend(out.card_until.filter(|until| *until > now));
            }
        }
        if self.out.is_none() && wants.for_waits {
            if let Some(call) = self.calls.call(&self.shown, now, is_in_front) {
                let feeling = match call.why {
                    Why::Waits(wish) => Feeling::Calls(wish),
                    Why::Failed => Feeling::Cries,
                    Why::Ended { .. } => Feeling::IsProud,
                };
                self.comes(Matter::Of(call), feeling);
            }
            again.extend(self.calls.due_at());
        }
        let calls = |out: &Out| out.matter.waits().is_some() && out.leaves.is_none();
        let is_calling = self.out.as_ref().is_some_and(calls) && self.is_seen();
        CALLS_NOW.store(is_calling, Ordering::Relaxed);
        self.next = again.into_iter().min().map(|at| {
            let after = at.saturating_duration_since(now).as_secs_f64();
            Timer::every(self.mtm, after + 0.05, time_passed)
        });
    }

    /// One frame.
    fn moves(&mut self) {
        let Some(out) = &mut self.out else {
            return;
        };
        if out.moves(&self.times) {
            self.out = None;
            // Somebody else may wait by now.
            self.looks();
        } else if out.frames.is_none() {
            self.looks();
        }
    }
}

impl Out {
    fn new(
        mtm: MainThreadMarker,
        app: &AppHandle,
        times: &Times,
        matter: Matter,
        (feeling, turn): (Feeling, usize),
    ) -> Option<Self> {
        let (screen, places) = places(mtm, app)?;
        let window = floating_window(mtm);
        window.setCollectionBehavior(in_each_space(false));
        // His own shadow would be made anew for each cell.
        window.setHasShadow(false);
        let drawn = Rc::new(RefCell::new(Drawn::default()));
        let seen = Rc::clone(&drawn);
        let whole = rect(0.0, 0.0, CELL, CELL);
        let view = PartView::new(
            mtm,
            whole,
            move |_| draw(&seen.borrow()),
            |touch| match touch {
                Touch::Pressed => is_opened(),
                Touch::Over { is_inside: true } => is_pointed_at(),
                Touch::Over { .. } | Touch::Began | Touch::Held { .. } => {}
            },
        );
        view.is_read(
            ReadAs::Button,
            &Says::of(&matter, false, language()).spoken(),
            None,
        );
        window.setFrame_display(whole, false);
        window.setContentView(Some(&view));
        window.setAlphaValue(1.0);
        let story = in_motion(Story::of(feeling, times, &places, false, turn));
        let mut out = Self {
            mtm,
            matter,
            is_long: false,
            story,
            began: Instant::now(),
            came: Instant::now(),
            fidget_at: None,
            fidgets: 0,
            places,
            screen,
            window,
            view,
            drawn,
            card: None,
            hidden: None,
            card_until: None,
            leaves: None,
            is_leaving: false,
            frames: Some(Timer::every(mtm, FRAME_S, frame_passes)),
            _arrangement: Arrangement::watch(mtm, the_screen_changed, the_look_was_set),
        };
        out.moves(times);
        shows(&out.window);
        Some(out)
    }

    /// `true` once he is gone.
    fn moves(&mut self, times: &Times) -> bool {
        self.hidden = None;
        let mut since = self.began.elapsed();
        let has_arrived = self.is_leaving || since >= self.story.arrives_after();
        if let Some(says_thanks) = self.leaves
            && has_arrived
            && !self.is_leaving
        {
            self.is_leaving = true;
            self.story = in_motion(Story::leaves(times, says_thanks));
            self.began = Instant::now();
            since = Duration::ZERO;
        }
        let Some(shot) = self.story.at(times, &self.places, since) else {
            self.window.orderOut(None);
            return true;
        };
        self.stands_at(shot);
        if self.leaves.is_none() && has_arrived && self.card_until.is_none() {
            let waits = self.matter.waits().is_some();
            let stands = if waits { CARD_STANDS } else { NEWS_STANDS };
            self.card_until = Some(Instant::now() + stands);
            self.says();
            announce(self.mtm, &self.says_what().spoken());
        }
        if self.story.is_over(since) && self.leaves.is_none() {
            self.frames = None;
            let is_lively = self.came.elapsed() < LIVELY;
            let after = if is_lively {
                FIDGETS_EVERY
            } else {
                FIDGETS_LATER
            };
            let waits_on = self.matter.waits().is_some() && !wants_no_motion();
            self.fidget_at = waits_on.then(|| Instant::now() + after);
        }
        false
    }

    fn fidgets(&mut self, now: Instant, times: &Times) {
        if self.frames.is_some() || self.fidget_at.is_none_or(|at| at > now) {
            return;
        }
        self.fidget_at = None;
        let Some(Why::Waits(wish)) = self.matter.waits().map(|call| call.why) else {
            return;
        };
        self.story = Story::fidgets(times, wish, self.is_long, self.fidgets);
        self.fidgets += 1;
        self.began = now;
        self.frames = Some(Timer::every(self.mtm, FIDGET_FRAME_S, frame_passes));
    }

    fn stands_at(&self, shot: Shot) {
        let mut drawn = self.drawn.borrow_mut();
        let looks_another = drawn.shot.is_none_or(|was| {
            (was.clip, was.cell, was.stands) != (shot.clip, shot.cell, shot.stands)
                || was.size.to_bits() != shot.size.to_bits()
        });
        drawn.shot = Some(shot);
        if drawn
            .sheet
            .as_ref()
            .is_none_or(|(clip, _)| *clip != shot.clip)
        {
            drawn.sheet = sheet_of(shot.clip).map(|sheet| (shot.clip, sheet));
        }
        drop(drawn);
        let NSRect { origin, size } = self.screen;
        let left = origin.x + shot.x - CELL / 2.0;
        let foot = origin.y + size.height - shot.y - (CELL - FEET);
        self.window
            .setFrameOrigin(NSPoint::new(left.round(), foot.round()));
        if looks_another {
            self.view.setNeedsDisplay(true);
        }
    }

    fn says_what(&self) -> Says {
        Says::of(&self.matter, self.is_long, language())
    }

    fn says(&mut self) {
        let NSRect { origin, size } = self.screen;
        let over_his_head = origin.y + size.height - self.places.floor + CARD_OVER;
        let tip = NSPoint::new(origin.x + self.places.stays, over_his_head);
        let says = self.says_what();
        self.view.is_read(ReadAs::Button, &says.spoken(), None);
        self.card = Some(Card::new(self.mtm, &says, tip, is_opened, is_sent_away));
    }

    fn says_again(&mut self) {
        // Not before he said it first, nor on his way out.
        if self.leaves.is_some() || self.card_until.is_none() {
            return;
        }
        let until = Instant::now() + CARD_AGAIN;
        self.card_until = self.card_until.max(Some(until));
        if self.card.is_none() {
            self.says();
        }
    }

    fn folds_the_card(&mut self, now: Instant) {
        if self.card_until.is_some_and(|until| until <= now) {
            self.card = None;
        }
    }

    /// Whoever he calls for may be another by now, and the wait a long one.
    fn goes_on(&mut self, still: Option<Call>, is_long: bool, times: &Times) {
        let Some(call) = still else {
            return;
        };
        let matter = Matter::Of(call);
        let is_another = matter != self.matter;
        let gets_long = is_long && !self.is_long;
        self.matter = matter;
        self.is_long = is_long;
        if gets_long {
            self.story = in_motion(Story::of(Feeling::Sulks, times, &self.places, true, 0));
            (self.came, self.began) = (Instant::now(), Instant::now());
            (self.fidget_at, self.fidgets) = (None, 0);
            self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
        }
        if self.card_until.is_some() && (is_another || gets_long) {
            self.card = None;
            self.says_again();
            self.view
                .is_read(ReadAs::Button, &self.says_what().spoken(), None);
        }
    }

    /// The Dock, the screens or the Space changed.
    fn stands_on(&mut self, app: &AppHandle) {
        let Some((screen, places)) = places(self.mtm, app) else {
            return;
        };
        if self.frames.is_some() || (screen, places) == (self.screen, self.places) {
            return;
        }
        (self.screen, self.places) = (screen, places);
        let shot = self.drawn.borrow().shot;
        if let Some(shot) = shot {
            self.stands_at(Shot {
                x: places.stays,
                y: places.floor,
                ..shot
            });
        }
        if self.card.is_some() {
            self.says();
        }
    }
}

fn in_motion(story: Story) -> Story {
    if wants_no_motion() {
        story.still()
    } else {
        story
    }
}

/// The one way onto the screen for him and his card.
fn shows(window: &KeyPanel) {
    window.orderFrontRegardless();
}

/// On the screen whose menu bar the person uses.
fn places(mtm: MainThreadMarker, app: &AppHandle) -> Option<(NSRect, Places)> {
    let screen = NSScreen::mainScreen(mtm).or_else(|| NSScreen::screens(mtm).iter().next())?;
    let tray = app.tray_by_id(NATIVE_TRAY_ID);
    let item = tray.and_then(|tray| place_of(&tray));
    let whole = screen.frame();
    Some((whole, places_on(whole, screen.visibleFrame(), item)))
}

fn places_on(whole: NSRect, free: NSRect, item: Option<NSRect>) -> Places {
    let top = whole.origin.y + whole.size.height;
    let door = item.map(|item| {
        let x = item.origin.x + item.size.width / 2.0 - whole.origin.x;
        let y = top - item.origin.y - item.size.height / 2.0;
        (x, y)
    });
    let is_there = |(x, y): &(f64, f64)| {
        (0.0..whole.size.width).contains(x) && (0.0..whole.size.height).contains(y)
    };
    let menu_bar = top - free.origin.y - free.size.height;
    let elsewhere = (whole.size.width - DOOR_FROM_THE_RIGHT, menu_bar / 2.0);
    let door = door.filter(is_there).unwrap_or(elsewhere);
    let left = free.origin.x - whole.origin.x;
    let (first, last) = (left + FROM_THE_EDGE, left + free.size.width - FROM_THE_EDGE);
    let lands = (door.0 - LEFT_OF_THE_ITEM).min(last).max(first);
    Places {
        door,
        lands,
        stays: (lands - RUNS).max(first),
        floor: top - free.origin.y - FLOOR_OVER_DOCK,
    }
}

fn sheet_of(clip: Clip) -> Option<Retained<NSImage>> {
    let sheet = image(clip.sheet())?;
    let NSSize { width, height } = sheet.size();
    sheet.setSize(NSSize::new(width * CELL / height, CELL));
    Some(sheet)
}

fn draw(drawn: &Drawn) {
    let (Some(shot), Some((_, sheet))) = (drawn.shot, &drawn.sheet) else {
        return;
    };
    let Some(context) = NSGraphicsContext::currentContext() else {
        return;
    };
    if shot.stands {
        fill(
            rect(CELL / 2.0 - 32.0, FEET - 4.0, 64.0, 8.0),
            4.0,
            black(0.18),
        );
    }
    let left = shot.clip.middle().mul_add(-shot.size, CELL / 2.0);
    let top = FEET.mul_add(-shot.size, FEET);
    let cell = rect(left, top, CELL * shot.size, CELL * shot.size);
    let from = NSRect::new(
        NSPoint::new(f64::from(shot.cell) * CELL, 0.0),
        NSSize::new(CELL, CELL),
    );
    context.setImageInterpolation(NSImageInterpolation::None);
    draw_part(sheet, cell, from);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(left: f64, bottom: f64, wide: f64, high: f64) -> NSRect {
        NSRect::new(NSPoint::new(left, bottom), NSSize::new(wide, high))
    }

    #[test]
    fn he_stands_over_the_dock_and_left_of_the_item_on_each_screen() {
        // A screen to the left of the first, a little lower.
        let whole = at(-1920.0, -40.0, 1920.0, 1080.0);
        let free = at(-1920.0, 30.0, 1920.0, 985.0);
        let item = at(-500.0, 1015.0, 30.0, 25.0);
        let places = places_on(whole, free, Some(item));
        assert_eq!(places.door, (1435.0, 12.5));
        assert_eq!((places.lands, places.stays), (1355.0, 1035.0));
        assert_eq!(places.floor.to_bits(), 1004.0f64.to_bits());
    }

    #[test]
    fn an_item_that_is_nowhere_gives_him_a_door_at_the_right() {
        let whole = at(0.0, 0.0, 1512.0, 982.0);
        let free = at(0.0, 70.0, 1512.0, 879.0);
        for item in [None, Some(at(2000.0, 957.0, 30.0, 25.0))] {
            assert_eq!(places_on(whole, free, item).door, (1312.0, 16.5));
        }
    }

    #[test]
    fn beside_the_edge_his_card_still_has_room() {
        let whole = at(0.0, 0.0, 1024.0, 768.0);
        let free = at(80.0, 0.0, 944.0, 743.0);
        for left in [90.0, 400.0, 1000.0] {
            let places = places_on(whole, free, Some(at(left, 743.0, 24.0, 25.0)));
            assert!(places.stays >= 80.0 + FROM_THE_EDGE, "{places:?}");
            assert!(places.lands <= 1024.0 - FROM_THE_EDGE, "{places:?}");
            assert!(places.stays <= places.lands);
        }
    }
}
