//! The misuses of the act door that must not compile, each beside a twin that differs in its last
//! line alone and does. How they are run: `wrong_additions.rs`.

/// What stands before the last line, hidden from the reader of the documentation.
macro_rules! an_act {
    () => {
        r#"# use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
# use atlas_contract::{Act, Budget, Operation, wire};
# use std::convert::Infallible;
# use std::sync::Mutex;
# #[wire(input)] struct NoteSaveInput {}
# struct NoteSave;
# impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
# impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
# #[derive(Clone)] struct Place(String);
"#
    };
}

macro_rules! text {
    () => {
        "# #[derive(PartialEq)] struct Text(String); fn now() -> Text { Text(String::new()) }
"
    };
}

/// `look` comes after it and closes it.
macro_rules! performer_but_look {
    () => {
        "# fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
# struct Notes;
# impl Performs<NoteSave> for Notes {
#     type Target = Place;
#     type Seen = Text;
#     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), now())] }) }
#     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
#     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
"
    };
}

macro_rules! look {
    () => {
        "#     fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }
"
    };
}

macro_rules! listed {
    () => {
        "# fn main() { CatalogueBuilder::default().act::<NoteSave>(Notes); }
"
    };
}

/// A rule that begins the act with nobody there to press.
macro_rules! ruled {
    () => {
        "# fn made_again(cleared: Cleared<'_, Place, Text, act_door::LineFollows>) -> Became<(), Infallible> { let _ = cleared; Became::Done(()) }
# fn rule(door: &act_door::Door, notes: &std::sync::Arc<Notes>, budget: &Budget, on_step: &act_door::OnStep) { let _ = door.by_rule::<NoteSave, Notes>(notes, NoteSaveInput {}, budget, on_step); }
# fn main() { let _ = rule as fn(&act_door::Door, &std::sync::Arc<Notes>, &Budget, &act_door::OnStep); }
"
    };
}

macro_rules! misuse {
    ($name:ident is $error:literal after $($setup:ident)+: $wrong:literal, not $right:literal) => {
        #[doc = concat!(
            "```\n", $($setup!(),)+ $right, "\n```\n",
            "```compile_fail,", $error, "\n", $($setup!(),)+ $wrong, "\n```"
        )]
        struct $name;
    };
}

misuse!(
    ProofMadeByHand is "E0451" after an_act text performer_but_look look:
    "fn effect(place: &Place, text: &Text) { write(Cleared { target: place, seen: text, press: panic!(), turn: panic!(), line: panic!(), door: panic!(), change: panic!() }); }",
    not "fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); }"
);

misuse!(
    PerformedWithTheBareTarget is "E0308" after an_act text performer_but_look look:
    "fn effect(notes: &Notes, cleared: Cleared<'_, Place, Text>) { notes.perform(cleared.target()); }",
    not "fn effect(notes: &Notes, cleared: Cleared<'_, Place, Text>) { notes.perform(cleared); }"
);

misuse!(
    EffectWithoutTheProof is "E0308" after an_act text performer_but_look look:
    "fn effect(cleared: Cleared<'_, Place, Text>) { write((cleared.target(), cleared.seen())); }",
    not "fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); }"
);

misuse!(
    ProofUsedTwice is "E0382" after an_act text performer_but_look look:
    "fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); write(cleared); }",
    not "fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); }"
);

misuse!(
    PerformedWithoutItsLine is "E0308" after an_act text performer_but_look look:
    "fn effect(notes: &Notes, cleared: Cleared<'_, Place, Text, act_door::LineFollows>) { notes.perform(cleared); }",
    not "fn effect(notes: &Notes, cleared: Cleared<'_, Place, Text, act_door::LineStands>) { notes.perform(cleared); }"
);

misuse!(
    UndeclaredEffectOnAFullDisk is "E0308" after an_act text performer_but_look look:
    "const REMOVES: Option<act_door::EffectOf<NoteSave, Notes, act_door::LineFollows>> = Some(Notes::perform);",
    not "const REMOVES: Option<act_door::EffectOf<NoteSave, Notes, act_door::LineStands>> = Some(Notes::perform);"
);

misuse!(
    ProofKeptForLater is "E0521" after an_act text performer_but_look look:
    "fn effect(kept: &Mutex<Vec<Cleared<'static, Place, Text>>>, cleared: Cleared<'_, Place, Text>) { kept.lock().unwrap().push(cleared); }",
    not "fn effect(kept: &Mutex<Vec<String>>, cleared: Cleared<'_, Place, Text>) { kept.lock().unwrap().push(cleared.target().0.clone()); }"
);

misuse!(
    LookThatHandsBackItsArgument is "E0308" after an_act text performer_but_look:
    "fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(place.clone()) } }",
    not "fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) } }"
);

misuse!(
    RuleForAnActWhoseWorkIsLost is "E0080" after an_act text ruled performer_but_look:
    "const REMOVES_REMADE: Option<act_door::EffectOf<NoteSave, Self, act_door::LineFollows>> = None; fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }",
    not "const REMOVES_REMADE: Option<act_door::EffectOf<NoteSave, Self, act_door::LineFollows>> = Some(|_, cleared| made_again(cleared)); fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }"
);

misuse!(
    RuleForAnActThatIsNoMoveForward is "E0080" after an_act text ruled performer_but_look:
    "const ONLY_MOVES_A_BRANCH_FORWARD: bool = false; fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }",
    not "const ONLY_MOVES_A_BRANCH_FORWARD: bool = true; fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }"
);

misuse!(
    MoveForwardWithoutItsLine is "E0080" after an_act text ruled performer_but_look:
    "const ONLY_MOVES_A_BRANCH_FORWARD: bool = true; const ONLY_TAKES_AWAY: Option<act_door::EffectOf<NoteSave, Self, act_door::LineFollows>> = Some(|_, cleared| made_again(cleared)); fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }",
    not "const ONLY_MOVES_A_BRANCH_FORWARD: bool = true; const ONLY_TAKES_AWAY: Option<act_door::EffectOf<NoteSave, Self, act_door::LineFollows>> = None; fn look(&self, _: &Place) -> Result<Text, Infallible> { Ok(now()) } }"
);

misuse!(
    SeenThatHoldsNothing is "E0080" after an_act performer_but_look look listed:
    "#[derive(PartialEq)] struct Text(()); fn now() -> Text { Text(()) }",
    not "#[derive(PartialEq)] struct Text(u8); fn now() -> Text { Text(0) }"
);

misuse!(
    ClaimMadeOfAnyText is "E0423" after an_act:
    r#"let claim = Claim("notes");"#,
    not "let claim = Claim::act::<NoteSave>();"
);
