//! The small window that opens from the item. `layout` says where everything stands, `drawing` draws one
//! part of it, and here the window opens, follows what is known, answers the pointer and the keys, and
//! closes. All of it is on the main thread.

mod drawing;
mod ground;
mod layout;
mod motion;
mod placed;
mod words;

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2_app_kit::{
    NSAccessibility as _, NSColor, NSEvent, NSPopUpMenuWindowLevel, NSScreen, NSView,
    NSWindowCollectionBehavior, NSWindowOrderingMode, NSWorkspace,
};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
use tower_watch::Whereabouts;

use self::drawing::{Palette, Wishes};
use self::ground::{ground, wishes};
use self::layout::{Area, Group, Layout, Name, Part, Press, Setting, WIDTH, rect};
use self::placed::{Placed, Scrolls};
use super::clock::Clock;
use super::rows::{Session, Shown};
use super::words::Language;
use crate::app_shell::system_calls::macos::panel::{
    Key, KeyPanel, LooksAway, PartView, Timer, Touch, announce,
};

const BELOW_MENU_BAR: f64 = 6.0;
const FROM_SCREEN_EDGE: f64 = 8.0;
/// Of the screen's height, what the panel leaves free.
const FREE_HEIGHT: f64 = 24.0;
const FRAME_S: f64 = 1.0 / 120.0;
/// A minute that began shows within this.
const AGES_ARE_LOOKED_AT_S: f64 = 5.0;
/// A list that stays unreadable changes nothing here, so the button is pressed again after this.
const READS_AGAIN_FOR: Duration = Duration::from_secs(5);

/// What a press asks of the app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Ask {
    Session(Whereabouts),
    ReadAgain,
    Window,
    SessionStatus,
    Stay,
    Quit,
}

type Asks = Rc<dyn Fn(Ask)>;

