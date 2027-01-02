//! Moru out on the screen: he falls out of the item, runs over and calls the person to a session that waits,
//! and tells of one that failed or ended long work. `calls` says for whom, `acts` what he does, `card` what
//! he says. He takes neither the keyboard nor the front, and once he stands still nothing runs. All of it is
//! on the main thread.

mod acts;
mod body;
mod card;
mod matter;
mod show;
mod strokes;

use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime};

use objc2_app_kit::{NSApplication, NSEvent, NSScreen, NSWindowOcclusionState};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect};
use tauri::AppHandle;

use self::acts::{Feeling, Parting, Places, Scene, Shot, Story, Times};
use self::body::{Body, Who};
use self::card::{Card, says};
use self::matter::Matter;
use self::show::Show;
use self::strokes::Strokes;
use super::clock;
use super::panel::Ask;
use super::{Language, NATIVE_TRAY_ID, answers_to, language, place_of};
use crate::app_shell::closed_window::comes_out;
use crate::app_shell::occasions::News;
use crate::app_shell::outside_window::calls::{Call, Calls, Why};
use crate::app_shell::outside_window::card_time::{Before, CardTime};
use crate::app_shell::outside_window::says::Says;
use crate::app_shell::outside_window::sessions::Shown;
use crate::app_shell::paint::wants_no_motion;
use crate::app_shell::system_calls::macos::panel::{
    Arrangement, KeyPanel, ReadAs, Timer, Touch, announce,
};

const FRAME_S: f64 = 1.0 / 60.0;
/// Of a fidget, in which nothing moves across the screen.
const FIDGET_FRAME_S: f64 = 1.0 / 20.0;
/// He fidgets often at first, then seldom, as he may stand there for hours.
const FIDGETS_EVERY: Duration = Duration::from_secs(9);
const FIDGETS_LATER: Duration = Duration::from_secs(45);
const LIVELY: Duration = Duration::from_secs(120);
/// What asks nothing he shows again between, and not as he is about to go.
const SHOWS_AGAIN_EVERY: Duration = Duration::from_secs(3);
const LEAST_TO_SHOW_AGAIN: Duration = Duration::from_secs(2);
const FLOOR_OVER_DOCK: f64 = 6.0;
const FROM_THE_EDGE: f64 = 148.0;
const LEFT_OF_THE_ITEM: f64 = 80.0;
const RUNS: f64 = 320.0;
/// Of an item that has no place on the screen the person uses.
const DOOR_FROM_THE_RIGHT: f64 = 200.0;
/// Then he only sits there, and says it again to whoever points at him.
const CARD_STANDS: Duration = Duration::from_secs(20);
const CARD_AGAIN: Duration = Duration::from_secs(8);
/// Nobody saw him for so long. A look at another Space is no absence.
const FALLS_ASLEEP: Duration = Duration::from_mins(1);
/// The hours in which he yawns.
const NIGHT_ENDS: u32 = 5;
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
    show: Option<Show>,
    /// The last day with one.
    show_day: Option<(u32, u32)>,
    /// Until there is something else to do.
    next: Option<Timer>,
}

/// While he is on the screen.
struct Out {
    mtm: MainThreadMarker,
    language: Language,
    matter: Matter,
    is_long: bool,
    story: Story,
    began: Instant,
    came: Instant,
    fidget_at: Option<Instant>,
    fidgets: usize,
    places: Places,
    screen: NSRect,
    body: Body,
    strokes: Strokes,
    card: Option<Card>,
    /// Hidden by a press on it, which has to end before it goes.
    hidden: Option<Card>,
    /// `None` before he said it.
    card_time: Option<CardTime>,
    hidden_since: Option<Instant>,
    is_asleep: bool,
    /// On his way back. It begins once he stands.
    leaves: Option<Parting>,
    is_leaving: bool,
    frames: Option<Timer>,
    _arrangement: Arrangement,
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
            show: None,
            show_day: None,
            next: None,
        });
        moru.shown = shown.clone();
        let failed = moru.calls.follow(shown, Instant::now());
        if let Some(failed) = failed
            && comes_out(app).for_failures
        {
            moru.gives_way();
            if moru.may_come() {
                moru.comes(Matter::Of(Box::new(failed)));
            }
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
        moru.comes(Matter::Of(Box::new(call)));
        moru.is_seen()
    })
    .unwrap_or(false)
}

