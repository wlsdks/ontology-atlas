//! The views of the panel: one for each part, and those that hold and scroll them.

use std::cell::RefCell;
use std::rc::Rc;

use objc2::rc::Retained;
use objc2_app_kit::{NSScrollView, NSScrollerStyle};
use objc2_foundation::{MainThreadMarker, NSRect, NSSize, NSString};

use super::drawing::{self, Palette, Touched};
use super::layout::{Name, Part, Press};
use super::moru::Cell;
use crate::app_shell::system_calls::macos::panel::{PartView, ReadAs, Touch};

/// What a view draws and why, shared with the closures the view holds.
pub(super) struct Look {
    pub(super) part: Part,
    pub(super) touched: Touched,
    pub(super) palette: Palette,
    /// While Moru moves in it.
    pub(super) cell: Option<Cell>,
}

pub(super) struct Placed {
    pub(super) view: Retained<PartView>,
    pub(super) look: Rc<RefCell<Look>>,
}

impl Placed {
    pub(super) fn new(
        mtm: MainThreadMarker,
        part: Part,
        palette: Palette,
        feels: fn(&Name, Touch),
    ) -> Self {
        let name = part.name.clone();
        let frame = part.frame;
        let look = Rc::new(RefCell::new(Look {
            part,
            touched: Touched::default(),
            palette,
            cell: None,
        }));
        let drawn = Rc::clone(&look);
        let view = PartView::new(
            mtm,
            frame,
            move |_| {
                let look = drawn.borrow();
                drawing::draw(&look.part, look.touched, &look.palette, look.cell);
            },
            move |touch| feels(&name, touch),
        );
        let placed = Self { view, look };
        placed.is_told();
        placed
    }

    pub(super) fn changes(&self, change: impl FnOnce(&mut Look)) {
        change(&mut self.look.borrow_mut());
        self.view.setNeedsDisplay(true);
    }

    /// Takes the words of a part, not yet its place.
    pub(super) fn becomes(&self, part: &Part) {
        if self.look.borrow().part != *part {
            self.changes(|look| look.part = part.clone());
            self.is_told();
        }
    }

    fn is_told(&self) {
        let look = self.look.borrow();
        let part = &look.part;
        self.view.takes_in(part.takes());
        let read_as = match (&part.press, part.unfolds) {
            _ if matches!(part.name, Name::Card(_)) => ReadAs::Group,
            (Some(_), Some(is_unfolded)) => ReadAs::Disclosure { is_unfolded },
            (Some(_), None) => ReadAs::Button,
            (None, _) if part.is_held => ReadAs::Button,
            (None, _) => ReadAs::Text,
        };
        if part.name == Name::Hairline || (part.spoken.is_empty() && is_of_card(&part.name)) {
            return;
        }
        self.view
            .is_read(read_as, &part.spoken, part.help.as_deref());
        if matches!(part.name, Name::Card(_)) || matches!(part.press, Some(Press::Answer { .. })) {
            return;
        }
        let is_cut = part.texts.iter().any(|text| text.words.contains('…'));
        let tip = if is_cut {
            Some(&part.spoken)
        } else {
            part.help.as_ref()
        };
        self.view
            .setToolTip(tip.map(|tip| NSString::from_str(tip)).as_deref());
    }
}

const fn is_of_card(name: &Name) -> bool {
    matches!(name, Name::Of(..))
}

/// A view that scrolls, and what it holds.
pub(super) struct Scrolls {
    pub(super) view: Retained<NSScrollView>,
    pub(super) holds: Retained<PartView>,
}

impl Scrolls {
    pub(super) fn new(mtm: MainThreadMarker) -> Self {
        let view = NSScrollView::new(mtm);
        view.setDrawsBackground(false);
        view.setScrollerStyle(NSScrollerStyle::Overlay);
        view.setAutohidesScrollers(true);
        let holds = PartView::new(mtm, NSRect::ZERO, |_| {}, |_| {});
        view.setDocumentView(Some(&holds));
        Self { view, holds }
    }

    pub(super) fn stands(&self, frame: NSRect, content: f64) {
        self.view.setFrame(frame);
        self.view
            .setHasVerticalScroller(content > frame.size.height + 0.5);
        self.holds
            .setFrameSize(NSSize::new(frame.size.width, content));
    }
}