/// The item the panel hangs under, on the screen, and how the app is told.
pub(super) struct Host {
    pub(super) item: NSRect,
    pub(super) spoken: String,
    pub(super) asks: Asks,
    pub(super) closed: Box<dyn Fn()>,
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

fn wants_no_motion() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

fn frame_passes() {
    with_open(Panel::stands);
}

fn time_passes() {
    with_open(Panel::time_passes);
}

fn touched(name: &Name, touch: Touch) {
    let mut pressed = None;
    with_open(|panel| {
        if let Some(placed) = panel.placed.get(name) {
            match touch {
                Touch::Over { is_inside } if placed.look.borrow().touched.is_over != is_inside => {
                    placed.changes(|look| look.touched.is_over = is_inside);
                }
                Touch::Held { is_inside } if placed.look.borrow().touched.is_held != is_inside => {
                    placed.changes(|look| look.touched.is_held = is_inside);
                }
                Touch::Over { .. } | Touch::Held { .. } => {}
                Touch::Pressed => pressed.clone_from(&placed.look.borrow().part.press),
            }
        }
    });
    if let Some(press) = pressed {
        presses(press);
    }
}

fn presses(press: Press) {
    let mut asks = None;
    with_open(|panel| asks = panel.presses(press));
    if let Some((tell, ask)) = asks {
        if ask != Ask::ReadAgain {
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

struct Panel {
    mtm: MainThreadMarker,
    window: Retained<KeyPanel>,
    ground: Vec<Retained<NSView>>,
    rows: Scrolls,
    unfolded: BTreeMap<Group, Scrolls>,
    foot: Retained<PartView>,
    placed: BTreeMap<Name, Placed>,
    shown: Shown,
    layout: Layout,
    moves: Option<Moves>,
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
    fn new(mtm: MainThreadMarker, shown: Shown, language: Language, host: Host) -> Self {
        let screen = screen_of(host.item, mtm);
        let room = screen.size.height - FREE_HEIGHT;
        let layout = lay_out(&shown, language, &[], room);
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
        let foot = PartView::new(mtm, NSRect::ZERO, |_| {}, |_| {});
        whole.addSubview(&rows.view);
        whole.addSubview(&foot);
        window.setContentView(Some(&whole));

        let mut panel = Self {
            mtm,
            window,
            ground,
            rows,
            unfolded: BTreeMap::new(),
            foot,
            placed: BTreeMap::new(),
            shown,
            layout,
            moves: None,
            open_groups: vec![],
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

    fn follows(&mut self, shown: Shown) {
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
            if let Name::Session { agent, .. } = &part.name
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
        self.is_laid_out_anew();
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
                Some(&self.rows.view),
            );
            self.ground.push(view);
        }
        let palette = Palette::of(self.wishes);
        for placed in self.placed.values() {
            placed.changes(|look| look.palette = palette);
        }
    }

    fn is_laid_out_anew(&mut self) {
        let next = lay_out(&self.shown, self.language, &self.open_groups, self.room);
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
    }

    fn stands_between(&mut self, from: &Layout, to: &Layout, share: f64) {
        let height = motion::mix(from.height, to.height, share);
        self.has_height(height);
        let groups: Vec<Group> = [Group::Works, Group::Idle]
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
            let was = before.get(name).or_else(|| before.get(&name.as_it_was()?));
            let was = was.map(|(_, part)| part.frame);
            let placed = self.has(name, *slot, part);
            placed.becomes(part);
            placed.view.setFrame(motion::between(
                was.unwrap_or(part.frame),
                part.frame,
                share,
            ));
            placed.view.setAlphaValue(if was.is_some() {
                1.0
            } else {
                match slot {
                    // The area they stand in opens over them, so nothing lies under them.
                    Slot::Under(_) => share,
                    Slot::Rows | Slot::Foot => motion::arrived(share),
                }
            });
        }
        for (name, (slot, part)) in &before {
            if !after.contains_key(name) && share < 1.0 {
                let placed = self.has(name, *slot, part);
                let stands_there = |it: Name| after.contains_key(&it);
                if name.as_it_was().is_some_and(stands_there) {
                    // Its words stand in the other already; two on one line would be read as neither.
                    placed.becomes(&Part {
                        compass: None,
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
        self.is_focused();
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
        };
        self.placed.entry(name.clone()).or_insert_with(|| {
            let placed = Placed::new(mtm, part.clone(), palette, touched);
            holds.addSubview(&placed.view);
            placed
        })
    }

    fn is_focused(&self) {
        for (name, placed) in &self.placed {
            let is_focused = self.focus.as_ref() == Some(name);
            if placed.look.borrow().touched.is_focused != is_focused {
                placed.changes(|look| look.touched.is_focused = is_focused);
            }
        }
    }

    fn hears(&mut self, key: Key) -> Option<Press> {
        let stops = self.layout.stops();
        let at = stops
            .iter()
            .position(|part| Some(&part.name) == self.focus.as_ref());
        let next = match (key, at) {
            (Key::Next | Key::Previous, None) => Some(0),
            // One past the last is no stop, so nothing moves.
            (Key::Next, Some(at)) => Some(at + 1),
            (Key::Previous, Some(at)) => Some(at.saturating_sub(1)),
            (Key::Press, Some(at)) => return stops.get(at)?.press.clone(),
            (Key::Unfold | Key::Fold, Some(at)) => {
                let part = stops.get(at)?;
                if let Name::Unfolded(group, _) = &part.name {
                    let line = Name::Group(*group);
                    stops
                        .iter()
                        .position(|part| key == Key::Fold && part.name == line)
                } else if part.unfolds == Some(key == Key::Fold) {
                    return part.press.clone();
                } else {
                    None
                }
            }
            (Key::Press | Key::Unfold | Key::Fold, None) | (Key::Escape, _) => None,
        };
        let name = stops.get(next?)?.name.clone();
        if let Some(placed) = self.placed.get(&name) {
            placed.view.scrollRectToVisible(placed.view.bounds());
        }
        self.focus = Some(name);
        self.is_focused();
        None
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
            Press::ReadAgain if self.asked_to_read_at.is_some() => return None,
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
                Ask::Session(session.lives.clone()?)
            }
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
    let every = rows.chain(under).chain(foot);
    every
        .map(|(slot, part)| (part.name.clone(), (slot, part)))
        .collect()
}

fn lay_out(shown: &Shown, language: Language, unfolded: &[Group], room: f64) -> Layout {
    let clock = Clock::now(language);
    layout::layout(
        shown,
        &Setting {
            language,
            now: clock.now,
            clock: &|at| clock.write(at),
            width: &drawing::width,
            unfolded,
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