/// `false` where he is out for something else, or the person looks at Atlas.
pub(super) fn brings(news: News) -> bool {
    with_moru(|moru| {
        let may_come = moru.may_come();
        if may_come {
            moru.comes(Matter::Is(news));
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

fn show_goes_on() {
    with_moru(Moru::show_goes_on);
}

/// The person pressed one of those in the show.
fn is_tickled(which: usize) {
    with_moru(|moru| {
        if let Some(show) = &mut moru.show {
            show.is_tickled(which);
        }
    });
}

/// A show at once, asked for by whoever pokes him in the panel.
pub(super) fn shows_now() {
    with_moru(|moru| {
        if moru.out.is_none() {
            moru.begins_a_show();
        }
    });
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
    with_moru(|moru| moru.leaves(Parting::Dismissed));
}

fn is_opened() {
    let opens = with_moru(|moru| {
        let out = moru.out.as_ref().filter(|out| out.leaves.is_none())?;
        let ask = opens_what(&out.matter);
        let is_glad = feeling_of(&out.matter, out.is_long).is_glad();
        let app = moru.app.clone();
        moru.leaves(if is_glad {
            Parting::Cheered
        } else {
            Parting::Dismissed
        });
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
            out.may_be_stroked(&moru.times);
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

    /// What asks for nothing is not held for a person who is away while somebody needs them.
    fn gives_way(&mut self) {
        let holds_news = |out: &Out| out.matter.waits().is_none() && out.card_time.is_some();
        if let Some(out) = self
            .out
            .take_if(|out| holds_news(out) && !out.is_in_sight())
        {
            out.body.window.orderOut(None);
        }
    }

    fn is_seen(&self) -> bool {
        let out = self.out.as_ref();
        out.is_some_and(|out| out.body.window.isOnActiveSpace())
    }

    fn comes(&mut self, matter: Matter) {
        self.turn += 1;
        if let Some(show) = &mut self.show {
            show.ends();
        }
        let is_night = clock::day_and_hour().is_some_and(|(_, hour)| hour < NIGHT_ENDS);
        self.out = Out::new(
            self.mtm,
            &self.app,
            &self.times,
            matter,
            (!is_night).then_some(self.turn),
        );
        self.moves();
    }

    fn leaves(&mut self, parting: Parting) {
        if let Some(out) = &mut self.out
            && out.leaves.is_none()
        {
            out.leaves = Some(parting);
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
        if let Some(show) = self.show.as_mut().filter(|_| is_in_front) {
            show.ends();
        }
        if wants.for_waits && !is_in_front && self.calls.is_due(now) {
            self.gives_way();
        }
        let mut again = vec![];
        if let Some(out) = self.out.as_mut().filter(|out| out.leaves.is_none()) {
            out.looks_for_the_person(now, &self.times);
            out.holds_the_card(now);
            let of_a_wait = out.matter.waits();
            let is_for_a_wait = of_a_wait.is_some();
            let still =
                of_a_wait.and_then(|call| self.calls.still(&self.shown, &call.session.agent));
            let leaves = if is_in_front || (is_for_a_wait && !wants.for_waits) {
                Some(Parting::Dismissed)
            } else if is_for_a_wait && still.is_none() {
                Some(Parting::Answered)
            } else {
                (!is_for_a_wait && out.has_told(now)).then_some(Parting::Dismissed)
            };
            if let Some(parting) = leaves {
                self.leaves(parting);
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
                if !is_for_a_wait && wants.for_waits {
                    again.extend(self.calls.due_at().filter(|due| *due > now));
                }
                let card_until = out.card_time.map(|time| time.until());
                again.extend(card_until.filter(|until| *until > now));
            }
        }
        if self.out.is_none() && wants.for_waits {
            if let Some(call) = self.calls.call(&self.shown, now, is_in_front) {
                self.comes(Matter::Of(Box::new(call)));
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
            let was_long_work =
                matches!(&out.matter, Matter::Of(call) if matches!(call.why, Why::Ended { .. }));
            self.out = None;
            // Somebody else may wait by now.
            self.looks();
            if was_long_work && self.out.is_none() && self.is_time_for_a_show() {
                self.begins_a_show();
            }
        } else if out.frames.is_none() {
            self.looks();
        }
    }
}

impl Moru {
    /// Long work is done and nobody works or waits any more: the first time on a day the others come too.
    fn is_time_for_a_show(&self) -> bool {
        let Shown { waits, works, .. } = &self.shown;
        let today = clock::day_and_hour().map(|(day, _)| day);
        comes_out(&self.app).for_shows
            && waits.is_empty()
            && works.is_empty()
            && !self.is_atlas_in_front()
            && today.is_some()
            && today != self.show_day
    }

    fn begins_a_show(&mut self) {
        if self.show.is_some() || wants_no_motion() {
            return;
        }
        let Some((screen, places)) = places(self.mtm, &self.app) else {
            return;
        };
        let day = clock::day_and_hour().map(|(day, _)| day);
        self.turn += 1;
        let himself = day.map_or(Who::Moru, show::dressed_on);
        self.show = Show::begins(
            self.mtm,
            &self.times,
            (screen, places),
            (self.turn, himself),
        );
        if self.show.is_some() {
            self.show_day = day;
        }
    }

    /// One frame of it.
    fn show_goes_on(&mut self) {
        if let Some(show) = &mut self.show
            && show.goes_on(&self.times)
        {
            self.show = None;
        }
    }
}

impl Out {
    fn new(
        mtm: MainThreadMarker,
        app: &AppHandle,
        times: &Times,
        matter: Matter,
        turn: Option<usize>,
    ) -> Option<Self> {
        let (screen, places) = places(mtm, app)?;
        let language = language(app);
        let spoken = says(&matter, false, language).spoken();
        let body = Body::new(mtm, (Who::Moru, 1.0), &spoken, |touch| match touch {
            Touch::Pressed => is_opened(),
            Touch::Over { is_inside: true } => is_pointed_at(),
            Touch::Over { .. } | Touch::Began | Touch::Held { .. } => {}
        });
        let feeling = feeling_of(&matter, false);
        let story = in_motion(Story::of(feeling, times, &places, false, turn));
        let arrangement = Arrangement::watch(mtm, the_screen_changed, the_look_was_set)
            .and_whether_it_is_seen(&body.window, time_passed);
        let mut out = Self {
            mtm,
            language,
            matter,
            is_long: false,
            story,
            began: Instant::now(),
            came: Instant::now(),
            fidget_at: None,
            fidgets: 0,
            places,
            screen,
            body,
            strokes: Strokes::default(),
            card: None,
            hidden: None,
            card_time: None,
            hidden_since: None,
            is_asleep: false,
            leaves: None,
            is_leaving: false,
            frames: Some(Timer::every(mtm, FRAME_S, frame_passes)),
            _arrangement: arrangement,
        };
        out.moves(times);
        shows(&out.body.window);
        Some(out)
    }

    /// `true` once he is gone.
    fn moves(&mut self, times: &Times) -> bool {
        self.hidden = None;
        let mut since = self.began.elapsed();
        let has_arrived = self.is_leaving || since >= self.story.arrives_after();
        if let Some(parting) = self.leaves
            && has_arrived
            && !self.is_leaving
        {
            self.is_leaving = true;
            let ends = self.story.breaks_off(times, &self.places, since);
            self.story = in_motion(Story::leaves(times, parting, ends));
            self.began = Instant::now();
            since = Duration::ZERO;
        }
        let Some(shot) = self.story.at(times, &self.places, since) else {
            self.body.window.orderOut(None);
            return true;
        };
        self.body.stands_at(shot, self.screen);
        if self.leaves.is_none() && has_arrived && self.card_time.is_none() {
            let waits = self.matter.waits().is_some();
            let stands = if waits { CARD_STANDS } else { NEWS_STANDS };
            self.card_time = Some(CardTime::begins(Instant::now(), stands));
            self.says();
            announce(self.mtm, &self.says_what().spoken());
        }
        if self.story.is_over(since) && self.leaves.is_none() {
            self.frames = None;
            let is_lively = self.came.elapsed() < LIVELY;
            let after = match self.matter.waits() {
                None => SHOWS_AGAIN_EVERY,
                Some(_) if is_lively => FIDGETS_EVERY,
                Some(_) => FIDGETS_LATER,
            };
            self.fidget_at = (!wants_no_motion()).then(|| Instant::now() + after);
        }
        false
    }

    fn fidgets(&mut self, now: Instant, times: &Times) {
        if self.frames.is_some() || self.fidget_at.is_none_or(|at| at > now) {
            return;
        }
        self.fidget_at = None;
        self.story = if let Some(Why::Waits(wish)) = self.matter.waits().map(|call| call.why) {
            Story::fidgets(times, wish, self.is_long, self.fidgets)
        } else {
            let goes_at = self.card_time.map(|time| time.until());
            if goes_at.is_some_and(|at| at < now + LEAST_TO_SHOW_AGAIN) {
                return;
            }
            Story::shows_again(times, feeling_of(&self.matter, false))
        };
        self.fidgets += 1;
        self.began = now;
        self.frames = Some(Timer::every(self.mtm, FIDGET_FRAME_S, frame_passes));
    }

    /// A pointer that goes to and fro over him, and not only past him.
    fn may_be_stroked(&mut self, times: &Times) {
        let now = Instant::now();
        let has_stroked = self.strokes.are_over(NSEvent::mouseLocation().x, now);
        let stands_still = self.story.is_over(self.began.elapsed()) && self.leaves.is_none();
        if !has_stroked || !stands_still || wants_no_motion() {
            return;
        }
        self.story = self.story.is_stroked(times);
        self.began = now;
        self.fidget_at = None;
        self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
    }

    fn says_what(&self) -> Says {
        says(&self.matter, self.is_long, self.language)
    }

    fn says(&mut self) {
        let NSRect { origin, size } = self.screen;
        let over_his_head = origin.y + size.height - self.places.floor
            + feeling_of(&self.matter, self.is_long).card_over();
        let tip = NSPoint::new(origin.x + self.places.stays, over_his_head);
        let says = self.says_what();
        self.body.view.is_read(ReadAs::Button, &says.spoken(), None);
        self.card = Some(Card::new(self.mtm, &says, tip, is_opened, is_sent_away));
    }

    fn says_again(&mut self) {
        // Not before he said it first, nor on his way out.
        let Some(time) = self.card_time.as_mut().filter(|_| self.leaves.is_none()) else {
            return;
        };
        time.lasts_at_least(Instant::now() + CARD_AGAIN);
        if self.card.is_none() {
            self.says();
        }
    }

    fn is_in_sight(&self) -> bool {
        is_in_sight(&self.body.window)
    }

    /// He dozes off where nobody is, and starts up once the person is back.
    fn looks_for_the_person(&mut self, now: Instant, times: &Times) {
        if self.is_in_sight() {
            self.hidden_since = None;
            if self.is_asleep {
                self.wakes(now, times);
            }
            return;
        }
        let since = *self.hidden_since.get_or_insert(now);
        let may_sleep = self.card_time.is_some() && self.frames.is_none() && !wants_no_motion();
        if self.is_asleep || !may_sleep || now.duration_since(since) < FALLS_ASLEEP {
            return;
        }
        self.is_asleep = true;
        self.fidget_at = None;
        self.story = Story::sleeps();
        if let Some(shot) = self.story.at(times, &self.places, Duration::ZERO) {
            self.body.stands_at(shot, self.screen);
        }
    }

    fn wakes(&mut self, now: Instant, times: &Times) {
        self.is_asleep = false;
        self.story = in_motion(Story::wakes(times, feeling_of(&self.matter, self.is_long)));
        (self.came, self.began, self.fidgets) = (now, now, 0);
        self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
        if self.card.is_none() {
            self.card_time = Some(CardTime::begins(now, CARD_STANDS));
            self.says();
        }
    }

    fn holds_the_card(&mut self, now: Instant) {
        let (Some(time), Some(card)) = (&mut self.card_time, &self.card) else {
            return;
        };
        let before = Before {
            is_in_sight: is_in_sight(&self.body.window),
            is_under_the_pointer: card.is_under_the_pointer() || self.body.is_under_the_pointer(),
        };
        time.goes_on(now, before);
    }

    fn has_told(&self, now: Instant) -> bool {
        self.card_time.is_some_and(|time| time.is_over(now))
    }

    fn folds_the_card(&mut self, now: Instant) {
        if self.has_told(now) {
            self.card = None;
        }
    }

    /// Whoever he calls for may be another by now, and the wait a long one.
    fn goes_on(&mut self, still: Option<Call>, is_long: bool, times: &Times) {
        let Some(call) = still else {
            return;
        };
        let matter = Matter::Of(Box::new(call));
        let is_another = matter != self.matter;
        let gets_long = is_long && !self.is_long;
        self.matter = matter;
        self.is_long = is_long;
        if gets_long {
            self.is_asleep = false;
            self.story = in_motion(Story::of(Feeling::Sulks, times, &self.places, true, None));
            (self.came, self.began) = (Instant::now(), Instant::now());
            (self.fidget_at, self.fidgets) = (None, 0);
            self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
        }
        if self.card_time.is_some() && (is_another || gets_long) {
            self.card = None;
            self.says_again();
            self.body
                .view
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
        if let Some(shot) = self.body.shot() {
            let there = Shot {
                x: places.stays,
                y: places.floor,
                ..shot
            };
            self.body.stands_at(there, screen);
        }
        if self.card.is_some() {
            self.says();
        }
    }
}

const fn feeling_of(matter: &Matter, is_long: bool) -> Feeling {
    let call = match matter {
        Matter::Of(call) => call,
        Matter::Is(news) => return Feeling::Shows(Scene::of(news)),
    };
    match call.why {
        Why::Waits(_) if is_long => Feeling::Sulks,
        Why::Waits(wish) => Feeling::Calls(wish),
        Why::Failed => Feeling::Cries,
        Why::Ended { .. } => Feeling::IsProud,
    }
}

fn in_motion(story: Story) -> Story {
    if wants_no_motion() {
        story.still()
    } else {
        story
    }
}

/// Nothing hides it: no app in full screen, no locked screen, no screen that sleeps.
fn is_in_sight(window: &KeyPanel) -> bool {
    window.isOnActiveSpace()
        && window
            .occlusionState()
            .contains(NSWindowOcclusionState::Visible)
}

fn is_under_the_pointer(window: &KeyPanel) -> bool {
    let NSRect { origin, size } = window.frame();
    let at = NSEvent::mouseLocation();
    (origin.x..origin.x + size.width).contains(&at.x)
        && (origin.y..origin.y + size.height).contains(&at.y)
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

#[cfg(test)]
mod tests {
    use objc2_foundation::NSSize;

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
