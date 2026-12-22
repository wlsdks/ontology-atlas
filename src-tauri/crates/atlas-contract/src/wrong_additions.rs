//! What must not compile, each beside the same lines written right. Stable rustdoc accepts any
//! error in a `compile_fail` block, so the right twin shows the one changed line is what fails.

/// ```
/// let mint = act_door::PageMint::take().unwrap();
/// let caller: act_door::Caller = mint.caller();
/// ```
/// ```compile_fail,E0451
/// let caller: act_door::Caller = act_door::Caller { kind: panic!() };
/// ```
struct CallerWithoutAMint;

/// ```
/// let kind: String = serde_json::from_str("\"person\"").unwrap();
/// ```
/// ```compile_fail,E0277
/// let kind: act_door::Caller = serde_json::from_str("\"person\"").unwrap();
/// ```
struct CallerReadFromARequest;

/// ```
/// # #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
/// # pub struct RepositoryId(u32);
/// # impl atlas_contract::TopicId for RepositoryId {}
/// atlas_contract::topics! { Worktrees { repository: RepositoryId } }
/// # fn main() {}
/// ```
/// ```compile_fail,E0277
/// # #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
/// # pub struct RepositoryId(u32);
/// # impl atlas_contract::TopicId for RepositoryId {}
/// atlas_contract::topics! { Worktrees { repository: &'static str } }
/// # fn main() {}
/// ```
struct TopicWithATextField;

/// ```
/// # use atlas_contract::{Answers, FailureCode, Operation, Query};
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = (); type Output = (); type Failure = Refused; }
/// # struct Shelf;
/// # struct Kitchen;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: ()) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().query::<ShelfBook>(Shelf);
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{Answers, FailureCode, Operation, Query};
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = (); type Output = (); type Failure = Refused; }
/// # struct Shelf;
/// # struct Kitchen;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: ()) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().query::<ShelfBook>(Kitchen);
/// ```
/// A query keeps its promise to answer at once, so it cannot be listed as a fetch either.
/// ```compile_fail,E0277
/// # use atlas_contract::{Answers, FailureCode, Operation, Query};
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// # impl Query for ShelfBook { type Input = (); type Output = (); type Failure = Refused; }
/// # struct Shelf;
/// # struct Kitchen;
/// # impl Answers<ShelfBook> for Shelf { fn answer(&self, _: ()) -> Result<(), Refused> { Ok(()) } }
/// act_door::CatalogueBuilder::default().fetch::<ShelfBook>(Shelf);
/// ```
struct OperationListedWithTheWrongOwnerOrKind;

/// ```
/// # use atlas_contract::{FailureCode, Operation, Query};
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// impl Query for ShelfBook { type Input = (); type Output = (); type Failure = Refused; }
/// ```
/// ```compile_fail,E0277
/// # use atlas_contract::{FailureCode, Operation, Query};
/// # struct Refused;
/// # impl FailureCode for Refused { fn code(&self) -> &'static str { "refused" } }
/// # struct ShelfBook;
/// # impl Operation for ShelfBook { const NAME: &'static str = "shelf_book"; }
/// impl Query for ShelfBook { type Input = (); type Output = (); type Failure = String; }
/// ```
struct FailureWithNoCode;
