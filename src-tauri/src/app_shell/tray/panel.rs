//! The small window that opens from the item. `layout` says where everything stands, `drawing` draws one
//! part of it, and here the window opens, follows what is known, answers the pointer and the keys, and
//! closes. All of it is on the main thread.

mod asked;
mod drawing;
mod ground;
mod guard;
mod keys;
mod layout;
mod leaders;
mod moru;
mod motion;
mod placed;
mod words;

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::iter;
use std::rc::Rc;
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2_app_kit::{
    NSAccessibility as _, NSColor, NSEvent, NSPopUpMenuWindowLevel, NSScreen, NSView,
    NSWindowCollectionBehavior, NSWindowOrderingMode,
};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
use tower_watch::Whereabouts;

pub(super) use self::asked::Earlier;
use self::asked::{Cards, Sees};
use self::drawing::{Palette, Wishes};
use self::ground::{cuts_corners, ground, wishes};
use self::guard::Guard;
use self::keys::{Leads, leads};
use self::layout::{Area, Group, Layout, Name, Part, Piece, Press, Setting, Shape, WIDTH, rect};
use self::leaders::Figures;
use self::moru::{Pose, Times};
use self::placed::{Placed, Scrolls};
use self::words::asked::Asked;
use super::answering;
use super::by_itself::Cleared;
use super::clock::Clock;
use crate::app_shell::asks_of_tasks::{Answer, Became, Words};
use crate::app_shell::outside_window::sessions::{OfTask, Session, Shown};
use crate::app_shell::outside_window::words::Language;
use crate::app_shell::paint::wants_no_motion;
use crate::app_shell::plan_use;
use crate::app_shell::system_calls::macos::panel::{
    Key, KeyPanel, LooksAway, PartView, Scrolled, Timer, Touch, announce,
};
use crate::app_shell::this_mac::{ThisMac, Watching};
use agent_programs::plan_use::Plan;

const BELOW_MENU_BAR: f64 = 6.0;
const FROM_SCREEN_EDGE: f64 = 8.0;
/// Of the screen's height, what the panel leaves free.
const FREE_HEIGHT: f64 = 24.0;
const FRAME_S: f64 = 1.0 / 120.0;
/// Half of the shortest time a cell of Moru shows.
const MORU_FRAME_S: f64 = 0.03;
/// So many presses on him within this fetch the others for a show.
const POKES: usize = 5;
const POKED_WITHIN: Duration = Duration::from_secs(3);
/// How often it is seen whether an answer arrived, or a button takes a press yet.
const LOOKS_S: f64 = 0.05;
/// A minute that began shows within this.
const AGES_ARE_LOOKED_AT_S: f64 = 5.0;
/// A list that stays unreadable changes nothing here, so the button is pressed again after this.
const READS_AGAIN_FOR: Duration = Duration::from_secs(5);
/// Who stands still, and since when, is what a person who comes back looks for after who waits.
const OPENS_WITH: [Group; 1] = [Group::Idle];

/// What a press asks of the app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Ask {
    Session(Whereabouts),
    Task(OfTask),
    Answer {
        ask: String,
        terminal: String,
        answer: Answer,
    },
    ReadAgain,
    Resources,
    Agents,
    Automations,
    Window,
    /// Moru was poked until he fetched the others.
    Show,
    SessionStatus,
    Stay,
    Quit,
}

type Asks = Rc<dyn Fn(Ask)>;
type ReadsWords = Box<dyn Fn(&str) -> Option<Words>>;

/// The item the panel hangs under, on the screen, and how the app is told.
pub(super) struct Host {
    pub(super) item: NSRect,
    pub(super) spoken: String,
    pub(super) asks: Asks,
    pub(super) closed: Box<dyn Fn()>,
    /// Of a request that waits still, word for word.
    pub(super) words: ReadsWords,
    /// What Atlas did by itself, if it is still to be told.
    pub(super) cleared: Box<dyn Fn() -> Option<Cleared>>,
    /// What this Mac spends as far as it is known, and the reading that goes on until the panel closes.
    /// `None` where the person switched it off.
    pub(super) measures: Option<(ThisMac, Watching)>,
    /// The same of the agents' plans.
    pub(super) plans: Option<(Vec<Plan>, plan_use::Watching)>,
}

thread_local! {
    static OPEN: RefCell<Option<Panel>> = const { RefCell::new(None) };
    static LEAVING: RefCell<Option<Leaving>> = const { RefCell::new(None) };
}

pub(super) fn is_open() -> bool {
    OPEN.with_borrow(Option::is_some)
}

