//! A show: Morus large and small and their friends fall out of the item one after another, dance, and go back.
//! What each does is a table, played in beats that all begin together. Whoever is pressed laughs.

use std::time::{Duration, Instant};

use objc2_foundation::{MainThreadMarker, NSRect};

use super::acts::{Clip, Entrance, Parting, Places, Shot, Story, Times, Way, comes};
use super::body::{Body, Who};
use super::{FROM_THE_EDGE, is_tickled, show_goes_on, shows};
use crate::app_shell::system_calls::macos::panel::{Timer, Touch};

const FRAME_S: f64 = 1.0 / 60.0;
/// The middle of the stage, left of where they come down, and how far it reaches to each side.
const STAGE_LEFT_OF_THE_DOOR: f64 = 310.0;
const STAGE_REACHES: f64 = 300.0;
const ONE_AFTER_ANOTHER: Duration = Duration::from_millis(380);
const BETWEEN_BEATS: Duration = Duration::from_millis(180);
const GO_ONE_AFTER_ANOTHER: Duration = Duration::from_millis(150);
const LEAPS: Duration = Duration::from_millis(520);

struct Member {
    who: Who,
    scale: f64,
    /// Right of the middle of the stage.
    at: f64,
    /// How long after his turn he comes.
    late: Duration,
}

const fn member(who: Who, scale: f64, at: f64) -> Member {
    Member {
        who,
        scale,
        at,
        late: Duration::ZERO,
    }
}

#[derive(Debug, Clone, Copy)]
enum Move {
    Rests,
    Does(Clip, u8, u8),
    /// To there from where he stays, and over the floor.
    Leaps((f64, f64)),
}

struct Beat {
    /// Each begins this long after the one before.
    after_another: u64,
    /// Of each member. The last one counts for all who follow.
    moves: &'static [Move],
}

const fn beat(after_another: u64, moves: &'static [Move]) -> Beat {
    Beat {
        after_another,
        moves,
    }
}

struct Programme {
    members: &'static [Member],
    beats: &'static [Beat],
}

const SWAYS: Move = Move::Does(Clip::LookAtMe, 1, 19);
const TWIRLS: Move = Move::Does(Clip::Twirl, 1, 30);
const LAUGHS: Move = Move::Does(Clip::Giggle, 1, 22);
const SINGS: Move = Move::Does(Clip::Serenade, 1, 22);
const STARTS: Move = Move::Does(Clip::Startled, 1, 20);
const BOWS: Move = Move::Does(Clip::Thanks, 1, 20);

/// On the spot, one after another, as a wave goes through a stand.
const HOPS: Move = Move::Leaps((0.0, 0.0));
const RESTS: Move = Move::Rests;

/// Their heads stand this high over the floor: of the largest one, and of one of his own size.
const ON_THE_LARGE: f64 = 82.0;
const ON_ONE: f64 = 56.0;

