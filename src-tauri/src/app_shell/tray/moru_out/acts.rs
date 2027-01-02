//! What Moru does on the screen, as a list of acts, each a run of cells and a way across the screen. The
//! moment alone says which cell shows and where, so nothing is kept between two frames.

use std::collections::BTreeMap;
use std::time::Duration;

use super::FLOOR_OVER_DOCK;
use crate::app_shell::occasions::News;
use crate::app_shell::outside_window::sessions::Wish;

/// How long each cell shows, from the brand catalogue.
const TIMES: &str = include_str!("clip-times.json");

/// A cell of a sheet, in points. He stands on its floor and in its middle.
pub(super) const CELL: f64 = 128.0;
const FALLS_MS: u64 = 620;
const RISES_MS: u64 = 560;
const POINTS_A_SECOND: f64 = 210.0;
/// In the study he looked slow with the times he has inside Atlas.
const RUNS_FASTER: f64 = 1.5;
/// Of the way down or up, that in which he grows out of the item or shrinks into it.
const AT_THE_DOOR: f64 = 0.25;
const SMALLEST: f64 = 0.3;
/// To each side under the umbrella, whose lean in the drawings goes with it.
const SWINGS: f64 = 22.0;
/// How much higher than on a straight way he is in the middle of a leap.
const LEAP: f64 = 34.0;

/// How a sheet is cut into cells, in points, and where he is in each.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Cut {
    pub(super) wide: f64,
    pub(super) high: f64,
    /// Of the cell itself, below its top. What he stands on is there in each clip of one size.
    pub(super) floor: f64,
    pub(super) middle: f64,
    pub(super) feet: f64,
}

const ALONE: Cut = Cut {
    wide: CELL,
    high: CELL,
    floor: 100.0,
    middle: 64.0,
    feet: 100.0,
};
/// With room round him for what he comes out of. His shadow is drawn in it.
const AS_HE_COMES: Cut = Cut {
    wide: 224.0,
    high: 176.0,
    floor: 148.0,
    middle: 112.0,
    feet: 148.0,
};

macro_rules! clips {
    ($(in $folder:literal { $($clip:ident $name:literal),* $(,)? })*) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub(super) enum Clip { $($($clip),*),* }

        impl Clip {
            #[cfg(test)]
            const ALL: &[Self] = &[$($(Self::$clip),*),*];

            const fn name(self) -> &'static str {
                match self { $($(Self::$clip => $name),*),* }
            }

            /// Its cells side by side, each as [`Self::cut`] says.
            pub(super) const fn sheet(self) -> &'static [u8] {
                match self {
                    $($(Self::$clip => include_bytes!(concat!(
                        "../../../../../assets/brand/moru/", $folder, "/moru-", $name, ".png"
                    ))),*),*
                }
            }
        }
    };
}

clips! {
    in "sprites/128/authored" {
        PickedUp "picked-up",
        Knock "knock",
        Angry "angry",
        LookAtMe "look-at-me",
        Giggle "giggle",
        Twirl "twirl",
        BallBounce "ball-bounce",
        Serenade "serenade",
        FishMagic "fish-magic",
        BigSneeze "big-sneeze",
        HidePeek "hide-peek",
        Plead "plead",
        Sulk "sulk",
        Tearful "tearful",
        Proud "proud",
        Thanks "thanks",
        AskLeave "ask-leave",
        Puzzled "puzzled",
        WeighedDown "weighed-down",
        Overheated "overheated",
        Racing "racing",
        BoxedIn "boxed-in",
        Clash "clash",
        LowBattery "low-battery",
        Recharged "recharged",
        GearStuck "gear-stuck",
        MapInspect "map-inspect",
        Letter "letter",
        Parcel "parcel",
        Sweep "sweep",
        Startled "startled",
        SirenRun "siren-run",
        HandFan "hand-fan",
        IceCube "ice-cube",
        NodOff "nod-off",
        HopOut "hop-out",
        Galumph "galumph-left",
        MergeCheer "merge-cheer",
        Dance "dance",
        FlipperGroove "flipper-groove",
        Somersault "somersault",
    }
    in "entrances" {
        Rolls "rolls",
        Tears "tears",
        Knocks "knocks",
        Peeks "peeks",
        Floats "floats",
        Unboxes "box",
    }
}

impl Clip {
    pub(super) const fn cut(self) -> Cut {
        match self {
            Self::Rolls
            | Self::Tears
            | Self::Knocks
            | Self::Peeks
            | Self::Floats
            | Self::Unboxes => AS_HE_COMES,
            Self::Galumph => Cut {
                middle: 73.0,
                ..ALONE
            },
            Self::Somersault => Cut {
                feet: 106.0,
                ..ALONE
            },
            _ => ALONE,
        }
    }
}

