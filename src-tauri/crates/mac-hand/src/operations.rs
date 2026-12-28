use crate::Desk;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod nothing_picked_tests;

pub(crate) use hand_permission_ask::{HandPermissionAsk, HandPermissionAskInput};
pub(crate) use hand_state::{HandState, HandStateItem, HandStateSnapshot};
pub(crate) use hand_turn_off::{HandTurnOff, HandTurnOffInput};
pub(crate) use hand_turn_on::{HandTurnOn, HandTurnOnInput};

act_door::operations! {
    pub register for Desk;
    fetch hand_app_icon::HandAppIcon;
    fetch hand_apps::HandApps;
    act hand_ask_answer::HandAskAnswer;
    act hand_control_set::HandControlSet;
    act hand_every_app_off::HandEveryAppOff;
    act hand_every_app_on::HandEveryAppOn;
    act hand_go_on::HandGoOn;
    fetch hand_is_offered::HandIsOffered;
    act hand_permission_ask::HandPermissionAsk;
    act hand_pick::HandPick;
    stream hand_state::HandState;
    act hand_stop::HandStop;
    act hand_turn_off::HandTurnOff;
    act hand_turn_on::HandTurnOn;
    act hand_unpick::HandUnpick;
}