const PROGRAMMES: [Programme; 5] = [
    // The family in one line, each a little after the other.
    Programme {
        members: &[
            member(Who::Moru, 0.5, -225.0),
            member(Who::Rabbit, 1.0, -135.0),
            member(Who::Moru, 1.5, 0.0),
            member(Who::Unicorn, 1.0, 135.0),
            member(Who::Dragon, 0.5, 225.0),
        ],
        beats: &[
            beat(110, &[SWAYS]),
            beat(130, &[HOPS]),
            beat(130, &[HOPS]),
            beat(0, &[TWIRLS]),
            beat(90, &[BOWS]),
        ],
    },
    // A concert. The small one sings when all are done.
    Programme {
        members: &[
            member(Who::Moru, 1.0, 0.0),
            member(Who::Builder, 1.0, -120.0),
            member(Who::Horn, 1.0, 120.0),
            member(Who::Unicorn, 0.5, -205.0),
            member(Who::Moru, 0.5, 205.0),
        ],
        beats: &[
            beat(60, &[SINGS, SWAYS, SWAYS, SINGS, SWAYS]),
            beat(100, &[HOPS]),
            beat(0, &[RESTS, RESTS, RESTS, RESTS, SINGS]),
            beat(0, &[STARTS, LAUGHS, LAUGHS, LAUGHS, STARTS]),
            beat(90, &[BOWS]),
        ],
    },
    // A tower, until the large one starts.
    Programme {
        members: &[
            member(Who::Dragon, 1.5, 0.0),
            member(Who::Rabbit, 1.0, -140.0),
            member(Who::Moru, 0.5, 140.0),
        ],
        beats: &[
            beat(110, &[SWAYS]),
            beat(0, &[RESTS, Move::Leaps((140.0, ON_THE_LARGE)), HOPS]),
            beat(
                0,
                &[RESTS, RESTS, Move::Leaps((-140.0, ON_THE_LARGE + ON_ONE))],
            ),
            beat(0, &[RESTS, RESTS, SWAYS]),
            beat(0, &[STARTS, HOPS, HOPS]),
            beat(60, &[LAUGHS]),
            beat(90, &[BOWS]),
        ],
    },
    // A large one with the small ones behind, of whom one climbs up.
    Programme {
        members: &[
            member(Who::Moru, 1.5, -130.0),
            member(Who::Moru, 0.5, -20.0),
            member(Who::Dragon, 0.5, 45.0),
            member(Who::Rabbit, 0.5, 110.0),
            member(Who::Unicorn, 0.5, 175.0),
        ],
        beats: &[
            beat(170, &[SWAYS]),
            beat(130, &[HOPS]),
            beat(130, &[RESTS, Move::Leaps((-126.0, 72.0)), HOPS]),
            beat(130, &[RESTS, SWAYS, HOPS]),
            beat(0, &[STARTS, HOPS, LAUGHS]),
            beat(60, &[LAUGHS]),
            beat(90, &[BOWS]),
        ],
    },
    // The friends' own turn. The small one comes too late.
    Programme {
        members: &[
            member(Who::Horn, 1.0, -230.0),
            member(Who::Unicorn, 1.0, -120.0),
            member(Who::Dragon, 1.0, -10.0),
            member(Who::Rabbit, 1.0, 100.0),
            member(Who::Builder, 1.0, 205.0),
            Member {
                late: Duration::from_secs(5),
                ..member(Who::Moru, 0.5, 288.0)
            },
        ],
        beats: &[
            beat(130, &[HOPS, HOPS, HOPS, HOPS, HOPS, RESTS]),
            beat(140, &[TWIRLS, TWIRLS, TWIRLS, TWIRLS, TWIRLS, RESTS]),
            beat(90, &[BOWS, BOWS, BOWS, BOWS, BOWS, STARTS]),
            beat(60, &[LAUGHS]),
            beat(130, &[HOPS]),
        ],
    },
];

/// He has something on his head on some days of the year.
pub(super) const fn dressed_on(day: (u32, u32)) -> Who {
    match day {
        (12, 24 | 25) => Who::Santa,
        (12, 31) | (1, 1) => Who::Party,
        _ => Who::Moru,
    }
}

/// One of them from the item and back into it.
struct Part {
    who: Who,
    scale: f64,
    places: Places,
    starts: Duration,
    story: Story,
}