/// To be looked at he does one of these, another each time. The cells leave out the still pose at both ends.
const TRICKS: [(Clip, u8, u8); 10] = [
    (Clip::LookAtMe, 1, 19),
    (Clip::BallBounce, 1, 30),
    (Clip::HidePeek, 1, 22),
    (Clip::Twirl, 1, 30),
    (Clip::FishMagic, 1, 22),
    (Clip::BigSneeze, 1, 22),
    (Clip::Serenade, 1, 22),
    (Clip::Giggle, 1, 22),
    (Clip::Dance, 1, 22),
    (Clip::FlipperGroove, 1, 30),
];
const DOZES: (Clip, u8, u8) = (Clip::NodOff, 1, 30);
/// So often he shows what it is before he raps on the glass or pleads.
const SHOWS_BEFORE_A_FIDGET: usize = 3;
const CROSS_FIDGETS: [(Clip, u8, u8); 3] = [
    (Clip::Sulk, 12, 16),
    (Clip::Sulk, 4, 10),
    (Clip::Angry, 13, 28),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Feeling {
    Calls(Wish),
    Sulks,
    Cries,
    IsProud,
    Shows(Scene),
}

impl Feeling {
    /// He has a wish, or something good to tell.
    pub(super) const fn is_glad(self) -> bool {
        match self {
            Self::Calls(_) | Self::Sulks | Self::IsProud => true,
            Self::Cries => false,
            Self::Shows(Scene { clip, .. }) => {
                matches!(
                    clip,
                    Clip::Recharged | Clip::Letter | Clip::Parcel | Clip::Sweep
                )
            }
        }
    }

    /// How high over the floor the tip of his card clears what he has on his head.
    pub(super) const fn card_over(self) -> f64 {
        match self {
            Self::Shows(Scene {
                clip: Clip::WeighedDown | Clip::Clash | Clip::IceCube,
                ..
            }) => 98.0,
            _ => 93.0,
        }
    }

    /// The cell he stays in once he has shown it.
    const fn holds(self) -> (Clip, u8) {
        match self {
            Self::Calls(wish) => {
                let Scene { clip, last, .. } = asks(wish);
                (clip, last)
            }
            Self::Shows(Scene { clip, last, .. }) => (clip, last),
            Self::Sulks => (Clip::Sulk, 12),
            Self::Cries => (Clip::Tearful, 16),
            Self::IsProud => (Clip::Proud, 13),
        }
    }
}

const ASLEEP: (Clip, u8) = (Clip::NodOff, 12);

/// From this cell of a scene on he holds what it is about.
const HAS_IT_BY: u8 = 4;

/// Up and down with the siren on, this far to each side and this many times.
const PATROLS: f64 = 130.0;
const PATROL_TURNS: f64 = 2.0;
const PATROL_LASTS: Duration = Duration::from_millis(3_360);

/// The last cell of an act before the still pose, in which nearly all of them meet.
const MEETS: u8 = 22;
/// Whatever he holds is away in this time when he has something else to do.
const PUTS_AWAY: Duration = Duration::from_millis(330);

/// What sends him back, and so how he takes his leave.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Parting {
    /// The person goes to what he wished for or is glad of.
    Cheered,
    /// Whoever waited has its answer.
    Answered,
    /// He is not wanted any more, and does not linger.
    Dismissed,
}

/// An act that shows what is the matter: its last cell, which he holds, and where it goes on from a second time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Scene {
    clip: Clip,
    again: u8,
    last: u8,
}

const fn scene(clip: Clip, again: u8, last: u8) -> Scene {
    Scene { clip, again, last }
}

const fn asks(wish: Wish) -> Scene {
    match wish {
        Wish::Leave => scene(Clip::AskLeave, 7, 16),
        Wish::Answer => scene(Clip::Puzzled, 4, 12),
    }
}