pub(super) fn opens(mtm: MainThreadMarker, shown: Shown, language: Language, host: Host) {
    let panel = Panel::new(mtm, shown, language, host);
    let window = panel.window.clone();
    OPEN.replace(Some(panel));
    window.makeKeyAndOrderFront(None);
}

/// What is known has changed while the panel stands open.
pub(super) fn follows(shown: Shown) {
    with_open(|panel| panel.follows(shown));
}

/// Another reading of this Mac, or none any more.
pub(super) fn measures(mac: Option<ThisMac>) {
    with_open(|panel| {
        panel.figures = mac.map(|mac| Figures::after(mac, panel.figures.as_ref()));
        panel.is_laid_out_anew();
    });
}

/// What the agents have used of their plans by now, or none any more.
pub(super) fn plans_are(plans: Option<Vec<Plan>>) {
    with_open(|panel| {
        panel.plans = plans.unwrap_or_default();
        panel.is_laid_out_anew();
    });
}

/// What became of an answer that was sent from here.
pub(super) fn became(ask: &str, became: Became) {
    with_open(|panel| {
        panel.cards.became(ask, became, Instant::now());
        panel.is_laid_out_anew();
    });
}

pub(super) fn closes() {
    // Taken out first: the window tells that it lost the keyboard, which would close it again.
    let Some(panel) = OPEN.take() else {
        return;
    };
    (panel.host.closed)();
    if wants_no_motion() {
        panel.window.orderOut(None);
        return;
    }
    LEAVING.set(Some(Leaving {
        _frames: Timer::every(panel.mtm, FRAME_S, leaves),
        window: panel.window,
        began: Instant::now(),
    }));
}

/// A closed panel on its way out of sight. It answers nothing any more.
struct Leaving {
    window: Retained<KeyPanel>,
    began: Instant,
    _frames: Timer,
}

impl Drop for Leaving {
    fn drop(&mut self) {
        self.window.orderOut(None);
    }
}

fn leaves() {
    let is_gone = LEAVING.with_borrow(|leaving| {
        let Some(leaving) = leaving else {
            return false;
        };
        let share = leaving.began.elapsed().div_duration_f64(motion::LEAVES);
        leaving.window.setAlphaValue((1.0 - share).max(0.0));
        share >= 1.0
    });
    if is_gone {
        drop(LEAVING.take());
    }
}

fn with_open(does: impl FnOnce(&mut Panel)) {
    OPEN.with_borrow_mut(|open| {
        if let Some(panel) = open {
            does(panel);
        }
    });
}

/// A press on the item itself closes the panel by the item's own way.
fn is_on_item(panel: &Panel) -> bool {
    let at = NSEvent::mouseLocation();
    let NSRect { origin, size } = panel.host.item;
    (origin.x..=origin.x + size.width).contains(&at.x)
        && (origin.y..=origin.y + size.height).contains(&at.y)
}

fn pressed_elsewhere() {
    let is_elsewhere = OPEN.with_borrow(|open| open.as_ref().is_some_and(|it| !is_on_item(it)));
    if is_elsewhere {
        closes();
    }
}

fn lost_keyboard() {
    let is_the_items = OPEN.with_borrow(|open| {
        let is_pressed = NSEvent::pressedMouseButtons() != 0;
        open.as_ref().is_some_and(|it| is_pressed && is_on_item(it))
    });
    if !is_the_items {
        closes();
    }
}

fn frame_passes() {
    with_open(Panel::stands);
}

fn moru_moves() {
    with_open(Panel::moru_moves);
}

fn looks() {
    with_open(Panel::looks);
}

fn is_scrolled() {
    // Scrolled by the panel itself, it is held already, and looks once it is let go.
    OPEN.with(|open| {
        if let Ok(mut open) = open.try_borrow_mut()
            && let Some(panel) = open.as_mut()
        {
            panel.stand_answers();
        }
    });
}

fn time_passes() {
    with_open(Panel::time_passes);
}

fn touched(name: &Name, touch: Touch) {
    let mut pressed = None;
    let mut is_poked = false;
    with_open(|panel| {
        if let Some(placed) = panel.placed.get(name) {
            match touch {
                Touch::Began => panel.guard.begins(name, Instant::now()),
                Touch::Over { is_inside } if placed.look.borrow().touched.is_over != is_inside => {
                    placed.changes(|look| look.touched.is_over = is_inside);
                }
                Touch::Held { is_inside } if placed.look.borrow().touched.is_held != is_inside => {
                    placed.changes(|look| look.touched.is_held = is_inside);
                }
                Touch::Over { .. } | Touch::Held { .. } => {}
                Touch::Pressed => {
                    let is_moru = placed.look.borrow().part.moru.is_some();
                    is_poked = is_moru && panel.moru.is_poked();
                    pressed.clone_from(&placed.look.borrow().part.press);
                    let counts = panel.guard.ends(name);
                    pressed.take_if(|press| matches!(press, Press::Answer { .. }) && !counts);
                }
            }
        }
    });
    if is_poked {
        presses(Press::Show);
    } else if let Some(press) = pressed {
        presses(press);
    }
}

