//! The misuses of the act door that must not compile, each beside a twin that differs in its last
//! line alone and does. How they are run: `wrong_additions.rs`.

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); }
/// ```
/// ```compile_fail,E0451
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(place: &Place, text: &Text) { write(Cleared { target: place, seen: text, press: panic!() }); }
/// ```
struct ProofMadeByHand;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(notes: &Notes, cleared: Cleared<'_, Place, Text>) { notes.perform(cleared); }
/// ```
/// ```compile_fail,E0308
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(notes: &Notes, cleared: Cleared<'_, Place, Text>) { notes.perform(cleared.target()); }
/// ```
struct PerformedWithTheBareTarget;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); }
/// ```
/// ```compile_fail,E0308
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(cleared: Cleared<'_, Place, Text>) { write((cleared.target(), cleared.seen())); }
/// ```
struct EffectWithoutTheProof;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); }
/// ```
/// ```compile_fail,E0382
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(cleared: Cleared<'_, Place, Text>) { write(cleared); write(cleared); }
/// ```
struct ProofUsedTwice;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(kept: &Mutex<Vec<String>>, cleared: Cleared<'_, Place, Text>) { kept.lock().unwrap().push(cleared.target().0.clone()); }
/// ```
/// ```compile_fail,E0521
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// fn effect(kept: &Mutex<Vec<Cleared<'static, Place, Text>>>, cleared: Cleared<'_, Place, Text>) { kept.lock().unwrap().push(cleared); }
/// ```
struct ProofKeptForLater;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
///     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(Text(place.0.clone())) } }
/// ```
/// ```compile_fail,E0308
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # #[derive(PartialEq)] struct Text(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), Text(String::new()))] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
///     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(place.clone()) } }
/// ```
struct LookThatHandsBackItsArgument;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), now())] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(now()) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// # fn main() { CatalogueBuilder::default().act::<NoteSave>(Notes); }
/// #[derive(PartialEq)] struct Text(u8); fn now() -> Text { Text(0) }
/// ```
/// ```compile_fail,E0080
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// # fn write(_: Cleared<'_, Place, Text>) -> Became<(), Infallible> { Became::Done(()) }
/// # struct Notes;
/// # impl Performs<NoteSave> for Notes {
/// #     type Target = Place;
/// #     type Seen = Text;
/// #     fn offer(&self, _: NoteSaveInput, _: &Budget) -> OfferOf<NoteSave, Self> { Ok(Offered { shown: (), targets: vec![(Place(String::new()), now())] }) }
/// #     fn recorded(_: &Place, _: &Text) -> Record { Record::default() }
/// #     fn look(&self, place: &Place) -> Result<Text, Infallible> { Ok(now()) }
/// #     fn perform(&self, cleared: Cleared<'_, Place, Text>) -> Became<(), Infallible> { write(cleared) }
/// # }
/// # fn main() { CatalogueBuilder::default().act::<NoteSave>(Notes); }
/// #[derive(PartialEq)] struct Text(()); fn now() -> Text { Text(()) }
/// ```
struct SeenThatHoldsNothing;

/// ```
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// let claim = Claim::act::<NoteSave>();
/// ```
/// ```compile_fail,E0423
/// # use act_door::{Became, CatalogueBuilder, Claim, Cleared, OfferOf, Offered, Performs, Record};
/// # use atlas_contract::{Act, Budget, Operation, wire};
/// # use std::convert::Infallible;
/// # use std::sync::Mutex;
/// # #[wire(input)] struct NoteSaveInput {}
/// # struct NoteSave;
/// # impl Operation for NoteSave { const NAME: &'static str = "note_save"; const SUMMARY: &'static str = "Writes a note."; }
/// # impl Act for NoteSave { type Input = NoteSaveInput; type Shown = (); type Did = (); type Failure = Infallible; }
/// # #[derive(Clone)] struct Place(String);
/// let claim = Claim("notes");
/// ```
struct ClaimMadeOfAnyText;
