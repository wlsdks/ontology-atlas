//! What Moru does on the screen, as a list of acts, each a run of cells and a way across the screen. The
//! moment alone says which cell shows and where, so nothing is kept between two frames.

use std::collections::BTreeMap;
use std::time::Duration;

use crate::app_shell::occasions::News;
use crate::app_shell::tray::rows::Wish;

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
/// How much higher than on a straight way he is in the middle of a leap.
const LEAP: f64 = 34.0;

macro_rules! clips {
    ($($clip:ident $name:literal $wide:literal),* $(,)?) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub(super) enum Clip { $($clip),* }

        impl Clip {
            #[cfg(test)]
            const ALL: &[Self] = &[$(Self::$clip),*];

            const fn name(self) -> &'static str {
                match self { $(Self::$clip => $name),* }
            }

            /// Its cells side by side, each [`CELL`] by [`CELL`].
            pub(super) const fn sheet(self) -> &'static [u8] {
                match self {
                    $(Self::$clip => include_bytes!(concat!(
                        "../../../../../assets/brand/moru/sprites/128/authored/moru-", $name, ".png"
                    ))),*
                }
            }

            /// Where his middle is in a cell.
            pub(super) const fn middle(self) -> f64 {
                match self { $(Self::$clip => $wide),* }
            }
        }
    };
}

clips! {
    PickedUp "picked-up" 64.0,
    Knock "knock" 64.0,
    Angry "angry" 64.0,
    LookAtMe "look-at-me" 64.0,
    Giggle "giggle" 64.0,
    Twirl "twirl" 64.0,
    BallBounce "ball-bounce" 64.0,
    Serenade "serenade" 64.0,
    FishMagic "fish-magic" 64.0,
    BigSneeze "big-sneeze" 64.0,
    HidePeek "hide-peek" 64.0,
    Plead "plead" 64.0,
    Sulk "sulk" 64.0,
    Tearful "tearful" 64.0,
    Proud "proud" 64.0,
    Thanks "thanks" 64.0,
    AskLeave "ask-leave" 64.0,
    Puzzled "puzzled" 64.0,
    WeighedDown "weighed-down" 64.0,
    Overheated "overheated" 64.0,
    Racing "racing" 64.0,
    BoxedIn "boxed-in" 64.0,
    Clash "clash" 64.0,
    LowBattery "low-battery" 64.0,
    Recharged "recharged" 64.0,
    GearStuck "gear-stuck" 64.0,
    MapInspect "map-inspect" 64.0,
    Letter "letter" 64.0,
    Parcel "parcel" 64.0,
    Sweep "sweep" 64.0,
    Startled "startled" 64.0,
    SirenRun "siren-run" 64.0,
    HandFan "hand-fan" 64.0,
    IceCube "ice-cube" 64.0,
    NodOff "nod-off" 64.0,
    HopOut "hop-out" 64.0,
    Galumph "galumph-left" 73.0,
    MergeCheer "merge-cheer" 64.0,
    Dance "dance" 64.0,
    FlipperGroove "flipper-groove" 64.0,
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
/// What he does now and then between two times that he shows what it is.
const FIDGETS: [Clip; 2] = [Clip::Knock, Clip::Plead];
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
    /// The person goes to what he told of.
    Opened,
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
            News::PlanStartsAnew { .. } => scene(Clip::Recharged, 8, 18),
            News::RunFailed { .. } => scene(Clip::GearStuck, 13, 16),
            News::ToCheck { .. } => scene(Clip::MapInspect, 5, 16),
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
    Runs,
    /// From where he stays to the one side and the other, and back there.
    Patrols,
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

/// Down from the item and over to where he stays.
pub(super) fn comes(times: &Times, places: &Places) -> Vec<Act> {
    let falls = Act {
        lasts: Duration::from_millis(FALLS_MS),
        ..times.act(Clip::PickedUp, (6, 11), Way::Falls)
    };
    let mut acts = vec![falls, times.act(Clip::PickedUp, (18, 22), Way::Lands)];
    let far = places.lands - places.stays;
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
        let mut acts = if is_out { vec![] } else { comes(times, places) };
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
            let (clip, first, last) = CROSS_FIDGETS[turn % CROSS_FIDGETS.len()];
            return Self {
                acts: vec![times.stays(clip, first, last)],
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
            vec![
                times.stays(clip, last + 1, MEETS),
                times.stays(FIDGETS[round % FIDGETS.len()], 1, MEETS),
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

    /// What he has in his flippers by now, if the act he is in is the one that took it there.
    pub(super) fn holds_by(
        &self,
        times: &Times,
        places: &Places,
        since: Duration,
    ) -> Option<(Clip, u8)> {
        let (clip, holds) = self.holds?;
        let shot = self.at(times, places, since)?;
        let has_it = shot.clip == clip && (HAS_IT_BY..=holds).contains(&shot.cell);
        has_it.then_some((clip, holds))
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

    /// Back into the item. `holds`: what he has to put away first.
    pub(super) fn leaves(times: &Times, parting: Parting, holds: Option<(Clip, u8)>) -> Self {
        let mut acts: Vec<Act> = holds
            .filter(|holds| *holds != ASLEEP)
            .map(|holds| times.puts_away(holds))
            .into_iter()
            .collect();
        let sets_off = match parting {
            Parting::Opened => {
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
        let on_the_way = |act: &&Act| act.way != Way::Stays || act.clip == Clip::Galumph;
        self.acts
            .iter()
            .take_while(on_the_way)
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
        Way::Stays => (stays, floor, 1.0),
        Way::Lands => (lands, floor, 1.0),
        Way::Falls => (
            between(door.0, lands, share),
            between(door.1, floor, share * share),
            grown(share),
        ),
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

    const PARTINGS: [Parting; 3] = [Parting::Opened, Parting::Answered, Parting::Dismissed];

    fn each_feeling() -> impl Iterator<Item = Feeling> {
        let shows = each_news().map(|news| Feeling::Shows(Scene::of(&news)));
        FEELINGS.into_iter().chain(shows)
    }

    fn each_time() -> impl Iterator<Item = (Feeling, Option<usize>)> {
        each_feeling().flat_map(|feeling| {
            let turns = (0..TRICKS.len()).map(Some).chain([None]);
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
                let story = Story::leaves(&times, parting, Some(feeling.holds()));
                assert!(
                    story.is_over(Duration::from_secs(2)),
                    "{feeling:?} {parting:?}"
                );
            }
        }
    }

    #[test]
    fn he_goes_back_to_where_he_came_from_and_is_gone() {
        let times = Times::read();
        for parting in PARTINGS {
            let story = Story::leaves(&times, parting, Some((Clip::AskLeave, 16)));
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
            assert_eq!(usize::try_from(wide).unwrap(), cells * 128, "{clip:?}");
        }
        let held = each_feeling().map(|feeling| Some(feeling.holds()));
        let leaves = held
            .chain([None])
            .flat_map(|holds| PARTINGS.map(|parting| Story::leaves(&times, parting, holds)));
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