fn presses(press: Press) {
    let mut asks = None;
    with_open(|panel| asks = panel.presses(press));
    if let Some((tell, ask)) = asks {
        if !matches!(ask, Ask::ReadAgain | Ask::Answer { .. }) {
            closes();
        }
        tell(ask);
    }
}

fn hears(key: Key) {
    if key == Key::Escape {
        closes();
        return;
    }
    let mut pressed = None;
    with_open(|panel| pressed = panel.hears(key));
    if let Some(press) = pressed {
        presses(press);
    }
}

struct Moves {
    from: Layout,
    began: Instant,
    lasts: Duration,
    _frames: Timer,
}

/// The pose Moru took last, and since when.
struct Moru {
    pose: Option<Pose>,
    began: Instant,
    times: Times,
    frames: Option<Timer>,
    pokes: Vec<Instant>,
}

impl Moru {
    /// Once more, and now often enough within a short time.
    fn is_poked(&mut self) -> bool {
        let now = Instant::now();
        self.pokes.retain(|at| now - *at < POKED_WITHIN);
        self.pokes.push(now);
        self.pokes.len() >= POKES
    }
}

struct Panel {
    mtm: MainThreadMarker,
    window: Retained<KeyPanel>,
    ground: Vec<Retained<NSView>>,
    rows: Scrolls,
    /// Holds the rows, so that what is scrolled ends at the panel's own corners.
    clip: Retained<PartView>,
    unfolded: BTreeMap<Group, Scrolls>,
    foot: Retained<PartView>,
    placed: BTreeMap<Name, Placed>,
    shown: Shown,
    cards: Cards,
    cleared: Option<Cleared>,
    figures: Option<Figures>,
    plans: Vec<Plan>,
    guard: Guard,
    /// While an answer is under way, or a button takes no press yet.
    looks: Option<Timer>,
    _scrolled: Scrolled,
    layout: Layout,
    moves: Option<Moves>,
    moru: Moru,
    open_groups: Vec<Group>,
    focus: Option<Name>,
    asked_to_read_at: Option<Instant>,
    language: Language,
    room: f64,
    wishes: Wishes,
    host: Host,
    _minute: Timer,
    _away: LooksAway,
}

impl Panel {
    fn new(mtm: MainThreadMarker, mut shown: Shown, language: Language, host: Host) -> Self {
        let screen = screen_of(host.item, mtm);
        let room = screen.size.height - FREE_HEIGHT;
        answering::only_of(&shown);
        let cards = Cards::opens(&mut shown, &sees(&host));
        let cleared = (host.cleared)();
        let figures = host.measures.as_ref();
        let figures = figures.map(|(mac, _)| Figures::after(mac.clone(), None));
        let plans = host.plans.as_ref();
        let plans = plans.map_or_default(|(plans, _)| plans.clone());
        let knows = Knows {
            shown: &shown,
            cards: &cards,
            cleared,
            figures: figures.as_ref(),
            plans: &plans,
        };
        let layout = lay_out(knows, language, &OPENS_WITH, room);
        let size = NSSize::new(WIDTH, layout.height);
        let window = KeyPanel::new(mtm, size, hears, lost_keyboard);
        window.setLevel(NSPopUpMenuWindowLevel);
        window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
        window.setOpaque(false);
        window.setBackgroundColor(Some(&NSColor::clearColor()));
        window.setHasShadow(true);
        window.setHidesOnDeactivate(false);
        window.setTitle(&NSString::from_str(&host.spoken));
        window.setAccessibilityLabel(Some(&NSString::from_str(&host.spoken)));
        window.looks_like_the_mac();
        let right = (host.item.origin.x + host.item.size.width)
            .min(screen.origin.x + screen.size.width - FROM_SCREEN_EDGE)
            .max(screen.origin.x + FROM_SCREEN_EDGE + WIDTH);
        window.setFrameTopLeftPoint(NSPoint::new(
            right - WIDTH,
            host.item.origin.y - BELOW_MENU_BAR,
        ));

        let wishes = wishes();
        let whole = PartView::new(mtm, NSRect::new(NSPoint::ZERO, size), |_| {}, |_| {});
        let ground = ground(mtm, whole.bounds(), wishes);
        for view in &ground {
            whole.addSubview(view);
        }
        let rows = Scrolls::new(mtm);
        let scrolled = Scrolled::watch(mtm, &rows.view, is_scrolled);
        let foot = PartView::new(mtm, NSRect::ZERO, |_| {}, |_| {});
        let clip = PartView::new(mtm, whole.bounds(), |_| {}, |_| {});
        cuts_corners(&clip);
        clip.addSubview(&rows.view);
        whole.addSubview(&clip);
        whole.addSubview(&foot);
        window.setContentView(Some(&whole));

        let mut panel = Self {
            mtm,
            window,
            ground,
            rows,
            clip,
            unfolded: BTreeMap::new(),
            foot,
            placed: BTreeMap::new(),
            shown,
            cards,
            cleared,
            figures,
            plans,
            guard: Guard::default(),
            looks: None,
            _scrolled: scrolled,
            layout,
            moves: None,
            moru: Moru {
                pose: None,
                began: Instant::now(),
                times: Times::read(),
                frames: None,
                pokes: vec![],
            },
            open_groups: OPENS_WITH.to_vec(),
            focus: None,
            asked_to_read_at: None,
            language,
            room,
            wishes,
            host,
            _minute: Timer::every(mtm, AGES_ARE_LOOKED_AT_S, time_passes),
            _away: LooksAway::watch(mtm, pressed_elsewhere, closes),
        };
        panel.stands();
        panel
    }

