//! Moru at the head of the panel: what he does there, and which cell of his drawings shows at a moment.
//! He takes a pose once and then holds it, so a panel that stands open costs nothing for him.

use std::collections::BTreeMap;
use std::time::Duration;

/// How long each cell shows, the same times as on the page.
const TIMES: &str = include_str!("../../../../../src/features/moru/model/figure-clips.json");

/// Of a cell of a sheet, in units of the drawing. Nothing stands in its topmost rows.
pub(super) const WIDE: f64 = 64.0;
pub(super) const HIGH: f64 = 56.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Pose {
    /// Somebody waits for the person.
    Calls,
    Failed,
    /// Nothing is known, or there is nothing to say of it.
    Stands,
    /// An agent is at work.
    Works,
    /// Atlas did something by itself.
    Tells,
    Dozes,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Clip {
    Blink,
    HeadsUp,
    CutOff,
    DeskType,
    ReplyReady,
    NodOff,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Cell {
    pub(super) clip: Clip,
    pub(super) at: u8,
}

impl Clip {
    const fn name(self) -> &'static str {
        match self {
            Self::Blink => "blink",
            Self::HeadsUp => "heads-up",
            Self::CutOff => "cut-off",
            Self::DeskType => "desk-type",
            Self::ReplyReady => "reply-ready",
            Self::NodOff => "nod-off",
        }
    }

    /// Its cells side by side, each 64 by 64.
    pub(super) const fn sheet(self) -> &'static [u8] {
        match self {
            Self::Blink => include_bytes!("../../../../../public/brand/moru-figure/blink-64.png"),
            Self::HeadsUp => {
                include_bytes!("../../../../../public/brand/moru-figure/heads-up-64.png")
            }
            Self::CutOff => {
                include_bytes!("../../../../../public/brand/moru-figure/cut-off-64.png")
            }
            Self::DeskType => {
                include_bytes!("../../../../../public/brand/moru-figure/desk-type-64.png")
            }
            Self::ReplyReady => {
                include_bytes!("../../../../../public/brand/moru-figure/reply-ready-64.png")
            }
            Self::NodOff => {
                include_bytes!("../../../../../public/brand/moru-figure/nod-off-64.png")
            }
        }
    }
}

impl Pose {
    /// The last of the cells he goes through once, from the second on, and the one he then holds.
    const fn moves(self) -> (Clip, u8, u8) {
        match self {
            Self::Calls => (Clip::HeadsUp, 19, 3),
            Self::Failed => (Clip::CutOff, 13, 14),
            Self::Stands => (Clip::Blink, 0, 0),
            Self::Works => (Clip::DeskType, 23, 10),
            Self::Tells => (Clip::ReplyReady, 15, 16),
            Self::Dozes => (Clip::NodOff, 15, 16),
        }
    }

    pub(super) const fn held(self) -> Cell {
        let (clip, _, at) = self.moves();
        Cell { clip, at }
    }

    /// The cell that shows this long after he began, or `None` once he holds the last.
    pub(super) fn moving(self, times: &Times, began_ago: Duration) -> Option<Cell> {
        let (clip, last, _) = self.moves();
        let times = times.0.get(clip.name())?;
        let mut ends = Duration::ZERO;
        for at in 1..=last {
            ends += Duration::from_millis(*times.get(usize::from(at))?);
            if began_ago < ends {
                return Some(Cell { clip, at });
            }
        }
        None
    }
}

/// Without them he holds each pose at once.
pub(super) struct Times(BTreeMap<String, Vec<u64>>);

impl Times {
    pub(super) fn read() -> Self {
        Self(serde_json::from_str(TIMES).unwrap_or_default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn he_takes_each_pose_within_four_seconds_and_then_holds_it() {
        let times = Times::read();
        for pose in [
            Pose::Calls,
            Pose::Failed,
            Pose::Works,
            Pose::Tells,
            Pose::Dozes,
        ] {
            let (clip, _, held) = pose.moves();
            let cells = times.0[clip.name()].len();
            assert!(usize::from(held) < cells, "{pose:?}");
            assert_eq!(
                pose.moving(&times, Duration::ZERO),
                Some(Cell { clip, at: 1 })
            );
            assert_eq!(pose.moving(&times, Duration::from_secs(4)), None);
        }
        assert_eq!(Pose::Stands.moving(&times, Duration::ZERO), None);
    }
}
