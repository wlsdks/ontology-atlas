use super::Needs;

#[cfg(test)]
mod delivery_tests;

act_door::operations! {
    pub(crate) register for Needs;
    cue attention_notify::AttentionNotify;
    query attention_readiness::AttentionReadiness;
    cue attention_request::AttentionRequest;
    query attention_window_focused::AttentionWindowFocused;
}