    fn follows(&mut self, mut shown: Shown) {
        self.cards
            .follow(&mut shown, &self.shown, &sees(&self.host));
        let shown = shown.in_the_place_of(&self.shown);
        let is_new = |one: &&Session| self.shown.waits.iter().all(|old| old.agent != one.agent);
        let new: Vec<String> = shown
            .waits
            .iter()
            .filter(is_new)
            .map(|one| one.agent.clone())
            .collect();
        self.shown = shown;
        self.asked_to_read_at = None;
        self.is_laid_out_anew();
        for part in &self.layout.rows.parts {
            if let Name::Session { agent, .. } | Name::Card(agent) = &part.name
                && new.contains(agent)
            {
                announce(self.mtm, &part.spoken);
            }
        }
    }

    fn time_passes(&mut self) {
        let reads = |at: &Instant| at.elapsed() < READS_AGAIN_FOR;
        self.asked_to_read_at = self.asked_to_read_at.filter(reads);
        let now = wishes();
        if now != self.wishes {
            self.wishes = now;
            self.window.looks_like_the_mac();
            self.takes_ground();
        }
        // Told once, it stays until the panel closes.
        self.cleared = (self.host.cleared)().or(self.cleared);
        self.is_laid_out_anew();
    }

    fn looks(&mut self) {
        if self.cards.time_passes(Instant::now()) {
            self.is_laid_out_anew();
        } else {
            self.stand_answers();
        }
    }

    /// What became of a request is said once, for those who do not see it.
    fn tells(&mut self) {
        for (task, status) in self.cards.news() {
            announce(self.mtm, &Asked::Told(status, &task).in_(self.language));
        }
    }

    /// Where the answers stand now, and which of them take a press.
    fn stand_answers(&mut self) {
        let now = Instant::now();
        let is_answer =
            |placed: &Placed| matches!(placed.look.borrow().part.press, Some(Press::Answer { .. }));
        let answers = self.placed.iter().filter(|(_, placed)| is_answer(placed));
        let places = answers.map(|(name, placed)| {
            // What macOS calls visible reaches past the button itself.
            let seen = overlap(placed.view.bounds(), placed.view.visibleRect());
            let place = placed.view.convertRect_toView(seen, None);
            (name.clone(), self.below_the_top(place))
        });
        self.guard.stand(places.collect(), now);
        for (name, placed) in &self.placed {
            let is_asleep = is_answer(placed) && !self.guard.is_awake(name, now);
            if placed.look.borrow().touched.is_asleep != is_asleep {
                placed.changes(|look| look.touched.is_asleep = is_asleep);
            }
        }
        let is_at_rest = self.guard.all_awake(now) && !self.cards.is_under_way();
        if is_at_rest {
            self.looks = None;
        } else if self.looks.is_none() {
            self.looks = Some(Timer::every(self.mtm, LOOKS_S, looks));
        }
    }