/// `None` where the screen has no room for them left of the item.
fn parts(times: &Times, on: Places, programme: &Programme, himself: Who) -> Option<Vec<Part>> {
    let middle = on.lands - STAGE_LEFT_OF_THE_DOOR;
    if middle - STAGE_REACHES < FROM_THE_EDGE / 2.0 {
        return None;
    }
    let mut parts: Vec<Part> = vec![];
    for (turn, member) in (0_u32..).zip(programme.members) {
        let places = Places {
            stays: middle + member.at,
            ..on
        };
        let is_he = member.who == Who::Moru;
        parts.push(Part {
            who: if is_he { himself } else { member.who },
            scale: member.scale,
            places,
            starts: ONE_AFTER_ANOTHER * turn + member.late,
            story: Story {
                acts: comes(times, &places, Entrance::Runs),
                holds: None,
            },
        });
    }
    let in_time = parts.iter().zip(programme.members);
    let in_time = in_time.filter(|(_, member)| member.late.is_zero());
    let mut begins = in_time.map(|(part, _)| part.ends()).max()? + BETWEEN_BEATS;
    let mut stand = vec![(0.0, 0.0); parts.len()];
    for beat in programme.beats {
        let mut ends = begins;
        for ((part, at), turn) in parts.iter_mut().zip(&mut stand).zip(0_usize..) {
            let does = beat.moves.get(turn).or_else(|| beat.moves.last())?;
            let mine = begins + Duration::from_millis(beat.after_another * turn as u64);
            match *does {
                Move::Rests => continue,
                Move::Does(clip, first, last) => {
                    part.waits(times, *at, mine);
                    let act = times.act(clip, (first, last), way_at(*at));
                    part.story.acts.push(act);
                }
                Move::Leaps(to) => {
                    part.waits(times, *at, mine);
                    let mut act = times.act(Clip::HopOut, (5, 8), Way::Leaps(*at, to));
                    act.lasts = LEAPS;
                    part.story.acts.push(act);
                    *at = to;
                }
            }
            ends = ends.max(part.ends());
        }
        begins = ends + BETWEEN_BEATS;
    }
    for (turn, part) in (0_u32..).zip(&mut parts) {
        part.waits(times, (0.0, 0.0), begins + GO_ONE_AFTER_ANOTHER * turn);
        part.story
            .acts
            .extend(Story::leaves(times, Parting::Dismissed, vec![]).acts);
    }
    Some(parts)
}

fn way_at(at: (f64, f64)) -> Way {
    if at == (0.0, 0.0) {
        Way::Stays
    } else {
        Way::Perches(at)
    }
}

impl Part {
    fn ends(&self) -> Duration {
        self.starts
            + self
                .story
                .acts
                .iter()
                .map(|act| act.lasts)
                .sum::<Duration>()
    }

    /// He sits still at `at` until then.
    fn waits(&mut self, times: &Times, at: (f64, f64), until: Duration) {
        let lasts = until.saturating_sub(self.ends());
        if !lasts.is_zero() {
            let mut act = times.act(Clip::Thanks, (0, 0), way_at(at));
            act.lasts = lasts;
            self.story.acts.push(act);
        }
    }
}

pub(super) struct Show {
    screen: NSRect,
    began: Instant,
    dancers: Vec<Dancer>,
    has_ended: bool,
    _frames: Timer,
}

struct Dancer {
    part: Part,
    body: Body,
    is_out: bool,
    is_gone: bool,
    /// He goes before it is over.
    goes: bool,
    laughs: Option<Instant>,
}

impl Show {
    pub(super) fn begins(
        mtm: MainThreadMarker,
        times: &Times,
        (screen, places): (NSRect, Places),
        (turn, himself): (usize, Who),
    ) -> Option<Self> {
        let programme = PROGRAMMES.get(turn % PROGRAMMES.len())?;
        let parts = parts(times, places, programme, himself)?;
        let dancers = parts.into_iter().enumerate().map(|(which, part)| {
            let feels = move |touch| {
                if touch == Touch::Pressed {
                    is_tickled(which);
                }
            };
            Dancer {
                body: Body::new(mtm, (part.who, part.scale), "Moru", feels),
                part,
                is_out: false,
                is_gone: false,
                goes: false,
                laughs: None,
            }
        });
        Some(Self {
            screen,
            began: Instant::now(),
            dancers: dancers.collect(),
            has_ended: false,
            _frames: Timer::every(mtm, FRAME_S, show_goes_on),
        })
    }

    /// Something else matters now: each goes as soon as he stands.
    pub(super) const fn ends(&mut self) {
        self.has_ended = true;
    }

    pub(super) fn is_tickled(&mut self, which: usize) {
        if let Some(dancer) = self.dancers.get_mut(which)
            && dancer.laughs.is_none()
            && !dancer.goes
        {
            dancer.laughs = Some(Instant::now());
        }
    }

    /// `true` once all are gone.
    pub(super) fn goes_on(&mut self, times: &Times) -> bool {
        let since = self.began.elapsed();
        for dancer in &mut self.dancers {
            dancer.goes_on(times, self.screen, since, self.has_ended);
        }
        self.dancers.iter().all(|dancer| dancer.is_gone)
    }
}

