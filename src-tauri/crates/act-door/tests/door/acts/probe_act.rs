//! An act whose every step a test can stop, slow or break.

use std::convert::Infallible;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Operation, wire};

use super::probe_alone::ProbeAlone;
use crate::world::World;

pub struct ProbeAct;

#[wire(input)]
pub struct ProbeActInput {
    targets: u8,
    does: Does,
    holds: Holds,
}

#[wire(input)]
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Does {
    Add,
    AddWhenLetThrough,
    /// Lets others have their turn until it is let through.
    AddOnceItHasItsTurnAgain,
    DieBeforeTheChange,
    PanicInTheChange,
    CannotTell,
    ChangeTheNumberInTheLine,
    /// In its second target alone.
    PanicInTheLine,
    PanicInTheLook,
    QuitInTheLook,
    /// As the door lets go of a target and of everything seen of it.
    PanicAsItIsForgotten,
}

#[wire(input)]
#[derive(Clone, Copy)]
pub enum Holds {
    ItsAct,
    Nothing,
    Shop,
    Yard,
    ShopAndYard,
    OtherAct,
}

pub struct One {
    n: u8,
    does: Does,
    holds: Holds,
    world: World,
}

impl Drop for One {
    fn drop(&mut self) {
        assert!(
            self.does != Does::PanicAsItIsForgotten,
            "planted as a target is forgotten"
        );
    }
}

#[derive(PartialEq)]
pub struct Number {
    number: usize,
    does: Does,
}

impl Drop for Number {
    fn drop(&mut self) {
        assert!(
            self.does != Does::PanicAsItIsForgotten,
            "planted as what was seen is forgotten"
        );
    }
}

impl Number {
    fn read(world: &World, does: Does) -> Self {
        let number = world.number();
        Self { number, does }
    }
}

impl Operation for ProbeAct {
    const NAME: &'static str = "probe_act";
    const SUMMARY: &'static str = "Adds a byte to a file for each target.";
}

impl Act for ProbeAct {
    type Input = ProbeActInput;
    type Shown = u8;
    type Did = u8;
    type Failure = Infallible;
}

impl World {
    /// Of `probe_act` and of `probe_alone`.
    pub fn claims_of_the_acts() -> [Claim; 2] {
        [Claim::act::<ProbeAct>(), Claim::act::<ProbeAlone>()]
    }
}

impl Performs<ProbeAct> for World {
    type Target = One;
    type Seen = Number;

    fn offer(&self, input: ProbeActInput, _: &Budget) -> OfferOf<ProbeAct, Self> {
        let ProbeActInput {
            targets,
            does,
            holds,
        } = input;
        let one = |n| {
            let target = One {
                n,
                does,
                holds,
                world: self.clone(),
            };
            (target, Number::read(self, does))
        };
        Ok(Offered {
            shown: targets,
            targets: (0..targets).map(one).collect(),
        })
    }

    fn look(&self, target: &One) -> Result<Number, Infallible> {
        match target.does {
            Does::PanicInTheLook => panic!("planted in the look"),
            Does::QuitInTheLook => self.quit(),
            _ => {}
        }
        Ok(Number::read(self, target.does))
    }

    fn recorded(target: &One, seen: &Number) -> Record {
        match target.does {
            Does::ChangeTheNumberInTheLine => target.world.change_the_number(),
            Does::PanicInTheLine if target.n == 1 => panic!("planted in the line"),
            _ => {}
        }
        Record::default()
            .number("n", target.n.into())
            .number("saw", seen.number.try_into().unwrap())
    }

    fn perform(&self, cleared: Cleared<'_, One, Number>) -> Became<u8, Infallible> {
        match cleared.target().does {
            Does::AddWhenLetThrough => self.wait_at_the_gate(),
            Does::DieBeforeTheChange => std::process::abort(),
            Does::PanicInTheChange => panic!("planted in the change"),
            Does::CannotTell => return Became::Unknown,
            _ => {}
        }
        let cleared = if cleared.target().does == Does::AddOnceItHasItsTurnAgain {
            let ((), again) = cleared.out_of_turn(|| self.wait_at_the_gate());
            let Ok(cleared) = again else {
                return Became::Unknown;
            };
            cleared
        } else {
            cleared
        };
        self.add(cleared.turn());
        Became::Done(cleared.target().n)
    }

    fn claims(targets: &[(One, Number)]) -> Vec<Claim> {
        let Some((one, _)) = targets.first() else {
            return Vec::new();
        };
        let shop = || Claim::repository(&one.world.place("shop"));
        let yard = || Claim::file(&one.world.place("yard.md"));
        match one.holds {
            Holds::ItsAct => vec![Claim::act::<ProbeAct>()],
            Holds::Nothing => Vec::new(),
            Holds::Shop => vec![Claim::act::<ProbeAct>(), shop()],
            Holds::Yard => vec![yard()],
            Holds::ShopAndYard => vec![yard(), shop()],
            Holds::OtherAct => vec![Claim::act::<ProbeAlone>()],
        }
    }
}