    /// A place in the window, measured from its top, which stays where it is while the panel grows.
    fn below_the_top(&self, place: NSRect) -> NSRect {
        let height = self.window.frame().size.height;
        let top = height - place.origin.y - place.size.height;
        rect(place.origin.x, top, place.size.width, place.size.height)
    }

    /// Another ground under the same rows, for another light or none that shines through.
    fn takes_ground(&mut self) {
        let Some(whole) = self.window.contentView() else {
            return;
        };
        for view in self.ground.drain(..) {
            view.removeFromSuperview();
        }
        for view in ground(self.mtm, whole.bounds(), self.wishes) {
            whole.addSubview_positioned_relativeTo(
                &view,
                NSWindowOrderingMode::Below,
                Some(&self.clip),
            );
            self.ground.push(view);
        }
        let palette = Palette::of(self.wishes);
        for placed in self.placed.values() {
            placed.changes(|look| look.palette = palette);
        }
    }

    fn is_laid_out_anew(&mut self) {
        self.tells();
        let knows = Knows {
            shown: &self.shown,
            cards: &self.cards,
            cleared: self.cleared,
            figures: self.figures.as_ref(),
            plans: &self.plans,
        };
        let next = lay_out(knows, self.language, &self.open_groups, self.room);
        let from = std::mem::replace(&mut self.layout, next);
        let lasts = motion::lasts(&from, &self.layout).filter(|_| !wants_no_motion());
        if let Some(lasts) = lasts {
            self.moves = Some(Moves {
                from,
                began: Instant::now(),
                lasts,
                _frames: Timer::every(self.mtm, FRAME_S, frame_passes),
            });
        }
        self.stands();
    }

    /// Puts every view where it stands now, and takes away what is gone.
    fn stands(&mut self) {
        let share = self.moves.as_ref().map_or(1.0, |moves| {
            moves.began.elapsed().div_duration_f64(moves.lasts).min(1.0)
        });
        if share >= 1.0 {
            self.moves = None;
        }
        let to = self.layout.clone();
        let from = self.moves.as_ref().map(|moves| moves.from.clone());
        let share = motion::eased(share);
        self.stands_between(from.as_ref().unwrap_or(&to), &to, share);
        self.moru_stands();
    }

    /// Another pose begins with the way into it.
    fn moru_stands(&mut self) {
        let first = self.layout.rows.parts.first();
        let mut parts = first
            .into_iter()
            .flat_map(|it| iter::once(it).chain(&it.parts));
        let pose = parts.find_map(|part| part.moru).map(|(pose, _)| pose);
        if pose != self.moru.pose {
            self.moru.pose = pose;
            self.moru.began = Instant::now();
            self.moru.frames =
                (!wants_no_motion()).then(|| Timer::every(self.mtm, MORU_FRAME_S, moru_moves));
        }
        self.moru_moves();
    }

    fn moru_moves(&mut self) {
        let Moru {
            pose,
            began,
            times,
            frames,
            ..
        } = &mut self.moru;
        let is_moving = frames.is_some();
        let pose = pose.filter(|_| is_moving);
        let cell = pose.and_then(|pose| pose.moving(times, began.elapsed()));
        if cell.is_none() {
            *frames = None;
        }
        for placed in self.placed.values() {
            let changes = {
                let look = placed.look.borrow();
                look.part.moru.is_some() && look.cell != cell
            };
            if changes {
                placed.changes(|look| look.cell = cell);
            }
        }
    }

