use crate::BranchActs;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod through_the_door_tests;

pub(crate) use branch_create::{BranchCreate, BranchCreateInput, BranchStart};
pub(crate) use branch_switch::{BranchSwitch, BranchSwitchInput, SwitchTo};
pub(crate) use set_aside_found::{SetAsideFound, SetAsideFoundInput};
pub(crate) use stash_drop::{StashDrop, StashDropInput};
pub(crate) use stash_make::{StashMake, StashMakeInput};
pub(crate) use stash_restore::{StashRestore, StashRestoreInput};
pub(crate) use stash_return::{StashReturn, StashReturnInput};

act_door::operations! {
    pub register for BranchActs;
    act branch_create::BranchCreate;
    act branch_switch::BranchSwitch;
    fetch set_aside_found::SetAsideFound;
    act stash_drop::StashDrop;
    act stash_make::StashMake;
    act stash_restore::StashRestore;
    act stash_return::StashReturn;
}
