use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::build_output::{Amount, BuildOutputRuleSet as RuleNow, RuleNotSet};
use crate::work_status::running::Running;

/// A person's consent, and so an act: from its line on, Atlas clears build output with no press.
pub(crate) struct BuildOutputRuleSet;

#[wire(input)]
pub(crate) struct BuildOutputRuleSetInput {
    pub(crate) repository_path: AskedRepository,
    /// One of the amounts the read offers; `null` switches the rule off.
    pub(crate) amount: Option<Amount>,
}

impl Operation for BuildOutputRuleSet {
    const NAME: &'static str = "build_output_rule_set";
    const SUMMARY: &'static str = "Sets under how much free space Atlas clears the build output of one repository by itself, or switches that off.";
}

impl Act for BuildOutputRuleSet {
    type Input = BuildOutputRuleSetInput;
    type Shown = ();
    type Did = RuleNow;
    type Failure = RuleNotSet;
}

pub(crate) struct Choice {
    root: PathBuf,
    keeps_free: Option<Amount>,
}

/// What the rule was, in GB.
#[derive(PartialEq)]
pub(crate) struct Before(Option<Amount>);

impl Performs<BuildOutputRuleSet> for Running {
    type Target = Choice;
    type Seen = Before;

    fn offer(
        &self,
        input: BuildOutputRuleSetInput,
        _: &Budget,
    ) -> OfferOf<BuildOutputRuleSet, Self> {
        let root = input.repository_path.granted();
        let root = root.map_err(|_| Halt::Refused(RuleNotSet::NotOffered))?;
        let amount = input.amount;
        if amount.is_some_and(|amount| !self.build_output.offers(&root, amount)) {
            return Err(Halt::Refused(RuleNotSet::NoSuchAmount));
        }
        let before = self.build_output.rule_of(&root).map_err(Halt::Refused)?;
        let choice = Choice {
            root,
            keeps_free: amount,
        };
        Ok(Offered {
            shown: (),
            targets: vec![(choice, Before(before))],
        })
    }

    fn look(&self, choice: &Choice) -> Result<Before, RuleNotSet> {
        self.build_output.rule_of(&choice.root).map(Before)
    }

    fn recorded(choice: &Choice, before: &Before) -> Record {
        let gigabytes = |amount: Option<Amount>| amount.map_or(0, Amount::gigabytes).into();
        Record::default()
            .in_repository(&choice.root)
            .number("before-gb", gigabytes(before.0))
            .number("keep-free-gb", gigabytes(choice.keeps_free))
    }

    fn perform(&self, cleared: Cleared<'_, Choice, Before>) -> Became<RuleNow, RuleNotSet> {
        let choice = cleared.target();
        let set = self.build_output.set_rule(&choice.root, choice.keeps_free);
        match set {
            Ok(()) => Became::Done(RuleNow::to(choice.keeps_free)),
            Err(refused) => Became::NotDone(refused),
        }
    }
}