    fn stands_between(&mut self, from: &Layout, to: &Layout, share: f64) {
        let height = motion::mix(from.height, to.height, share);
        self.has_height(height);
        let groups: Vec<Group> = [Group::Works, Group::Idle, Group::Ports]
            .into_iter()
            .filter(|group| area_of(from, *group).is_some() || area_of(to, *group).is_some())
            .collect();
        self.unfolded.retain(|group, scrolls| {
            let stays = groups.contains(group);
            if !stays {
                scrolls.view.removeFromSuperview();
            }
            stays
        });
        let rows = motion::between(from.rows.frame, to.rows.frame, share);
        let content = motion::mix(from.rows.content, to.rows.content, share);
        self.rows.stands(rows, content);
        for group in groups {
            let folded = |area: &Area| {
                let NSRect { origin, size } = area.frame;
                rect(origin.x, origin.y, size.width, 0.0)
            };
            let (before, after) = (area_of(from, group), area_of(to, group));
            let Some(any) = after.or(before) else {
                continue;
            };
            let begins = before.map_or_else(|| folded(any), |area| area.frame);
            let ends = after.map_or_else(|| folded(any), |area| area.frame);
            let mtm = self.mtm;
            let under = &self.rows.holds;
            let scrolls = self.unfolded.entry(group).or_insert_with(|| {
                let scrolls = Scrolls::new(mtm);
                under.addSubview(&scrolls.view);
                scrolls
            });
            scrolls.stands(motion::between(begins, ends, share), any.content);
        }
        self.foot
            .setFrame(motion::between(from.foot.frame, to.foot.frame, share));

        let before = places(from);
        let after = places(to);
        self.placed.retain(|name, placed| {
            let stays = after.contains_key(name) || (share < 1.0 && before.contains_key(name));
            if !stays {
                placed.view.removeFromSuperview();
            }
            stays
        });
        for (name, (slot, part)) in &after {
            let is_of_new = |part: &Name| matches!(part, Name::Of(card, _) if !before.contains_key(&Name::Card(card.clone())));
            let was = before.get(name).or_else(|| before.get(&name.as_it_was()?));
            let was = was.map(|(_, part)| part.frame);
            let placed = self.has(name, *slot, part);
            placed.becomes(part);
            let frame = motion::between(was.unwrap_or(part.frame), part.frame, share);
            // Its corners move with its size.
            let is_resized = part.shape == Shape::Well && placed.view.frame().size != frame.size;
            placed.view.setFrame(frame);
            if is_resized {
                placed.view.setNeedsDisplay(true);
            }
            placed
                .view
                .setAlphaValue(if was.is_some() || is_of_new(name) {
                    1.0
                } else {
                    match slot {
                        // The area they stand in opens over them, so nothing lies under them.
                        Slot::Under(_) => share,
                        // Its words change at once, and only the ground below them fades.
                        Slot::InCard if !matches!(part.shape, Shape::Ground { .. }) => 1.0,
                        Slot::Rows | Slot::Foot | Slot::InCard => motion::arrived(share),
                    }
                });
        }
        for (name, (slot, part)) in &before {
            if !after.contains_key(name) && share < 1.0 {
                let placed = self.has(name, *slot, part);
                if *slot == Slot::InCard {
                    placed.becomes(&part.without_words());
                }
                let stands_there = |it: Name| after.contains_key(&it);
                if name.as_it_was().is_some_and(stands_there) {
                    // Its words stand in the other already; two on one line would be read as neither.
                    placed.becomes(&Part {
                        compass: None,
                        moru: None,
                        texts: vec![],
                        ..(*part).clone()
                    });
                }
                placed.view.setAlphaValue(1.0 - share);
            }
        }
        let is_busy = self.asked_to_read_at.is_some();
        if let Some(statement) = self.placed.get(&Name::Statement)
            && statement.look.borrow().touched.is_busy != is_busy
        {
            statement.changes(|look| look.touched.is_busy = is_busy);
        }
        if share >= 1.0 {
            self.cards_are_read(to);
        }
        self.is_focused();
        self.stand_answers();
    }

    /// Each card's parts are read from its top, whichever came last.
    fn cards_are_read(&self, layout: &Layout) {
        for card in layout
            .rows
            .parts
            .iter()
            .filter(|part| part.shape == Shape::Card)
        {
            let held = card
                .parts
                .iter()
                .filter_map(|part| self.placed.get(&part.name));
            let read = held.filter(|placed| placed.view.isAccessibilityElement());
            let views: Vec<_> = read.map(|placed| placed.view.clone()).collect();
            if let Some(placed) = self.placed.get(&card.name) {
                placed.view.is_read_as(&views);
            }
        }
    }

    /// The top edge stays under the menu bar.
    fn has_height(&self, height: f64) {
        let mut frame = self.window.frame();
        if (frame.size.height - height).abs() > f64::EPSILON {
            frame.origin.y += frame.size.height - height;
            frame.size.height = height;
            self.window.setFrame_display(frame, false);
            self.window.invalidateShadow();
        }
    }

    fn has(&mut self, name: &Name, slot: Slot, part: &Part) -> &Placed {
        let mtm = self.mtm;
        let palette = Palette::of(self.wishes);
        let holds = match slot {
            Slot::Rows => &self.rows.holds,
            Slot::Under(group) => self
                .unfolded
                .get(&group)
                .map_or(&self.rows.holds, |it| &it.holds),
            Slot::Foot => &self.foot,
            Slot::InCard => match name {
                Name::Of(card, _) => {
                    let card = self.placed.get(&Name::Card(card.clone()));
                    card.map_or(&self.rows.holds, |card| &card.view)
                }
                _ => &self.rows.holds,
            },
        }
        .clone();
        self.placed.entry(name.clone()).or_insert_with(|| {
            let placed = Placed::new(mtm, part.clone(), &palette, touched);
            if matches!(part.shape, Shape::Ground { .. } | Shape::Well) {
                let below = NSWindowOrderingMode::Below;
                holds.addSubview_positioned_relativeTo(&placed.view, below, None);
            } else {
                holds.addSubview(&placed.view);
            }
            placed
        })
    }