impl Dancer {
    fn goes_on(&mut self, times: &Times, screen: NSRect, since: Duration, has_ended: bool) {
        if self.is_gone {
            return;
        }
        if !self.is_out && (has_ended || since < self.part.starts) {
            self.is_gone = has_ended;
            return;
        }
        let mine = since.saturating_sub(self.part.starts);
        let Some(shot) = self.part.story.at(times, &self.part.places, mine) else {
            self.body.window.orderOut(None);
            self.is_gone = true;
            return;
        };
        let laughing = self.laughing(times, shot);
        self.body.stands_at(laughing, screen);
        if !self.is_out {
            self.is_out = true;
            shows(&self.body.window);
        }
        if has_ended && shot.stands && !self.goes {
            self.goes = true;
            self.laughs = None;
            self.part.story = Story::leaves(times, Parting::Dismissed, vec![]);
            self.part.starts = since;
            (self.part.places.stays, self.part.places.floor) = (shot.x, shot.y);
        }
    }

    /// He laughs where he stands, and then does what the others do by then.
    fn laughing(&mut self, times: &Times, shot: Shot) -> Shot {
        let Some(began) = self.laughs else {
            return shot;
        };
        let laugh = times.act(Clip::Giggle, (1, 22), Way::Stays);
        if began.elapsed() >= laugh.lasts || !shot.stands {
            self.laughs = None;
            return shot;
        }
        Shot {
            clip: laugh.clip,
            cell: times.cell(&laugh, began.elapsed()),
            ..shot
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLACES: Places = Places {
        door: (1300.0, 16.0),
        lands: 1220.0,
        stays: 900.0,
        floor: 990.0,
    };

    fn each_part() -> Vec<(usize, Part)> {
        let times = Times::read();
        let each = PROGRAMMES.iter().enumerate().flat_map(|(at, programme)| {
            let parts = parts(&times, PLACES, programme, Who::Party).expect("there is room");
            parts.into_iter().map(move |part| (at, part))
        });
        each.collect()
    }

    #[test]
    fn everyone_comes_dances_and_is_gone_within_half_a_minute_without_a_jump() {
        let times = Times::read();
        for (at, part) in each_part() {
            assert!(
                part.ends() < Duration::from_secs(34),
                "{at}: {:?}",
                part.ends()
            );
            let mut since = Duration::ZERO;
            let mut was: Option<Shot> = None;
            while let Some(shot) = part.story.at(&times, &part.places, since) {
                if let Some(was) = was {
                    let far = (shot.x - was.x).hypot(shot.y - was.y);
                    assert!(far < 60.0, "{at}: {:?} {was:?} {shot:?}", part.who);
                }
                was = Some(shot);
                since += Duration::from_millis(16);
            }
            let last = was.expect("he comes");
            assert!((last.x - PLACES.door.0).abs() < 25.0, "{at}: {last:?}");
        }
    }

    #[test]
    fn each_was_drawn_in_all_he_does() {
        for (at, part) in each_part() {
            for act in &part.story.acts {
                let sheet = part.who.sheet(act.clip);
                assert!(sheet.is_some(), "{at}: {:?} {:?}", part.who, act.clip);
            }
        }
        for who in Who::ALL {
            let wide = |clip: Clip| &clip.sheet()[16..20];
            let sheet = who.sheet(Clip::Twirl).expect("each twirls");
            assert_eq!(&sheet[16..20], wide(Clip::Twirl), "{who:?}");
        }
    }

    #[test]
    fn nobody_dances_where_there_is_no_room() {
        let narrow = Places {
            lands: 500.0,
            ..PLACES
        };
        assert!(parts(&Times::read(), narrow, &PROGRAMMES[0], Who::Moru).is_none());
    }

    #[test]
    fn he_is_dressed_on_the_feasts_alone() {
        assert_eq!(dressed_on((12, 25)), Who::Santa);
        assert_eq!(dressed_on((1, 1)), Who::Party);
        assert_eq!(dressed_on((12, 28)), Who::Moru);
    }
}