impl Scene {
    pub(super) const fn of(news: &News) -> Self {
        match news {
            News::MemoryRunsOut => scene(Clip::WeighedDown, 13, 16),
            News::Overheats => scene(Clip::IceCube, 6, 17),
            News::FansRace => scene(Clip::HandFan, 6, 17),
            News::ProcessorFull => scene(Clip::Racing, 16, 17),
            News::DiskRunsOut { .. } => scene(Clip::BoxedIn, 13, 16),
            News::MergeStopped { .. } => scene(Clip::Clash, 4, 16),
            News::PlanRunsOut { .. } => scene(Clip::LowBattery, 12, 16),
            News::PlanStartsAnew { .. } => scene(Clip::Recharged, 14, 18),
            News::RunFailed { .. } => scene(Clip::GearStuck, 13, 16),
            News::ToCheck { .. } => scene(Clip::MapInspect, 13, 16),
            News::ToRead { .. } => scene(Clip::Letter, 7, 12),
            News::UpdateInstalled { .. } => scene(Clip::Parcel, 10, 16),
            News::Cleared { .. } => scene(Clip::Sweep, 3, 18),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Way {
    /// At the place where he stays, and where he is told from.
    Stays,
    /// Below the item, where he came down.
    Lands,
    Falls,
    /// From the item so much of the way over and down to where he stays.
    Drops {
        over: f64,
        down: f64,
    },
    /// The rest of that way, slower and to and fro.
    Sways {
        over: f64,
        down: f64,
    },
    /// Behind the Dock as far as it hides him, and not at the height of his floor.
    LooksOver,
    /// Where he stays, which he is still coming out to.
    ComesOut,
    Runs,
    /// From where he stays to the one side and the other, and back there.
    Patrols,
    /// Back from so far to the right of where he stays.
    Returns(f64),
    Rises,
    /// On something, this far to the right of where he stays and over the floor.
    Perches((f64, f64)),
    /// From one such place to another, the floor among them.
    Leaps((f64, f64), (f64, f64)),
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Act {
    pub(super) clip: Clip,
    first: u8,
    last: u8,
    way: Way,
    pub(super) lasts: Duration,
    faster: f64,
}

impl Act {
    fn faster(self, by: f64) -> Self {
        Self {
            lasts: self.lasts.div_f64(by),
            faster: self.faster * by,
            ..self
        }
    }
}

/// Points from the top left corner of the screen.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Places {
    /// The middle of the item in the menu bar.
    pub(super) door: (f64, f64),
    /// Where he comes down, at the height of the floor.
    pub(super) lands: f64,
    pub(super) stays: f64,
    pub(super) floor: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Shot {
    pub(super) clip: Clip,
    pub(super) cell: u8,
    /// Of his middle, and of the floor of his cell.
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) size: f64,
    /// Drawn the other way round, as he goes left in an act that looks to the right.
    pub(super) is_turned: bool,
    /// Nothing moves him from one frame to the next but his own cells.
    pub(super) stands: bool,
}

pub(super) struct Times(BTreeMap<String, Vec<u64>>);

impl Times {
    pub(super) fn read() -> Self {
        Self(serde_json::from_str(TIMES).unwrap_or_default())
    }

    /// An empty list where the file does not name it.
    fn of(&self, clip: Clip, first: u8, last: u8) -> &[u64] {
        let all = self.0.get(clip.name()).map_or(&[][..], Vec::as_slice);
        all.get(first.into()..=last.into()).unwrap_or(&[])
    }

    pub(super) fn act(&self, clip: Clip, cells: (u8, u8), way: Way) -> Act {
        let (first, last) = cells;
        let lasts = self.of(clip, first, last).iter().sum();
        Act {
            clip,
            first,
            last,
            way,
            lasts: Duration::from_millis(lasts),
            faster: 1.0,
        }
    }

    fn stays(&self, clip: Clip, first: u8, last: u8) -> Act {
        self.act(clip, (first, last), Way::Stays)
    }

    fn puts_away(&self, (clip, holds): (Clip, u8)) -> Act {
        let act = self.stays(clip, holds + 1, MEETS);
        act.faster(act.lasts.div_duration_f64(PUTS_AWAY).max(1.0))
    }

    pub(super) fn cell(&self, act: &Act, since: Duration) -> u8 {
        let times = self.of(act.clip, act.first, act.last);
        let whole: u64 = times.iter().sum();
        if whole == 0 {
            return act.first;
        }
        let mut left = Duration::from_millis(whole).as_millis();
        left = since.mul_f64(act.faster).as_millis() % left;
        let mut cell = act.first;
        for time in times {
            let time = u128::from(*time);
            if left < time {
                break;
            }
            left -= time;
            cell += 1;
        }
        cell.min(act.last)
    }
}

/// A list of acts one after another, and the cell he holds once they are over.
pub(super) struct Story {
    pub(super) acts: Vec<Act>,
    pub(super) holds: Option<(Clip, u8)>,
}

/// How he gets to where he stays.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Entrance {
    /// The calm one, for what is no joy and for the night.
    Runs,
    /// Head over flippers, and there in two thirds of the time.
    Rolls,
    /// Out of a tear in the air.
    Tears,
    /// Through a door, on which he raps first.
    Knocks,
    /// From behind the Dock.
    Peeks,
    /// Under an umbrella, which opens halfway down.
    Floats,
    /// In a parcel.
    Unboxes,
}

/// Where the umbrella opens, of the way over and down.
const HALFWAY: (f64, f64) = (0.9, 0.55);

/// Another each time. A tear would wear off soon, so it comes once.
const ENTRANCES: [Entrance; 9] = [
    Entrance::Rolls,
    Entrance::Knocks,
    Entrance::Floats,
    Entrance::Peeks,
    Entrance::Unboxes,
    Entrance::Tears,
    Entrance::Knocks,
    Entrance::Floats,
    Entrance::Peeks,
];

/// Down from the item and over to where he stays, or out of something that opens there.
pub(super) fn comes(times: &Times, places: &Places, entrance: Entrance) -> Vec<Act> {
    let falls = Act {
        lasts: Duration::from_millis(FALLS_MS),
        ..times.act(Clip::PickedUp, (6, 11), Way::Falls)
    };
    let comes_out = |clip, first, last| {
        vec![
            times.act(clip, (first, last - 1), Way::ComesOut),
            times.stays(clip, last, last),
        ]
    };
    let drops = |clip, last, (over, down)| times.act(clip, (0, last), Way::Drops { over, down });
    match entrance {
        Entrance::Tears => return comes_out(Clip::Tears, 0, 28),
        Entrance::Knocks => return comes_out(Clip::Knocks, 0, 25),
        Entrance::Peeks => {
            let looks = times.act(Clip::Peeks, (0, 15), Way::LooksOver);
            return [vec![looks], comes_out(Clip::Peeks, 16, 25)].concat();
        }
        Entrance::Floats => {
            let (over, down) = HALFWAY;
            let sways = times.act(Clip::Floats, (6, 20), Way::Sways { over, down });
            let falls = drops(Clip::Floats, 5, HALFWAY);
            return [vec![falls, sways], comes_out(Clip::Floats, 21, 25)].concat();
        }
        Entrance::Unboxes => {
            let falls = drops(Clip::Unboxes, 2, (1.0, 1.0));
            return [vec![falls], comes_out(Clip::Unboxes, 3, 25)].concat();
        }
        Entrance::Runs | Entrance::Rolls => {}
    }
    let far = places.lands - places.stays;
    if far > 0.0 && entrance == Entrance::Rolls {
        return vec![
            falls,
            times.act(Clip::PickedUp, (18, 19), Way::Lands),
            times.act(Clip::Somersault, (3, 3), Way::Lands),
            times.act(Clip::Rolls, (0, 15), Way::Runs),
            times.stays(Clip::Somersault, 20, MEETS),
        ];
    }
    let mut acts = vec![falls, times.act(Clip::PickedUp, (18, 22), Way::Lands)];
    if far > 0.0 {
        acts.push(times.act(Clip::Galumph, (1, 5), Way::Lands));
        acts.push(Act {
            lasts: Duration::from_secs_f64(far / POINTS_A_SECOND),
            faster: RUNS_FASTER,
            ..times.act(Clip::Galumph, (6, 17), Way::Runs)
        });
        acts.push(times.stays(Clip::Galumph, 18, MEETS));
    }
    acts
}

impl Story {
    /// `is_out`: he stands there already, for something else. `turn`: how often he came before, and `None`
    /// at night, when he is too sleepy for a trick.
    pub(super) fn of(
        feeling: Feeling,
        times: &Times,
        places: &Places,
        is_out: bool,
        turn: Option<usize>,
    ) -> Self {
        let entrance = turn
            .filter(|_| feeling.is_glad())
            .and_then(|turn| ENTRANCES.get(turn % ENTRANCES.len()))
            .copied()
            .unwrap_or(Entrance::Runs);
        let mut acts = if is_out {
            vec![]
        } else {
            comes(times, places, entrance)
        };
        let stays = |clip, first, last| times.stays(clip, first, last);
        let (clip, first, last) = turn
            .and_then(|turn| TRICKS.get(turn % TRICKS.len()))
            .copied()
            .unwrap_or(DOZES);
        let trick = stays(clip, first, last);
        let holds = feeling.holds();
        match feeling {
            Feeling::Calls(wish) => {
                let Scene { clip, last, .. } = asks(wish);
                acts.push(stays(clip, 1, last));
                acts.push(stays(clip, last + 1, MEETS));
                acts.push(trick);
                acts.push(stays(clip, 1, last));
            }
            Feeling::Shows(Scene { clip, again, last }) => {
                match clip {
                    Clip::Racing => {
                        acts.push(stays(Clip::Startled, 1, MEETS));
                        acts.push(stays(Clip::SirenRun, 1, 2));
                        acts.push(Act {
                            lasts: PATROL_LASTS,
                            ..times.act(Clip::SirenRun, (3, 14), Way::Patrols)
                        });
                        acts.push(stays(Clip::SirenRun, 15, MEETS));
                    }
                    Clip::IceCube => acts.push(stays(Clip::Overheated, 1, MEETS)),
                    _ => {}
                }
                acts.push(stays(clip, 1, last));
                acts.push(stays(clip, again, last));
            }
            Feeling::Sulks => {
                acts.push(stays(Clip::Angry, 1, 28));
                acts.push(stays(Clip::Sulk, 2, 17));
            }
            Feeling::Cries => {
                acts.push(stays(Clip::Tearful, 2, 13));
                acts.push(stays(Clip::Tearful, 5, 16));
            }
            Feeling::IsProud => {
                acts.push(stays(Clip::Proud, 1, MEETS));
                acts.push(trick);
                acts.push(stays(Clip::Proud, 1, 15));
            }
        }
        Self {
            acts,
            holds: Some(holds),
        }
    }

    /// Nobody is there to be told.
    pub(super) const fn sleeps() -> Self {
        Self {
            acts: vec![],
            holds: Some(ASLEEP),
        }
    }

    /// The person is back: they just catch him asleep, and then he tells them.
    pub(super) fn wakes(times: &Times, feeling: Feeling) -> Self {
        let (clip, holds) = feeling.holds();
        let last = match feeling {
            Feeling::Sulks => 17,
            Feeling::IsProud => 15,
            Feeling::Calls(_) | Feeling::Cries | Feeling::Shows(_) => holds,
        };
        Self {
            acts: vec![
                times.stays(Clip::NodOff, ASLEEP.1, 14),
                times.stays(Clip::Startled, 1, MEETS),
                times.stays(clip, 1, last),
            ],
            holds: Some((clip, holds)),
        }
    }

    /// A small thing while he stands, after which he holds what he held.
    pub(super) fn fidgets(times: &Times, wish: Wish, is_cross: bool, turn: usize) -> Self {
        if is_cross {
            let fidget = CROSS_FIDGETS.get(turn % CROSS_FIDGETS.len());
            return Self {
                acts: fidget
                    .map(|(clip, first, last)| times.stays(*clip, *first, *last))
                    .into_iter()
                    .collect(),
                holds: Some(Feeling::Sulks.holds()),
            };
        }
        let Scene { clip, again, last } = asks(wish);
        let (round, step) = (
            turn / (SHOWS_BEFORE_A_FIDGET + 1),
            turn % (SHOWS_BEFORE_A_FIDGET + 1),
        );
        let acts = if step < SHOWS_BEFORE_A_FIDGET {
            vec![times.stays(clip, again, last)]
        } else {
            let asks_for_it = if round % 2 == 0 {
                Clip::Knock
            } else {
                Clip::Plead
            };
            vec![
                times.stays(clip, last + 1, MEETS),
                times.stays(asks_for_it, 1, MEETS),
                times.stays(clip, 1, last),
            ]
        };
        Self {
            acts,
            holds: Some((clip, last)),
        }
    }

    /// The part of an act that asks for nothing which says it, once more.
    pub(super) fn shows_again(times: &Times, feeling: Feeling) -> Self {
        let (clip, holds) = feeling.holds();
        let again = match feeling {
            Feeling::Shows(Scene { again, .. }) => again,
            Feeling::Calls(wish) => asks(wish).again,
            Feeling::Cries | Feeling::IsProud | Feeling::Sulks => 8,
        };
        Self {
            acts: vec![times.stays(clip, again, holds)],
            holds: Some((clip, holds)),
        }
    }

    /// The quick end of what he does `since` it began, back at his place with nothing in his flippers.
    pub(super) fn breaks_off(&self, times: &Times, places: &Places, since: Duration) -> Vec<Act> {
        let Some(shot) = self.at(times, places, since) else {
            return vec![];
        };
        let scene = self.holds.filter(|(clip, _)| *clip == shot.clip);
        let (first, last) = match scene {
            _ if self.is_over(since) && self.holds == Some(ASLEEP) => return vec![],
            Some(_) if shot.cell < HAS_IT_BY => return vec![],
            Some((_, holds)) => (holds.max(shot.cell) + 1, MEETS),
            None => (shot.cell + 1, self.last_of(since).unwrap_or(MEETS)),
        };
        let end = times.act(
            shot.clip,
            (first.min(last), last),
            Way::Returns(shot.x - places.stays),
        );
        vec![end.faster(end.lasts.div_duration_f64(PUTS_AWAY).max(1.0))]
    }

    fn last_of(&self, since: Duration) -> Option<u8> {
        let mut ends = Duration::ZERO;
        let mut acts = self.acts.iter();
        acts.find(|act| {
            ends += act.lasts;
            since < ends
        })
        .map(|act| act.last)
    }

    /// He is stroked: he laughs, and then holds what he held.
    pub(super) fn is_stroked(&self, times: &Times) -> Self {
        let laughs = times.stays(Clip::Giggle, 1, MEETS);
        let acts = match self.holds {
            Some((clip, cell)) => vec![
                times.puts_away((clip, cell)),
                laughs,
                times.stays(clip, 1, cell).faster(2.0),
            ],
            None => vec![laughs],
        };
        Self {
            acts,
            holds: self.holds,
        }
    }

    /// Back into the item. `acts`: what he has to end first.
    pub(super) fn leaves(times: &Times, parting: Parting, mut acts: Vec<Act>) -> Self {
        let sets_off = match parting {
            Parting::Cheered => {
                acts.push(times.stays(Clip::MergeCheer, 5, 17).faster(1.6));
                2
            }
            Parting::Answered => {
                acts.push(times.stays(Clip::Thanks, 8, 12));
                1
            }
            Parting::Dismissed => 1,
        };
        acts.push(times.stays(Clip::HopOut, sets_off, 4));
        acts.push(Act {
            lasts: Duration::from_millis(RISES_MS),
            ..times.act(Clip::HopOut, (5, 8), Way::Rises)
        });
        Self { acts, holds: None }
    }

    /// Without motion he is there at once and holds still.
    pub(super) fn still(self) -> Self {
        Self {
            acts: vec![],
            ..self
        }
    }

    /// When he stands where he stays and has something to say.
    pub(super) fn arrives_after(&self) -> Duration {
        self.acts
            .iter()
            .take_while(|act| act.way != Way::Stays)
            .map(|act| act.lasts)
            .sum()
    }

    pub(super) fn is_over(&self, since: Duration) -> bool {
        since >= self.acts.iter().map(|act| act.lasts).sum::<Duration>()
    }

    /// `None` once he is gone.
    pub(super) fn at(&self, times: &Times, places: &Places, since: Duration) -> Option<Shot> {
        let mut since = since;
        for act in &self.acts {
            if since < act.lasts {
                return Some(shot(act, times.cell(act, since), places, since));
            }
            since -= act.lasts;
        }
        let (clip, cell) = self.holds?;
        Some(Shot {
            clip,
            cell,
            x: places.stays,
            y: places.floor,
            size: 1.0,
            is_turned: false,
            stands: true,
        })
    }
}

fn shot(act: &Act, cell: u8, places: &Places, since: Duration) -> Shot {
    let share = since.div_duration_f64(act.lasts);
    let between = |from: f64, to: f64, share: f64| (to - from).mul_add(share, from);
    let grown = |share: f64| between(SMALLEST, 1.0, (share / AT_THE_DOOR).min(1.0));
    let Places {
        door,
        lands,
        stays,
        floor,
    } = *places;
    let (x, y, size) = match act.way {
        Way::Stays | Way::ComesOut => (stays, floor, 1.0),
        Way::Lands => (lands, floor, 1.0),
        Way::Falls => (
            between(door.0, lands, share),
            between(door.1, floor, share * share),
            grown(share),
        ),
        Way::LooksOver => (stays, floor + FLOOR_OVER_DOCK, 1.0),
        Way::Drops { over, down } => (
            between(door.0, stays, over * share),
            between(door.1, floor, down * share.powf(1.5)),
            grown(share),
        ),
        Way::Sways { over, down } => {
            let swings = (share * std::f64::consts::TAU).sin() * 0.4f64.mul_add(-share, 1.0);
            let from = between(door.0, stays, over);
            (
                SWINGS.mul_add(-swings, between(from, stays, share)),
                between(between(door.1, floor, down), floor, share),
                1.0,
            )
        }
        Way::Runs => (between(lands, stays, sets_off(share)), floor, 1.0),
        Way::Patrols => {
            let there = (share * PATROL_TURNS * std::f64::consts::TAU).sin();
            (PATROLS.mul_add(there, stays), floor, 1.0)
        }
        Way::Perches((right, over)) => (stays + right, floor - over, 1.0),
        Way::Leaps(from, to) => {
            let over = between(from.1, to.1, share) + LEAP * 4.0 * share * (1.0 - share);
            (stays + between(from.0, to.0, share), floor - over, 1.0)
        }
        Way::Returns(from) => (between(stays + from, stays, share), floor, 1.0),
        Way::Rises => (
            between(stays, door.0, sets_off(share)),
            between(door.1, floor, (1.0 - share).powi(2)),
            grown(1.0 - share),
        ),
    };
    // His head may not stand over the menu bar while he comes out of it.
    let y = y.max(CELL.mul_add(size * 0.78, door.1));
    let turns = (share * PATROL_TURNS * std::f64::consts::TAU).cos();
    Shot {
        clip: act.clip,
        cell,
        x,
        y,
        size,
        is_turned: act.way == Way::Patrols && turns < 0.0,
        stands: matches!(act.way, Way::Stays | Way::Lands),
    }
}

/// Slower at both ends.
fn sets_off(share: f64) -> f64 {
    let soft = share * share * 2.0f64.mul_add(-share, 3.0);
    0.35f64.mul_add(soft, 0.65 * share)
}

#[cfg(test)]
pub(super) mod tests {
    use std::path::PathBuf;

    use tower_watch::Whereabouts;

    use super::*;

    const FRAME: Duration = Duration::from_millis(16);
    const FEELINGS: [Feeling; 5] = [
        Feeling::Calls(Wish::Leave),
        Feeling::Calls(Wish::Answer),
        Feeling::Sulks,
        Feeling::Cries,
        Feeling::IsProud,
    ];

    pub(in crate::app_shell::tray::moru_out) fn each_news() -> impl Iterator<Item = News> {
        let name = || String::from("Every night at three, the whole of the shop");
        let whose = || String::from("Claude · my-account-for-work");
        let lives = Whereabouts {
            repository: PathBuf::from("/code/shop"),
            folders: vec![],
            process: 1,
            started_at_ms: 0,
        };
        let news = [
            News::MemoryRunsOut,
            News::Overheats,
            News::FansRace,
            News::DiskRunsOut { free_gigabytes: 24 },
            News::MergeStopped {
                project: name(),
                lives,
            },
            News::PlanRunsOut {
                whose: whose(),
                percent: 100,
            },
            News::RunFailed { name: name() },
            News::ProcessorFull,
            News::ToCheck {
                name: name(),
                count: 1_200,
            },
            News::ToRead {
                name: name(),
                count: 120,
            },
            News::PlanStartsAnew { whose: whose() },
            News::UpdateInstalled {
                version: "2.17.12".into(),
            },
            News::Cleared { gigabytes: 1_200 },
        ];
        news.into_iter()
    }

    const PARTINGS: [Parting; 3] = [Parting::Cheered, Parting::Answered, Parting::Dismissed];

    fn each_feeling() -> impl Iterator<Item = Feeling> {
        let shows = each_news().map(|news| Feeling::Shows(Scene::of(&news)));
        FEELINGS.into_iter().chain(shows)
    }

    fn each_time() -> impl Iterator<Item = (Feeling, Option<usize>)> {
        each_feeling().flat_map(|feeling| {
            let turns = (0..TRICKS.len() * ENTRANCES.len()).map(Some).chain([None]);
            turns.map(move |turn| (feeling, turn))
        })
    }

    const fn places() -> Places {
        Places {
            door: (1300.0, 16.0),
            lands: 1220.0,
            stays: 900.0,
            floor: 990.0,
        }
    }

    fn shots(story: &Story, times: &Times) -> Vec<Shot> {
        let mut shots = vec![];
        let mut since = Duration::ZERO;
        while !story.is_over(since) {
            shots.extend(story.at(times, &places(), since));
            since += FRAME;
        }
        shots
    }

    #[test]
    fn he_never_jumps_from_one_frame_to_the_next() {
        let times = Times::read();
        for (feeling, turn) in each_time() {
            let shots = shots(&Story::of(feeling, &times, &places(), false, turn), &times);
            for pair in shots.windows(2) {
                let (dx, dy) = (pair[1].x - pair[0].x, pair[1].y - pair[0].y);
                assert!(dx.hypot(dy) < 60.0, "{feeling:?} {pair:?}");
            }
            let last = shots.last().expect("he moves");
            assert_eq!((last.x, last.y), (places().stays, places().floor));
        }
    }

    #[test]
    fn no_entrance_keeps_the_card_back_longer_than_the_roll() {
        let times = Times::read();
        let after = |entrance| {
            let acts = comes(&times, &places(), entrance);
            Story { acts, holds: None }.arrives_after()
        };
        for entrance in ENTRANCES {
            assert!(after(entrance) <= after(Entrance::Rolls), "{entrance:?}");
        }
    }

    #[test]
    fn he_tears_nothing_open_for_bad_news_nor_at_night() {
        let times = Times::read();
        let calmly = comes(&times, &places(), Entrance::Runs).len();
        for (feeling, turn) in
            each_time().filter(|(feeling, turn)| !feeling.is_glad() || turn.is_none())
        {
            let story = Story::of(feeling, &times, &places(), false, turn);
            let clips: Vec<Clip> = story.acts.iter().take(calmly).map(|act| act.clip).collect();
            assert!(clips.contains(&Clip::Galumph), "{feeling:?} {clips:?}");
            assert!(!clips.contains(&Clip::Somersault), "{feeling:?} {clips:?}");
        }
    }

    #[test]
    fn whoever_waits_is_shown_to_wait_as_soon_as_the_card_stands() {
        let times = Times::read();
        for wish in [Wish::Leave, Wish::Answer] {
            let story = Story::of(Feeling::Calls(wish), &times, &places(), false, Some(0));
            let said = story.arrives_after() + Duration::from_millis(900);
            let shot = story.at(&times, &places(), said).expect("he stands");
            assert_eq!(shot.clip, asks(wish).clip);
        }
    }

    #[test]
    fn whoever_sends_him_off_is_rid_of_him_in_two_seconds() {
        let times = Times::read();
        for feeling in each_feeling() {
            for parting in PARTINGS {
                for story in leaves_at_any_time(&times, feeling, parting) {
                    assert!(
                        story.is_over(Duration::from_secs(2)),
                        "{feeling:?} {parting:?}"
                    );
                }
            }
        }
    }

    fn leaves_at_any_time(times: &Times, feeling: Feeling, parting: Parting) -> Vec<Story> {
        let story = Story::of(feeling, times, &places(), false, Some(3));
        let moments =
            (0..).map(|tenths| story.arrives_after() + Duration::from_millis(100) * tenths);
        moments
            .take_while(|since| *since < Duration::from_secs(20))
            .map(|since| Story::leaves(times, parting, story.breaks_off(times, &places(), since)))
            .collect()
    }

    #[test]
    fn he_leaves_from_where_he_is_whatever_he_does() {
        let times = Times::read();
        for feeling in each_feeling() {
            let story = Story::of(feeling, &times, &places(), false, Some(3));
            let mut since = story.arrives_after();
            while since < Duration::from_secs(20) {
                let is = story.at(&times, &places(), since).expect("he stands");
                let ends = story.breaks_off(&times, &places(), since);
                let leaves = Story::leaves(&times, Parting::Dismissed, ends);
                let goes = leaves
                    .at(&times, &places(), Duration::ZERO)
                    .expect("he goes");
                assert!((is.x - goes.x).abs() < 1.0, "{feeling:?} {is:?} {goes:?}");
                since += Duration::from_millis(100);
            }
        }
    }

    #[test]
    fn he_goes_back_to_where_he_came_from_and_is_gone() {
        let times = Times::read();
        for parting in PARTINGS {
            let ends = vec![times.puts_away((Clip::AskLeave, 16))];
            let story = Story::leaves(&times, parting, ends);
            let shots = shots(&story, &times);
            let last = shots.last().expect("he moves");
            assert!((last.x - places().door.0).abs() < 15.0 && last.size < 0.45);
            assert_eq!(story.at(&times, &places(), Duration::from_secs(60)), None);
        }
    }

    #[test]
    fn every_cell_an_act_names_is_on_its_sheet() {
        let times = Times::read();
        for clip in Clip::ALL {
            let cells = times.0[clip.name()].len();
            let wide = u32::from_be_bytes(clip.sheet()[16..20].try_into().unwrap());
            let cell = format!("{}", clip.cut().wide).parse::<usize>().unwrap();
            assert_eq!(usize::try_from(wide).unwrap(), cells * cell, "{clip:?}");
        }
        let leaves = each_feeling()
            .flat_map(|feeling| PARTINGS.map(|parting| (feeling, parting)))
            .flat_map(|(feeling, parting)| leaves_at_any_time(&times, feeling, parting));
        let wakes = each_feeling().map(|feeling| Story::wakes(&times, feeling));
        let strokes =
            each_feeling().map(|feeling| Story::wakes(&times, feeling).is_stroked(&times));
        let feels =
            each_time().map(|(feeling, turn)| Story::of(feeling, &times, &places(), false, turn));
        let fidgets = [true, false]
            .into_iter()
            .flat_map(|is_cross| (0..8).map(move |turn| (is_cross, turn)))
            .flat_map(|(is_cross, turn)| {
                [Wish::Leave, Wish::Answer].map(|wish| Story::fidgets(&times, wish, is_cross, turn))
            });
        let of_hands = leaves.chain(wakes).chain(strokes);
        let again = each_feeling().map(|feeling| Story::shows_again(&times, feeling));
        let all: Vec<Story> = of_hands.chain(again).chain(feels).chain(fidgets).collect();
        for act in all.iter().flat_map(|story| &story.acts) {
            let named = usize::from(act.last - act.first) + 1;
            assert_eq!(
                times.of(act.clip, act.first, act.last).len(),
                named,
                "{act:?}"
            );
        }
    }

    #[test]
    fn he_has_said_what_it_is_within_seven_seconds_and_stands_still_within_twenty() {
        let times = Times::read();
        for (feeling, turn) in each_time() {
            let story = Story::of(feeling, &times, &places(), false, turn);
            assert!(
                story.arrives_after() < Duration::from_secs(7),
                "{feeling:?}"
            );
            assert!(story.is_over(Duration::from_secs(25)), "{feeling:?}");
            let still = Story::of(feeling, &times, &places(), false, turn).still();
            assert!(still.is_over(Duration::ZERO));
        }
    }
}