    fn is_focused(&mut self) {
        // An answer that is gone leaves the keyboard on its card.
        let is_gone = |name: &&Name| {
            let stops = self.layout.stops();
            stops.iter().all(|stop| stop.part.name != **name)
        };
        if let Some(Name::Of(card, _)) = self.focus.as_ref().filter(is_gone) {
            self.focus = Some(Name::Card(card.clone()));
        }
        for (name, placed) in &self.placed {
            // The card itself lies under all it holds, so its ground draws the ring.
            let is_focused = match (name, &self.focus) {
                (Name::Of(card, Piece::Ground { .. }), Some(Name::Card(focused))) => {
                    card == focused
                }
                (name, focus) => focus.as_ref() == Some(name),
            };
            if placed.look.borrow().touched.is_focused != is_focused {
                placed.changes(|look| look.touched.is_focused = is_focused);
            }
        }
    }

    fn hears(&mut self, key: Key) -> Option<Press> {
        match leads(&self.layout.stops(), self.focus.as_ref(), key)? {
            Leads::Presses(name, press) => {
                let counts = {
                    self.guard.begins(&name, Instant::now());
                    self.guard.ends(&name)
                };
                (counts || !matches!(press, Press::Answer { .. })).then_some(press)
            }
            Leads::To(name) => {
                if let Some(placed) = self.placed.get(&name) {
                    placed.view.scrollRectToVisible(placed.view.bounds());
                }
                self.guard.is_reached(&name, Instant::now());
                self.focus = Some(name);
                self.is_focused();
                self.stand_answers();
                None
            }
        }
    }

    /// Whether all is seen that `answer` is about. If not, it is brought into sight.
    fn is_seen(&self, ask: &str) -> bool {
        let Some((card, whole)) = self
            .layout
            .asked_in(ask, self.layout.rows.frame.size.height)
        else {
            return false;
        };
        let seen = self.placed.get(card).map(|card| {
            let is_seen = holds(card.view.visibleRect(), whole);
            if !is_seen {
                card.view.scrollRectToVisible(whole);
            }
            is_seen
        });
        seen == Some(true)
    }

    fn presses(&mut self, press: Press) -> Option<(Asks, Ask)> {
        let ask = match press {
            Press::Fold(group) => {
                if self.open_groups.contains(&group) {
                    self.open_groups.retain(|open| *open != group);
                } else {
                    self.open_groups.push(group);
                }
                self.is_laid_out_anew();
                return None;
            }
            Press::Answer { ask, answer } => {
                if answer == Answer::AllowOnce && !self.is_seen(&ask) {
                    self.stand_answers();
                    return None;
                }
                let holds = |one: &&Session| {
                    let card = self.cards.of(&one.agent);
                    card.is_some_and(|card| card.asks.iter().any(|one| one.id == ask))
                };
                let card = self.shown.waits.iter().find(holds)?;
                let terminal = card.task.as_ref()?.terminal.clone();
                if !self.cards.sends(&ask, answer, Instant::now()) {
                    return None;
                }
                self.is_laid_out_anew();
                Ask::Answer {
                    ask,
                    terminal,
                    answer,
                }
            }
            Press::ReadAgain if self.asked_to_read_at.is_some() => return None,
            Press::Show => Ask::Show,
            Press::ReadAgain => {
                self.asked_to_read_at = Some(Instant::now());
                self.stands();
                Ask::ReadAgain
            }
            Press::Session(agent) => {
                let every = [
                    &self.shown.waits,
                    &self.shown.others,
                    &self.shown.works,
                    &self.shown.idle,
                ];
                let session = every.into_iter().flatten().find(|one| one.agent == agent)?;
                match &session.task {
                    Some(task) => Ask::Task(task.clone()),
                    None => Ask::Session(session.lives.clone()?),
                }
            }
            Press::Resources => Ask::Resources,
            Press::Agents => Ask::Agents,
            Press::Window => Ask::Window,
            Press::SessionStatus => Ask::SessionStatus,
            Press::Stay => Ask::Stay,
            Press::Quit => Ask::Quit,
        };
        Some((Rc::clone(&self.host.asks), ask))
    }
}

/// Which view holds a part.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Slot {
    Rows,
    Under(Group),
    Foot,
    InCard,
}

fn area_of(layout: &Layout, group: Group) -> Option<&Area> {
    let mut areas = layout.unfolded.iter();
    areas.find_map(|(of, area)| (*of == group).then_some(area))
}

fn places(layout: &Layout) -> BTreeMap<Name, (Slot, &Part)> {
    let rows = layout.rows.parts.iter().map(|part| (Slot::Rows, part));
    let foot = layout.foot.parts.iter().map(|part| (Slot::Foot, part));
    let under = layout.unfolded.iter().flat_map(|(group, area)| {
        let slot = Slot::Under(*group);
        area.parts.iter().map(move |part| (slot, part))
    });
    let cards = layout.rows.parts.iter();
    let in_cards = cards.flat_map(|card| card.parts.iter().map(|part| (Slot::InCard, part)));
    let every = rows.chain(in_cards).chain(under).chain(foot);
    every
        .map(|(slot, part)| (part.name.clone(), (slot, part)))
        .collect()
}

fn sees(host: &Host) -> Sees<'_> {
    Sees {
        words: &host.words,
        earlier: &answering::earlier,
        width: &drawing::width,
        now: Instant::now(),
    }
}

fn overlap(one: NSRect, other: NSRect) -> NSRect {
    let left = one.origin.x.max(other.origin.x);
    let top = one.origin.y.max(other.origin.y);
    let right = (one.origin.x + one.size.width).min(other.origin.x + other.size.width);
    let foot = (one.origin.y + one.size.height).min(other.origin.y + other.size.height);
    rect(left, top, (right - left).max(0.0), (foot - top).max(0.0))
}

fn holds(seen: NSRect, whole: NSRect) -> bool {
    const NEARLY: f64 = 0.5;
    let ends = |one: NSRect| {
        (
            one.origin.x + one.size.width,
            one.origin.y + one.size.height,
        )
    };
    let (seen_to, whole_to) = (ends(seen), ends(whole));
    seen.origin.x <= whole.origin.x + NEARLY
        && seen.origin.y <= whole.origin.y + NEARLY
        && seen_to.0 >= whole_to.0 - NEARLY
        && seen_to.1 >= whole_to.1 - NEARLY
}

/// All that the panel shows.
struct Knows<'a> {
    shown: &'a Shown,
    cards: &'a Cards,
    cleared: Option<Cleared>,
    figures: Option<&'a Figures>,
    plans: &'a [Plan],
}

fn lay_out(
    Knows {
        shown,
        cards,
        cleared,
        figures,
        plans,
    }: Knows<'_>,
    language: Language,
    unfolded: &[Group],
    room: f64,
) -> Layout {
    let clock = Clock::now(language);
    layout::layout(
        shown,
        &Setting {
            language,
            now: clock.now,
            clock: &|at| clock.write(at),
            ahead: &|at| clock.write_ahead(at),
            width: &drawing::width,
            unfolded,
            cards,
            cleared,
            plans,
            figures,
            room,
        },
    )
}

/// The visible part of the screen the item is on, below its menu bar.
fn screen_of(item: NSRect, mtm: MainThreadMarker) -> NSRect {
    let middle = item.origin.x + item.size.width / 2.0;
    let holds = |screen: &NSScreen| {
        let NSRect { origin, size } = screen.frame();
        (origin.x..origin.x + size.width).contains(&middle)
            && (origin.y..=origin.y + size.height).contains(&item.origin.y)
    };
    let every = NSScreen::screens(mtm);
    let under = every.iter().find(|screen| holds(screen));
    let under = under.or_else(|| NSScreen::mainScreen(mtm));
    under.map_or(item, |screen| screen.visibleFrame())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_button_is_seen_as_far_as_the_rows_show_it() {
        let button = rect(0.0, 0.0, 90.0, 28.0);
        let rows_above = rect(-15.0, -375.0, 392.0, 250.0);
        assert_eq!(overlap(button, rows_above).size, NSSize::new(90.0, 0.0));
        let to_its_middle = rect(-15.0, -236.0, 392.0, 250.0);
        assert_eq!(overlap(button, to_its_middle), rect(0.0, 0.0, 90.0, 14.0));
        let all = rect(-15.0, -100.0, 392.0, 250.0);
        assert_eq!(overlap(button, all), button);
        assert!(holds(all, button) && !holds(to_its_middle, button));
    }
}
